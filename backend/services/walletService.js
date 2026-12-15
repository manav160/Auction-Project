const mongoose = require('mongoose');
const Wallet = require('../models/Wallet');
const Transaction = require('../models/Transaction');
const MockPayment = require('../models/MockPayment');
const LedgerService = require('./ledgerService');

class WalletService {
  static SYSTEM_USER_ID = new mongoose.Types.ObjectId('000000000000000000000000');
  static ESCROW_USER_ID = new mongoose.Types.ObjectId('111111111111111111111111');
  static GATEWAY_USER_ID = new mongoose.Types.ObjectId('222222222222222222222222');

  static async getOrCreateWallet(userId, initialBalance = 0, session = null) {
    let wallet = await Wallet.findOne({ userId }).session(session);
    if (!wallet) {
      try {
        const results = await Wallet.create(
          [{ userId, availableBalance: initialBalance, lockedBalance: 0, version: 0 }],
          session ? { session, ordered: true } : {}
        );
        wallet = results[0];
      } catch (err) {
        if (err.code === 11000) {
          wallet = await Wallet.findOne({ userId }).session(session);
        } else {
          throw err;
        }
      }
    }
    return wallet;
  }

  static async getWalletByUserId(userId, session = null) {
    return this.getOrCreateWallet(userId, 0, session);
  }

  static async getSystemWallet(session = null) {
    return this.getOrCreateWallet(this.SYSTEM_USER_ID, 0, session);
  }

  static async getEscrowWallet(session = null) {
    return this.getOrCreateWallet(this.ESCROW_USER_ID, 0, session);
  }

  static async getGatewayWallet(session = null) {
    return this.getOrCreateWallet(this.GATEWAY_USER_ID, 0, session);
  }

  /**
   * Helper to check for existing idempotent transaction
   */
  static async checkIdempotency(key, session) {
    if (!key) return false;
    const existing = await Transaction.findOne({ idempotencyKey: key }).session(session);
    return !!existing;
  }

  /**
   * Lock available funds in a wallet (e.g. placing a bid)
   */
  static async lockFunds({ userId, amount, referenceType, referenceId, idempotencyKey, description }, session) {
    if (await this.checkIdempotency(idempotencyKey, session)) {
      return await this.getWalletByUserId(userId, session);
    }

    const wallet = await this.getWalletByUserId(userId, session);
    if (wallet.availableBalance < amount) {
      throw new Error(`Insufficient available balance (Available: ₹${wallet.availableBalance}, Required: ₹${amount})`);
    }

    const result = await Wallet.findOneAndUpdate(
      { _id: wallet._id, availableBalance: { $gte: amount } },
      { $inc: { availableBalance: -amount, lockedBalance: amount, version: 1 } },
      { session, returnDocument: 'after' }
    );

    if (!result) {
      throw new Error(`Insufficient available balance (Available: ₹${wallet.availableBalance}, Required: ₹${amount})`);
    }

    await LedgerService.recordTransaction(
      { referenceType, referenceId, idempotencyKey, description },
      [
        { walletId: wallet._id, type: 'DEBIT', balanceType: 'AVAILABLE', amount },
        { walletId: wallet._id, type: 'CREDIT', balanceType: 'LOCKED', amount }
      ],
      session
    );

    return result;
  }

  /**
   * Unlock previously locked funds (e.g. being outbid)
   */
  static async unlockFunds({ userId, amount, referenceType, referenceId, idempotencyKey, description }, session) {
    if (await this.checkIdempotency(idempotencyKey, session)) {
      return await this.getWalletByUserId(userId, session);
    }

    const wallet = await this.getWalletByUserId(userId, session);
    if (wallet.lockedBalance < amount) {
      throw new Error(`Insufficient locked balance to unlock (Locked: ₹${wallet.lockedBalance}, Requested: ₹${amount})`);
    }

    const result = await Wallet.findOneAndUpdate(
      { _id: wallet._id, lockedBalance: { $gte: amount } },
      { $inc: { availableBalance: amount, lockedBalance: -amount, version: 1 } },
      { session, returnDocument: 'after' }
    );

    if (!result) {
      throw new Error(`Insufficient locked balance to unlock (Locked: ₹${wallet.lockedBalance}, Requested: ₹${amount})`);
    }

    await LedgerService.recordTransaction(
      { referenceType, referenceId, idempotencyKey, description },
      [
        { walletId: wallet._id, type: 'DEBIT', balanceType: 'LOCKED', amount },
        { walletId: wallet._id, type: 'CREDIT', balanceType: 'AVAILABLE', amount }
      ],
      session
    );

    return result;
  }

