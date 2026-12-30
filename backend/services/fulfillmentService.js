import Auction from '../models/Auction.js';
import User from '../models/User.js';
import Wallet from '../models/Wallet.js';
import WalletService from './walletService.js';
import LedgerService from './ledgerService.js';
import PlatformSettingsService from './platformSettingsService.js';
import { withTransaction } from '../utils/transaction.js';
import { scheduleEscrowRelease, cancelEscrowRelease } from '../utils/queue.js';

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

class FulfillmentService {
  static async markShipped({ auctionId, sellerId, trackingInfo = '' }) {
    const updatedAuction = await withTransaction(async (session) => {
      const existing = await Auction.findById(auctionId).session(session);
      if (!existing) {
        const err = new Error('Auction not found');
        err.statusCode = 404;
        throw err;
      }
      if (existing.sellerId.toString() !== sellerId.toString()) {
        const err = new Error('Only the seller can mark this order as shipped');
        err.statusCode = 403;
        throw err;
      }
      if (existing.status !== 'COMPLETED') {
        throw new Error('Only completed auctions can be marked as shipped');
      }
      if (existing.fulfillment?.status !== 'AWAITING_SHIPMENT') {
        throw new Error(`Cannot mark shipped from status: ${existing.fulfillment?.status || 'NONE'}`);
      }

      const now = new Date();
      const autoReleaseAt = new Date(now.getTime() + SEVEN_DAYS_MS);

      const updated = await Auction.findOneAndUpdate(
        {
          _id: auctionId,
          sellerId,
          status: 'COMPLETED',
          'fulfillment.status': 'AWAITING_SHIPMENT'
        },
        {
          $set: {
            'fulfillment.status': 'SHIPPED',
            'fulfillment.trackingInfo': String(trackingInfo || '').trim(),
            'fulfillment.shippedAt': now,
            'fulfillment.autoReleaseAt': autoReleaseAt
          }
        },
        { session, returnDocument: 'after' }
      );

      if (!updated) {
        throw new Error('Order state changed concurrently. Please refresh.');
      }
      return updated;
    });

    scheduleEscrowRelease(
      updatedAuction._id.toString(),
      updatedAuction.fulfillment.autoReleaseAt,
      (id) => this.autoReleaseEscrow(id)
    );

    return updatedAuction;
  }

  static async _releaseEscrowToSeller({ auctionId, allowedStatuses, session }) {
    const updated = await Auction.findOneAndUpdate(
      {
        _id: auctionId,
        status: 'COMPLETED',
        'fulfillment.status': { $in: allowedStatuses }
      },
      {
        $set: {
          'fulfillment.status': 'DELIVERED',
          'fulfillment.deliveredAt': new Date()
        }
      },
      { session, returnDocument: 'after' }
    );

    if (!updated) return null;

    const escrowAmount = updated.fulfillment?.escrowAmount || 0;
    const releaseKey = `escrow-release-${auctionId}`;

    if (escrowAmount > 0 && !(await WalletService.checkIdempotency(releaseKey, session))) {
      const escrowWallet = await WalletService.getEscrowWallet(session);
      const sellerWallet = await WalletService.getWalletByUserId(updated.sellerId, session);

      if (escrowWallet.lockedBalance < escrowAmount) {
        throw new Error(`Insufficient escrow balance to release payout (Escrow: ₹${escrowWallet.lockedBalance}, Required: ₹${escrowAmount})`);
      }

      const updatedEscrow = await Wallet.findOneAndUpdate(
        { _id: escrowWallet._id, lockedBalance: { $gte: escrowAmount } },
        { $inc: { lockedBalance: -escrowAmount, version: 1 } },
        { session }
      );
      if (!updatedEscrow) {
        throw new Error('Insufficient escrow balance for payout/refund.');
      }

      await Wallet.findOneAndUpdate(
        { _id: sellerWallet._id },
        { $inc: { availableBalance: escrowAmount, version: 1 } },
        { session }
      );

      await LedgerService.recordTransaction(
        {
          referenceType: 'ESCROW_RELEASE_PAYOUT',
          referenceId: updated._id,
          idempotencyKey: releaseKey,
          description: `Escrow released to seller upon delivery confirmation (₹${escrowAmount})`
        },
        [
          { walletId: escrowWallet._id, type: 'DEBIT', balanceType: 'LOCKED', amount: escrowAmount },
          { walletId: sellerWallet._id, type: 'CREDIT', balanceType: 'AVAILABLE', amount: escrowAmount }
        ],
        session
      );
    }

    return updated;
  }

