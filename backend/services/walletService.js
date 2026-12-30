import mongoose from 'mongoose';
import Wallet from '../models/Wallet.js';
import Transaction from '../models/Transaction.js';
import MockPayment from '../models/MockPayment.js';
import Auction from '../models/Auction.js';
import User from '../models/User.js';
import LedgerService from './ledgerService.js';

class WalletService {
  static SYSTEM_USER_ID = new mongoose.Types.ObjectId('000000000000000000000000');
  static ESCROW_USER_ID = new mongoose.Types.ObjectId('111111111111111111111111');
  static GATEWAY_USER_ID = new mongoose.Types.ObjectId('222222222222222222222222');

  static validateAmount(amount) {
    const num = Number(amount);
    if (!Number.isFinite(num) || num < 0.01) {
      throw new Error('Amount must be a finite number of at least 0.01.');
    }
    return num;
  }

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
    const result = await Wallet.findOneAndUpdate(
      { _id: wallet._id, availableBalance: { $gte: amount } },
      { $inc: { availableBalance: -amount, lockedBalance: amount, version: wallet.version } },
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
    const validAmount = this.validateAmount(amount);
    if (await this.checkIdempotency(idempotencyKey, session)) {
      return await this.getWalletByUserId(userId, session);
    }

    const wallet = await this.getWalletByUserId(userId, session);
    const result = await Wallet.findOneAndUpdate(
      { _id: wallet._id, lockedBalance: { $gte: validAmount } },
      { $inc: { availableBalance: validAmount, lockedBalance: -validAmount, version: wallet.version } },
      { session, returnDocument: 'after' }
    );

    if (!result) {
      const freshWallet = await Wallet.findById(wallet._id).session(session);
      throw new Error(`Insufficient locked balance to unlock (Locked: ₹${freshWallet?.lockedBalance ?? wallet.lockedBalance}, Requested: ₹${validAmount})`);
    }

    await LedgerService.recordTransaction(
      { referenceType, referenceId, idempotencyKey, description },
      [
        { walletId: wallet._id, type: 'DEBIT', balanceType: 'LOCKED', amount: validAmount },
        { walletId: wallet._id, type: 'CREDIT', balanceType: 'AVAILABLE', amount: validAmount }
      ],
      session
    );

    return result;
  }