  /**
   * Transfer funds from one user's locked balance to another user's available balance
   */
  static async transferLockedToAvailable({ fromUserId, toUserId, amount, referenceType, referenceId, idempotencyKey, description }, session) {
    if (await this.checkIdempotency(idempotencyKey, session)) {
      return { sender: await this.getWalletByUserId(fromUserId, session), receiver: await this.getWalletByUserId(toUserId, session) };
    }

    const senderWallet = await this.getWalletByUserId(fromUserId, session);
    const receiverWallet = await this.getWalletByUserId(toUserId, session);

    if (senderWallet.lockedBalance < amount) {
      throw new Error(`Sender has insufficient locked funds (Locked: ₹${senderWallet.lockedBalance}, Transfer amount: ₹${amount})`);
    }

    const updatedSender = await Wallet.findOneAndUpdate(
      { _id: senderWallet._id, lockedBalance: { $gte: amount } },
      { $inc: { lockedBalance: -amount, version: 1 } },
      { session, returnDocument: 'after' }
    );

    if (!updatedSender) {
      throw new Error(`Sender has insufficient locked funds (Locked: ₹${senderWallet.lockedBalance}, Transfer amount: ₹${amount})`);
    }

    const updatedReceiver = await Wallet.findOneAndUpdate(
      { _id: receiverWallet._id },
      { $inc: { availableBalance: amount, version: 1 } },
      { session, returnDocument: 'after' }
    );

    if (!updatedReceiver) {
      throw new Error('Receiver wallet update conflict. Please retry.');
    }

    await LedgerService.recordTransaction(
      { referenceType, referenceId, idempotencyKey, description },
      [
        { walletId: senderWallet._id, type: 'DEBIT', balanceType: 'LOCKED', amount },
        { walletId: receiverWallet._id, type: 'CREDIT', balanceType: 'AVAILABLE', amount }
      ],
      session
    );

    return { sender: updatedSender, receiver: updatedReceiver };
  }

  /**
   * Pay fee to platform (Extension fee, Premium listing fee)
   */
  static async payFee({ userId, amount, referenceType, referenceId, idempotencyKey, description }, session) {
    if (await this.checkIdempotency(idempotencyKey, session)) {
      return await this.getWalletByUserId(userId, session);
    }

    const wallet = await this.getWalletByUserId(userId, session);
    if (wallet.availableBalance < amount) {
      throw new Error(`Insufficient funds to pay fee (Available: ₹${wallet.availableBalance}, Required Fee: ₹${amount})`);
    }

    const updatedWallet = await Wallet.findOneAndUpdate(
      { _id: wallet._id, availableBalance: { $gte: amount } },
      { $inc: { availableBalance: -amount, version: 1 } },
      { session, returnDocument: 'after' }
    );

    if (!updatedWallet) {
      throw new Error(`Insufficient funds to pay fee (Available: ₹${wallet.availableBalance}, Required Fee: ₹${amount})`);
    }

    const systemWallet = await this.getSystemWallet(session);
    await Wallet.findOneAndUpdate(
      { _id: systemWallet._id },
      { $inc: { availableBalance: amount, version: 1 } },
      { session }
    );

    await LedgerService.recordTransaction(
      { referenceType, referenceId, idempotencyKey, description },
      [
        { walletId: wallet._id, type: 'DEBIT', balanceType: 'AVAILABLE', amount },
        { walletId: systemWallet._id, type: 'CREDIT', balanceType: 'AVAILABLE', amount }
      ],
      session
    );

    return updatedWallet;
  }

  /**
   * Deduct Premium Listing Fee from Seller
   */
  static async payPremiumFee({ sellerId, amount, auctionId }, session) {
    return this.payFee({
      userId: sellerId,
      amount,
      referenceType: 'PREMIUM_LISTING_FEE',
      referenceId: auctionId,
      idempotencyKey: `premium-fee-${auctionId}`,
      description: 'Premium Listing Upgrade Fee'
    }, session);
  }