  static async confirmDelivery({ auctionId, buyerId }) {
    const updatedAuction = await withTransaction(async (session) => {
      const existing = await Auction.findById(auctionId).session(session);
      if (!existing) {
        const err = new Error('Auction not found');
        err.statusCode = 404;
        throw err;
      }
      if (!existing.winnerId || existing.winnerId.toString() !== buyerId.toString()) {
        const err = new Error('Only the winning buyer can confirm delivery');
        err.statusCode = 403;
        throw err;
      }
      if (existing.status !== 'COMPLETED' || !['AWAITING_SHIPMENT', 'SHIPPED'].includes(existing.fulfillment?.status)) {
        throw new Error('Delivery cannot be confirmed for this order state');
      }

      const released = await this._releaseEscrowToSeller({
        auctionId,
        allowedStatuses: ['AWAITING_SHIPMENT', 'SHIPPED'],
        session
      });
      if (!released) {
        throw new Error('Order state changed concurrently. Please refresh.');
      }
      return released;
    });

    cancelEscrowRelease(auctionId.toString());
    return updatedAuction;
  }

  static async autoReleaseEscrow(auctionId) {
    return await withTransaction(async (session) => {
      return await this._releaseEscrowToSeller({
        auctionId,
        allowedStatuses: ['SHIPPED'],
        session
      });
    });
  }