  /**
   * Pay fee to platform (Extension fee, Premium listing fee)
   */
  static async payFee({ userId, amount, referenceType, referenceId, idempotencyKey, description }, session) {
    const validAmount = this.validateAmount(amount);
    if (await this.checkIdempotency(idempotencyKey, session)) {
      return await this.getWalletByUserId(userId, session);
    }

    const wallet = await this.getWalletByUserId(userId, session);
    const updatedWallet = await Wallet.findOneAndUpdate(
      { _id: wallet._id, availableBalance: { $gte: validAmount } },
      { $inc: { availableBalance: -validAmount, version: wallet.version } },
      { session, returnDocument: 'after' }
    );

    if (!updatedWallet) {
      const freshWallet = await Wallet.findById(wallet._id).session(session);
      throw new Error(`Insufficient funds to pay fee (Available: ₹${freshWallet?.availableBalance ?? wallet.availableBalance}, Required Fee: ₹${validAmount})`);
    }

    const systemWallet = await this.getSystemWallet(session);
    await Wallet.findOneAndUpdate(
      { _id: systemWallet._id },
      { $inc: { availableBalance: validAmount, version: 1 } },
      { session }
    );

    await LedgerService.recordTransaction(
      { referenceType, referenceId, idempotencyKey, description },
      [
        { walletId: wallet._id, type: 'DEBIT', balanceType: 'AVAILABLE', amount: validAmount },
        { walletId: systemWallet._id, type: 'CREDIT', balanceType: 'AVAILABLE', amount: validAmount }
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
   * Hold Seller Payout in Escrow on Auction Finalization (Winning bid minus FVF commission)
   */
  static async payoutSellerOnFinalization({ winnerId, sellerId, winningBid, finalValueCommissionPct, auctionId }, session) {
    if (!winnerId || !winningBid || winningBid <= 0) {
      return { grossAmount: 0, commissionAmount: 0, escrowAmount: 0 };
    }

    const validBid = this.validateAmount(winningBid);
    const pct = Number(finalValueCommissionPct);
    if (!Number.isFinite(pct) || pct < 0 || pct >= 100) {
      throw new Error('Commission percentage must be between 0 and less than 100.');
    }

    const escrowTxKey = `escrow-hold-${auctionId}`;
    const commissionAmount = Math.round(validBid * (pct / 100) * 100) / 100;
    const escrowAmount = Number((validBid - commissionAmount).toFixed(2));

    if (await this.checkIdempotency(escrowTxKey, session)) {
      return { grossAmount: validBid, commissionAmount, escrowAmount };
    }

    const winnerWallet = winnerId ? await this.getWalletByUserId(winnerId, session) : null;
    const systemWallet = await this.getSystemWallet(session);
    const escrowWallet = await this.getEscrowWallet(session);

    if (winnerWallet && validBid > 0) {
      const updatedWinner = await Wallet.findOneAndUpdate(
        { _id: winnerWallet._id, lockedBalance: { $gte: validBid } },
        { $inc: { lockedBalance: -validBid, version: 1 } },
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
        { walletId: winnerWallet._id, type: 'DEBIT', balanceType: 'LOCKED', amount: validBid },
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
          description: `Escrow hold payout (${pct}% FVF: ₹${commissionAmount}, Escrow: ₹${escrowAmount})`
        },
        entries,
        session
      );
    }

    return { grossAmount: validBid, commissionAmount, escrowAmount };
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
    const validAmount = this.validateAmount(amount);
    const txKey = idempotencyKey || `deposit-${userId}-${Date.now()}`;
    if (await this.checkIdempotency(txKey, session)) {
      return await this.getWalletByUserId(userId, session);
    }

    const userWallet = await this.getWalletByUserId(userId, session);
    const gatewayWallet = await this.getGatewayWallet(session);

    const [payment] = await MockPayment.create([{
      userId,
      amount: validAmount,
      method,
      paymentType: 'WALLET_DEPOSIT',
      status: 'SUCCESS',
      idempotencyKey: txKey
    }], { session, ordered: true });

    await Wallet.findOneAndUpdate(
      { _id: gatewayWallet._id },
      { $inc: { availableBalance: -validAmount, version: 1 } },
      { session }
    );

    const updatedUser = await Wallet.findOneAndUpdate(
      { _id: userWallet._id },
      { $inc: { availableBalance: validAmount, version: 1 } },
      { session, returnDocument: 'after' }
    );

    let depositedWallet = updatedUser;
    let penaltySettled = 0;
    const user = await User.findById(userId).session(session);
    if (user && user.unpaidPenalty > 0) {
      const autoCollect = Number(Math.min(validAmount, user.unpaidPenalty).toFixed(2));
      if (autoCollect >= 0.01) {
        depositedWallet = await this.payFee(
          {
            userId,
            amount: autoCollect,
            referenceType: 'SELLER_NON_SHIPMENT_PENALTY',
            referenceId: payment._id,
            idempotencyKey: `${txKey}-penalty`,
            description: `Auto-settled unpaid non-shipment penalty from deposit (₹${autoCollect})`
          },
          session
        );

        user.unpaidPenalty = Number(Math.max(0, user.unpaidPenalty - autoCollect).toFixed(2));
        await user.save({ session });
        penaltySettled = autoCollect;
      }
    }

    await LedgerService.recordTransaction(
      {
        referenceType: 'WALLET_DEPOSIT',
        referenceId: payment._id,
        idempotencyKey: txKey,
        description: `Wallet deposit of ₹${validAmount} via ${method}`
      },
      [
        { walletId: gatewayWallet._id, type: 'DEBIT', balanceType: 'AVAILABLE', amount: validAmount },
        { walletId: userWallet._id, type: 'CREDIT', balanceType: 'AVAILABLE', amount: validAmount }
      ],
      session
    );

    depositedWallet.penaltySettled = penaltySettled;
    return depositedWallet;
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

export default WalletService;