  /**
   * Buyer pays Refundable Entry Deposit for an auction (100% held in Escrow).
   */
  static async payEntryFee({ buyerId, entryFee, auctionId }, session) {
    const idempotencyKey = `entry-fee-${auctionId}-${buyerId}`;
    if (await this.checkIdempotency(idempotencyKey, session)) {
      return await this.getWalletByUserId(buyerId, session);
    }

    const buyerWallet = await this.getWalletByUserId(buyerId, session);
    if (buyerWallet.availableBalance < entryFee) {
      throw new Error(`Insufficient funds to pay refundable entry deposit (Available: ₹${buyerWallet.availableBalance}, Deposit: ₹${entryFee})`);
    }

    const updatedBuyer = await Wallet.findOneAndUpdate(
      { _id: buyerWallet._id, availableBalance: { $gte: entryFee } },
      { $inc: { availableBalance: -entryFee, version: 1 } },
      { session, returnDocument: 'after' }
    );

    if (!updatedBuyer) {
      throw new Error(`Insufficient funds to pay refundable entry deposit (Available: ₹${buyerWallet.availableBalance}, Deposit: ₹${entryFee})`);
    }

    const escrowWallet = await this.getEscrowWallet(session);
    await Wallet.findOneAndUpdate({ _id: escrowWallet._id }, { $inc: { lockedBalance: entryFee, version: 1 } }, { session });

    await LedgerService.recordTransaction(
      {
        referenceType: 'ENTRY_FEE_PAYMENT',
        referenceId: auctionId,
        idempotencyKey,
        description: `Refundable entry deposit locked in escrow (₹${entryFee})`
      },
      [
        { walletId: buyerWallet._id, type: 'DEBIT', balanceType: 'AVAILABLE', amount: entryFee },
        { walletId: escrowWallet._id, type: 'CREDIT', balanceType: 'LOCKED', amount: entryFee }
      ],
      session
    );

    return updatedBuyer;
  }

  /**
   * Refund 100% of entry deposit from Escrow back to a participant
   */
  static async refundEntryFee({ buyerId, entryFeePaid, auctionId, reason = 'Unjoined auction', idempotencyKey = null }, session) {
    if (entryFeePaid <= 0) return;

    const txKey = idempotencyKey || `entry-fee-refund-${auctionId}-${buyerId}`;
    if (await this.checkIdempotency(txKey, session)) {
      return await this.getWalletByUserId(buyerId, session);
    }

    const buyerWallet = await this.getWalletByUserId(buyerId, session);
    const escrowWallet = await this.getEscrowWallet(session);

    if (escrowWallet.lockedBalance < entryFeePaid) {
      throw new Error(`Insufficient escrow balance to refund deposit (Escrow Locked: ₹${escrowWallet.lockedBalance}, Refund: ₹${entryFeePaid})`);
    }

    const updatedEscrow = await Wallet.findOneAndUpdate(
      { _id: escrowWallet._id, lockedBalance: { $gte: entryFeePaid } },
      { $inc: { lockedBalance: -entryFeePaid, version: 1 } },
      { session, returnDocument: 'after' }
    );

    if (!updatedEscrow) {
      throw new Error(`Insufficient escrow balance to refund deposit (Escrow Locked: ₹${escrowWallet.lockedBalance}, Refund: ₹${entryFeePaid})`);
    }

    const updatedBuyer = await Wallet.findOneAndUpdate(
      { _id: buyerWallet._id },
      { $inc: { availableBalance: entryFeePaid, version: 1 } },
      { session, returnDocument: 'after' }
    );

    await LedgerService.recordTransaction(
      {
        referenceType: 'ENTRY_FEE_REFUND',
        referenceId: auctionId,
        idempotencyKey: txKey,
        description: `Entry deposit refund: ${reason}`
      },
      [
        { walletId: escrowWallet._id, type: 'DEBIT', balanceType: 'LOCKED', amount: entryFeePaid },
        { walletId: buyerWallet._id, type: 'CREDIT', balanceType: 'AVAILABLE', amount: entryFeePaid }
      ],
      session
    );

    return updatedBuyer;
  }