  static async claimUnshippedRefund({ auctionId, buyerId }) {
    const settings = await PlatformSettingsService.getSettings();

    const updatedAuction = await withTransaction(async (session) => {
      const existing = await Auction.findById(auctionId).session(session);
      if (!existing) {
        const err = new Error('Auction not found');
        err.statusCode = 404;
        throw err;
      }
      if (!existing.winnerId || existing.winnerId.toString() !== buyerId.toString()) {
        const err = new Error('Only the winning buyer can claim an unshipped refund');
        err.statusCode = 403;
        throw err;
      }
      if (existing.status !== 'COMPLETED' || existing.fulfillment?.status !== 'AWAITING_SHIPMENT') {
        throw new Error('Unshipped refund is only available while awaiting shipment');
      }
      if (!existing.fulfillment?.shipBy || Date.now() <= new Date(existing.fulfillment.shipBy).getTime()) {
        throw new Error('Seller shipping deadline has not passed yet');
      }

      const grossAmount = existing.fulfillment.grossAmount || existing.currentHighestBid;
      const commissionAmount = existing.fulfillment.commissionAmount || 0;
      const escrowAmount = existing.fulfillment.escrowAmount || Number((grossAmount - commissionAmount).toFixed(2));

      const multiplier = settings.nonShipmentPenaltyMultiplier ?? 2;
      const minPen = settings.minNonShipmentPenalty ?? 100;
      const rawPenalty = Number((commissionAmount * multiplier).toFixed(2));
      const clampedPenalty = Math.min(Math.max(rawPenalty, minPen), grossAmount);

      const updated = await Auction.findOneAndUpdate(
        {
          _id: auctionId,
          status: 'COMPLETED',
          'fulfillment.status': 'AWAITING_SHIPMENT'
        },
        {
          $set: {
            'fulfillment.status': 'REFUNDED_TO_BUYER',
            'fulfillment.penaltyCharged': clampedPenalty
          }
        },
        { session, returnDocument: 'after' }
      );

      if (!updated) {
        throw new Error('Order state changed concurrently. Please refresh.');
      }

      const refundKey = `unshipped-refund-${auctionId}`;
      if (!(await WalletService.checkIdempotency(refundKey, session))) {
        const escrowWallet = await WalletService.getEscrowWallet(session);
        const systemWallet = await WalletService.getSystemWallet(session);
        const buyerWallet = await WalletService.getWalletByUserId(buyerId, session);

        if (escrowWallet.lockedBalance < escrowAmount) {
          throw new Error('Insufficient escrow balance for unshipped refund');
        }

        const updatedEscrow = await Wallet.findOneAndUpdate(
          { _id: escrowWallet._id, lockedBalance: { $gte: escrowAmount } },
          { $inc: { lockedBalance: -escrowAmount, version: 1 } },
          { session }
        );
        if (!updatedEscrow) {
          throw new Error('Insufficient escrow balance for payout/refund.');
        }

        if (commissionAmount > 0) {
          await Wallet.findOneAndUpdate(
            { _id: systemWallet._id },
            { $inc: { availableBalance: -commissionAmount, version: 1 } },
            { session }
          );
        }

        await Wallet.findOneAndUpdate(
          { _id: buyerWallet._id },
          { $inc: { availableBalance: grossAmount, version: 1 } },
          { session }
        );

        const refundEntries = [
          { walletId: escrowWallet._id, type: 'DEBIT', balanceType: 'LOCKED', amount: escrowAmount },
          { walletId: buyerWallet._id, type: 'CREDIT', balanceType: 'AVAILABLE', amount: grossAmount }
        ];
        if (commissionAmount > 0) {
          refundEntries.splice(1, 0, {
            walletId: systemWallet._id,
            type: 'DEBIT',
            balanceType: 'AVAILABLE',
            amount: commissionAmount
          });
        }

        await LedgerService.recordTransaction(
          {
            referenceType: 'ESCROW_UNSHIPPED_REFUND',
            referenceId: updated._id,
            idempotencyKey: refundKey,
            description: `100% buyer refund due to seller non-shipment (₹${grossAmount})`
          },
          refundEntries,
          session
        );
      }

      const sellerWallet = await WalletService.getWalletByUserId(existing.sellerId, session);
      const collectibleNow = Math.min(sellerWallet.availableBalance, clampedPenalty);
      const remainingUnpaid = Number((clampedPenalty - collectibleNow).toFixed(2));

      if (collectibleNow > 0) {
        await WalletService.payFee(
          {
            userId: existing.sellerId,
            amount: collectibleNow,
            referenceType: 'SELLER_NON_SHIPMENT_PENALTY',
            referenceId: updated._id,
            idempotencyKey: `non-ship-penalty-${auctionId}`,
            description: `Non-shipment penalty for auction "${existing.title}"`
          },
          session
        );
      }

      const seller = await User.findById(existing.sellerId).session(session);
      if (seller) {
        seller.unpaidPenalty = Number(((seller.unpaidPenalty || 0) + remainingUnpaid).toFixed(2));
        seller.nonShipmentStrikes = (seller.nonShipmentStrikes || 0) + 1;
        const maxStrikes = settings.maxNonShipmentStrikes ?? 3;
        const cooldownDays = settings.strikeCooldownDays ?? 14;
        if (seller.nonShipmentStrikes >= maxStrikes) {
          seller.sellingSuspendedUntil = new Date(Date.now() + cooldownDays * 24 * 60 * 60 * 1000);
        }
        await seller.save({ session });
      }

      return updated;
    });

    cancelEscrowRelease(auctionId.toString());
    return updatedAuction;
  }

  static async recoverPendingEscrows() {
    const shippedAuctions = await Auction.find({
      status: 'COMPLETED',
      'fulfillment.status': 'SHIPPED'
    });
    for (const auction of shippedAuctions) {
      const releaseAt = auction.fulfillment?.autoReleaseAt || new Date();
      scheduleEscrowRelease(auction._id.toString(), releaseAt, (id) => this.autoReleaseEscrow(id));
    }
    console.log(`Recovered ${shippedAuctions.length} pending escrow release(s)`);
  }
}

export default FulfillmentService;