  /**
   * Hold Seller Payout in Escrow on Auction Finalization (Winning bid minus FVF commission)
   */
  static async payoutSellerOnFinalization({ winnerId, sellerId, winningBid, finalValueCommissionPct, auctionId }, session) {
    const escrowTxKey = `escrow-hold-${auctionId}`;
    const commissionAmount = Math.round(winningBid * (finalValueCommissionPct / 100) * 100) / 100;
    const escrowAmount = Number((winningBid - commissionAmount).toFixed(2));

    if (await this.checkIdempotency(escrowTxKey, session)) {
      return { grossAmount: winningBid, commissionAmount, escrowAmount };
    }

    const winnerWallet = winnerId ? await this.getWalletByUserId(winnerId, session) : null;
    const systemWallet = await this.getSystemWallet(session);
    const escrowWallet = await this.getEscrowWallet(session);

    if (winnerWallet && winningBid > 0) {
      if (winnerWallet.lockedBalance < winningBid) {
        throw new Error('Winner has insufficient locked funds to settle auction.');
      }

      const updatedWinner = await Wallet.findOneAndUpdate(
        { _id: winnerWallet._id, lockedBalance: { $gte: winningBid } },
        { $inc: { lockedBalance: -winningBid, version: 1 } },
        { session }
      );

      if (!updatedWinner) {
        throw new Error('Winner has insufficient locked funds to settle auction.');
      }

      await Wallet.findOneAndUpdate({ _id: escrowWallet._id }, { $inc: { lockedBalance: escrowAmount, version: 1 } }, { session });
      if (commissionAmount > 0) {
        await Wallet.findOneAndUpdate({ _id: systemWallet._id }, { $inc: { availableBalance: commissionAmount, version: 1 } }, { session });
      }

      const entries = [
        { walletId: winnerWallet._id, type: 'DEBIT', balanceType: 'LOCKED', amount: winningBid },
        { walletId: escrowWallet._id, type: 'CREDIT', balanceType: 'LOCKED', amount: escrowAmount }
      ];
      if (commissionAmount > 0) {
        entries.push({ walletId: systemWallet._id, type: 'CREDIT', balanceType: 'AVAILABLE', amount: commissionAmount });
      }

      await LedgerService.recordTransaction(
        {
          referenceType: 'ESCROW_HOLD_PAYOUT',
          referenceId: auctionId,
          idempotencyKey: escrowTxKey,
          description: `Escrow hold payout (${finalValueCommissionPct}% FVF: ₹${commissionAmount}, Escrow: ₹${escrowAmount})`
        },
        entries,
        session
      );
    }

    return { grossAmount: winningBid, commissionAmount, escrowAmount };
  }

  /**
   * Process Buy Now instant purchase (Hold Seller payout in Escrow pending shipment/delivery)
   */
  static async processBuyNowPayment({ buyerId, sellerId, buyNowPrice, finalValueCommissionPct, auctionId, idempotencyKey }, session) {
    const txKey = idempotencyKey || `buynow-${auctionId}-${buyerId}`;
    const commissionAmount = Math.round(buyNowPrice * (finalValueCommissionPct / 100) * 100) / 100;
    const escrowAmount = Number((buyNowPrice - commissionAmount).toFixed(2));

    if (await this.checkIdempotency(txKey, session)) {
      return {
        buyerWallet: await this.getWalletByUserId(buyerId, session),
        grossAmount: buyNowPrice,
        commissionAmount,
        escrowAmount
      };
    }

    const buyerWallet = await this.getWalletByUserId(buyerId, session);
    const systemWallet = await this.getSystemWallet(session);
    const escrowWallet = await this.getEscrowWallet(session);

    if (buyerWallet.availableBalance < buyNowPrice) {
      throw new Error(`Insufficient wallet balance for Buy Now (Available: ₹${buyerWallet.availableBalance}, Buy Now Price: ₹${buyNowPrice})`);
    }

    const updatedBuyer = await Wallet.findOneAndUpdate(
      { _id: buyerWallet._id, availableBalance: { $gte: buyNowPrice } },
      { $inc: { availableBalance: -buyNowPrice, version: 1 } },
      { session, returnDocument: 'after' }
    );

    if (!updatedBuyer) {
      throw new Error(`Insufficient wallet balance for Buy Now (Available: ₹${buyerWallet.availableBalance}, Buy Now Price: ₹${buyNowPrice})`);
    }

    await Wallet.findOneAndUpdate({ _id: escrowWallet._id }, { $inc: { lockedBalance: escrowAmount, version: 1 } }, { session });
    if (commissionAmount > 0) {
      await Wallet.findOneAndUpdate({ _id: systemWallet._id }, { $inc: { availableBalance: commissionAmount, version: 1 } }, { session });
    }

    const entries = [
      { walletId: buyerWallet._id, type: 'DEBIT', balanceType: 'AVAILABLE', amount: buyNowPrice },
      { walletId: escrowWallet._id, type: 'CREDIT', balanceType: 'LOCKED', amount: escrowAmount }
    ];
    if (commissionAmount > 0) {
      entries.push({ walletId: systemWallet._id, type: 'CREDIT', balanceType: 'AVAILABLE', amount: commissionAmount });
    }

    await LedgerService.recordTransaction(
      {
        referenceType: 'ESCROW_HOLD_PAYOUT',
        referenceId: auctionId,
        idempotencyKey: txKey,
        description: `Buy Now escrow hold (FVF Commission: ₹${commissionAmount}, Escrow: ₹${escrowAmount})`
      },
      entries,
      session
    );

    return { buyerWallet: updatedBuyer, grossAmount: buyNowPrice, commissionAmount, escrowAmount };
  }

  /**
   * Deposit funds via Mock Payment Gateway (GATEWAY AVAILABLE DEBIT -> User AVAILABLE CREDIT)
   */
  static async depositFunds({ userId, amount, method = 'UPI', idempotencyKey }, session) {
    const txKey = idempotencyKey || `deposit-${userId}-${Date.now()}`;
    if (await this.checkIdempotency(txKey, session)) {
      return await this.getWalletByUserId(userId, session);
    }

    const userWallet = await this.getWalletByUserId(userId, session);
    const gatewayWallet = await this.getGatewayWallet(session);

    const [payment] = await MockPayment.create([{
      userId,
      amount,
      method,
      paymentType: 'WALLET_DEPOSIT',
      status: 'SUCCESS',
      idempotencyKey: txKey
    }], { session, ordered: true });

    await Wallet.findOneAndUpdate(
      { _id: gatewayWallet._id },
      { $inc: { availableBalance: -amount, version: 1 } },
      { session }
    );

    const updatedUser = await Wallet.findOneAndUpdate(
      { _id: userWallet._id },
      { $inc: { availableBalance: amount, version: 1 } },
      { session, returnDocument: 'after' }
    );

    await LedgerService.recordTransaction(
      {
        referenceType: 'WALLET_DEPOSIT',
        referenceId: payment._id,
        idempotencyKey: txKey,
        description: `Wallet deposit of ₹${amount} via ${method}`
      },
      [
        { walletId: gatewayWallet._id, type: 'DEBIT', balanceType: 'AVAILABLE', amount },
        { walletId: userWallet._id, type: 'CREDIT', balanceType: 'AVAILABLE', amount }
      ],
      session
    );

    return updatedUser;
  }

  /**
   * Withdraw available funds via Mock Payment Gateway (User AVAILABLE DEBIT -> GATEWAY AVAILABLE CREDIT)
   */
  static async withdrawFunds({ userId, amount, payoutDetails = 'Mock Bank/UPI', idempotencyKey }, session) {
    const txKey = idempotencyKey || `withdraw-${userId}-${Date.now()}`;
    if (await this.checkIdempotency(txKey, session)) {
      return await this.getWalletByUserId(userId, session);
    }

    const userWallet = await this.getWalletByUserId(userId, session);
    if (userWallet.availableBalance < amount) {
      throw new Error(`Insufficient available balance for withdrawal (Available: ₹${userWallet.availableBalance}, Requested: ₹${amount})`);
    }

    const updatedUser = await Wallet.findOneAndUpdate(
      { _id: userWallet._id, availableBalance: { $gte: amount } },
      { $inc: { availableBalance: -amount, version: 1 } },
      { session, returnDocument: 'after' }
    );

    if (!updatedUser) {
      throw new Error(`Insufficient available balance for withdrawal (Available: ₹${userWallet.availableBalance}, Requested: ₹${amount})`);
    }

    const gatewayWallet = await this.getGatewayWallet(session);
    await Wallet.findOneAndUpdate(
      { _id: gatewayWallet._id },
      { $inc: { availableBalance: amount, version: 1 } },
      { session }
    );

    const [payment] = await MockPayment.create([{
      userId,
      amount,
      method: 'PAYOUT',
      payoutDetails,
      paymentType: 'WALLET_WITHDRAWAL',
      status: 'SUCCESS',
      idempotencyKey: txKey
    }], { session, ordered: true });

    await LedgerService.recordTransaction(
      {
        referenceType: 'WALLET_WITHDRAWAL',
        referenceId: payment._id,
        idempotencyKey: txKey,
        description: `Wallet withdrawal of ₹${amount} to ${payoutDetails}`
      },
      [
        { walletId: userWallet._id, type: 'DEBIT', balanceType: 'AVAILABLE', amount },
        { walletId: gatewayWallet._id, type: 'CREDIT', balanceType: 'AVAILABLE', amount }
      ],
      session
    );

    return updatedUser;
  }

  static async getPendingEscrowBalance(userId) {
    const Auction = mongoose.model('Auction');
    const orders = await Auction.find({
      sellerId: userId,
      status: 'COMPLETED',
      'fulfillment.status': { $in: ['AWAITING_SHIPMENT', 'SHIPPED'] }
    })
      .select('fulfillment.escrowAmount')
      .lean();
    const total = orders.reduce((sum, a) => sum + (a.fulfillment?.escrowAmount || 0), 0);
    return Number(total.toFixed(2));
  }
}

module.exports = WalletService;
