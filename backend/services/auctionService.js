const Auction = require('../models/Auction');
const Participation = require('../models/Participation');
const Transaction = require('../models/Transaction');
const { scheduleAuction, cancelAuction, scheduleStart, cancelScheduledStart } = require('../utils/queue');
const { withTransaction } = require('../utils/transaction');
const WalletService = require('./walletService');
const PlatformSettingsService = require('./platformSettingsService');
const socket = require('../socket');

class AuctionService {
  static async scheduleAuctionEnd(auction) {
    scheduleAuction(auction._id.toString(), auction.endDate, async (auctionId) => {
      const resolvedAuction = await this.transitionToPendingResolution(auctionId);
      if (resolvedAuction) await this.finalizeAuction(auctionId);
    });
  }

  static async transitionToPendingResolution(auctionId, options = {}) {
    try {
      const updatedAuction = await withTransaction(async (session) => {
        const auction = await Auction.findById(auctionId).session(session);
        if (!auction || auction.status !== 'ACTIVE') return null;

        if (!options?.force && new Date(auction.endDate) > new Date()) {
          await this.scheduleAuctionEnd(auction);
          return null;
        }

        const query = { _id: auctionId, status: 'ACTIVE' };
        if (!options?.force) query.endDate = { $lte: new Date() };

        return await Auction.findOneAndUpdate(
          query,
          { status: 'PENDING_RESOLUTION' },
          { session, returnDocument: 'after' }
        );
      });

      if (updatedAuction) {

        try {
          socket.getIo().emit('auctionClosed', { auctionId });
        } catch (err) {
          // Socket may be offline during background tasks
        }
      }

      return updatedAuction;
    } catch (error) {
      console.error(`Error transitioning auction ${auctionId}:`, error);
      throw error;
    }
  }

  static async refundAllParticipationDeposits(auctionId, reason, session) {
    const participations = await Participation.find({ auctionId }).session(session);
    for (const participation of participations) {
      if (participation.entryFeePaid > 0) {
        await WalletService.refundEntryFee(
          {
            buyerId: participation.userId,
            entryFeePaid: participation.entryFeePaid,
            auctionId,
            reason
          },
          session
        );
      }
    }
  }

  static async finalizeAuction(auctionId) {
    const settings = await PlatformSettingsService.getSettings();

    return await withTransaction(async (session) => {
      const auction = await Auction.findById(auctionId).session(session);
      if (!auction || auction.status !== 'PENDING_RESOLUTION') {
        throw new Error('Auction is not ready for finalization');
      }

      const status = auction.winnerId ? 'COMPLETED' : 'UNSOLD';
      const commission = auction.finalValueCommissionPct || (
        auction.listingType === 'PREMIUM'
          ? settings.premiumCommissionPct
          : settings.standardCommissionPct
      );

      const payoutDetails = await WalletService.payoutSellerOnFinalization(
        {
          winnerId: auction.winnerId,
          sellerId: auction.sellerId,
          winningBid: auction.currentHighestBid,
          finalValueCommissionPct: commission,
          auctionId: auction._id
        },
        session
      );

      await this.refundAllParticipationDeposits(
        auction._id,
        status === 'COMPLETED' ? 'Auction completed' : 'Auction ended unsold',
        session
      );

      const updateFields = { status };
      if (status === 'COMPLETED' && payoutDetails) {
        updateFields.fulfillment = {
          status: 'AWAITING_SHIPMENT',
          grossAmount: payoutDetails.grossAmount,
          commissionAmount: payoutDetails.commissionAmount,
          escrowAmount: payoutDetails.escrowAmount,
          penaltyCharged: 0,
          shipBy: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000)
        };
      }

      const finalizedAuction = await Auction.findOneAndUpdate(
        { _id: auctionId, status: 'PENDING_RESOLUTION' },
        { $set: updateFields },
        { session, returnDocument: 'after' }
      );


      return finalizedAuction;
    });
  }

  static async executeBuyNow({ auctionId, buyerId, idempotencyKey }) {
    const settings = await PlatformSettingsService.getSettings();
    const key = idempotencyKey || `buynow-${auctionId}-${buyerId}`;

    if (idempotencyKey) {
      const existingTransaction = await Transaction.findOne({ idempotencyKey });
      if (existingTransaction) return Auction.findById(auctionId);
    }

    const completedAuction = await withTransaction(async (session) => {
      const auction = await Auction.findById(auctionId).session(session);
      if (!auction || auction.status !== 'ACTIVE') throw new Error('Auction is no longer available');
      if (!auction.buyNowPrice) throw new Error('Buy Now is not available');
      if (auction.sellerId.toString() === buyerId.toString()) throw new Error('You cannot buy your own auction');
      if (auction.currentHighestBid >= auction.buyNowPrice * 0.7) {
        throw new Error('Buy Now is disabled because bidding has reached 70% of the Buy Now price.');
      }

      const existingTransaction = await Transaction.findOne({ idempotencyKey: key }).session(session);
      if (existingTransaction) return auction;

      // Atomically complete the auction and retrieve the document BEFORE update
      const previousAuction = await Auction.findOneAndUpdate(
        {
          _id: auctionId,
          status: 'ACTIVE',
          buyNowPurchased: false,
          buyNowPrice: { $gt: 0 },
          sellerId: { $ne: buyerId },
          currentHighestBid: { $lt: auction.buyNowPrice * 0.7 }
        },
        {
          status: 'COMPLETED',
          winnerId: buyerId,
          currentHighestBid: auction.buyNowPrice,
          buyNowPurchased: true,
          $push: {
            bids: {
              userId: buyerId,
              amount: auction.buyNowPrice,
              isBuyNow: true
            }
          }
        },
        { session, returnDocument: 'before' }
      );

      if (!previousAuction) {
        throw new Error('Auction was already purchased or bid threshold exceeded');
      }

      // Refund the previous highest bidder
      if (previousAuction.winnerId) {
        await WalletService.unlockFunds(
          {
            userId: previousAuction.winnerId,
            amount: previousAuction.currentHighestBid,
            referenceType: 'REFUND',
            referenceId: previousAuction._id,
            idempotencyKey: `buynow-refund-${previousAuction._id}-${previousAuction.winnerId}-${previousAuction.currentHighestBid}`,
            description: 'Bid refunded after Buy Now'
          },
          session
        );
      }

      const commission = previousAuction.finalValueCommissionPct || (
        previousAuction.listingType === 'PREMIUM'
          ? settings.premiumCommissionPct
          : settings.standardCommissionPct
      );

      const buyNowPayout = await WalletService.processBuyNowPayment(
        {
          buyerId,
          sellerId: previousAuction.sellerId,
          buyNowPrice: previousAuction.buyNowPrice,
          finalValueCommissionPct: commission,
          auctionId: previousAuction._id,
          idempotencyKey: key
        },
        session
      );

      await Auction.findOneAndUpdate(
        { _id: auctionId },
        {
          $set: {
            fulfillment: {
              status: 'AWAITING_SHIPMENT',
              grossAmount: buyNowPayout.grossAmount,
              commissionAmount: buyNowPayout.commissionAmount,
              escrowAmount: buyNowPayout.escrowAmount,
              penaltyCharged: 0,
              shipBy: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000)
            }
          }
        },
        { session }
      );

      await this.refundAllParticipationDeposits(
        previousAuction._id,
        'Auction settled via Buy Now',
        session
      );

      return await Auction.findById(auctionId).session(session);
    });

    this.cancelScheduledEnd(auctionId);

    try {
      socket.getIo().emit('auctionClosed', {
        auctionId,
        winnerId: buyerId,
        winningBid: completedAuction.buyNowPrice,
        buyNowPurchased: true
      });
    } catch (e) {
      // Ignore socket error
    }

    return completedAuction;
  }

  static async cancelAuctionWithRefunds(auctionId, cancelledByUserId) {
    const updatedAuction = await withTransaction(async (session) => {
      const existing = await Auction.findById(auctionId).session(session);
      if (!existing || ['COMPLETED', 'CANCELED', 'UNSOLD'].includes(existing.status)) {
        const err = new Error('Auction not found or already closed');
        err.statusCode = 400;
        throw err;
      }

      if ((existing.bids || []).length > 0) {
        const err = new Error('Cannot cancel an auction after bids have been placed.');
        err.statusCode = 400;
        throw err;
      }

      const auction = await Auction.findOneAndUpdate(
        {
          _id: auctionId,
          status: { $nin: ['COMPLETED', 'CANCELED', 'UNSOLD'] },
          $or: [{ bids: { $size: 0 } }, { bids: { $exists: false } }]
        },
        { status: 'CANCELED' },
        { session, returnDocument: 'before' }
      );

      if (!auction) {
        const err = new Error('Cannot cancel an auction after bids have been placed.');
        err.statusCode = 400;
        throw err;
      }

      await this.refundAllParticipationDeposits(auctionId, 'Auction canceled', session);

      return await Auction.findById(auctionId).session(session);
    });

    this.cancelScheduledEnd(auctionId);
    this.cancelScheduledStart(auctionId);
    return updatedAuction;
  }

  static async scheduleAuctionStart(auction) {
    scheduleStart(auction._id.toString(), auction.startDate, async (auctionId) => {
      await this.activateScheduledAuction(auctionId);
    });
  }

  static async activateScheduledAuction(auctionId) {
    const updatedAuction = await Auction.findOneAndUpdate(
      { _id: auctionId, status: 'SCHEDULED' },
      { $set: { status: 'ACTIVE' } },
      { returnDocument: 'after' }
    );

    if (!updatedAuction) return null;

    await this.scheduleAuctionEnd(updatedAuction);

    try {
      socket.getIo().emit('auctionStarted', {
        auctionId: updatedAuction._id,
        status: 'ACTIVE',
        startDate: updatedAuction.startDate,
        endDate: updatedAuction.endDate
      });
    } catch (err) {
      // Socket may be offline during background tasks or tests
    }

    return updatedAuction;
  }

  static async startAuction(auctionId) {
    const auction = await Auction.findOneAndUpdate(
      { _id: auctionId, status: { $in: ['DRAFT', 'SCHEDULED'] } },
      { status: 'ACTIVE' },
      { returnDocument: 'after' }
    );

    if (!auction) return null;
    this.cancelScheduledStart(auctionId);
    await this.scheduleAuctionEnd(auction);
    return auction;
  }

  static cancelScheduledEnd(auctionId) {
    cancelAuction(auctionId.toString());
  }

  static cancelScheduledStart(auctionId) {
    cancelScheduledStart(auctionId.toString());
  }

  static async recoverActiveAuctions() {
    const auctions = await Auction.find({ status: 'ACTIVE' });
    const now = Date.now();
    let recovered = 0;
    let resolvedOverdue = 0;

    for (const auction of auctions) {
      if (new Date(auction.endDate).getTime() <= now) {
        try {
          const resolved = await this.transitionToPendingResolution(auction._id);
          if (resolved) {
            await this.finalizeAuction(auction._id);
            resolvedOverdue++;
          }
        } catch (err) {
          console.error(`[Recovery] Error finalizing overdue auction ${auction._id}:`, err.message);
        }
      } else {
        await this.scheduleAuctionEnd(auction);
        recovered++;
      }
    }
    console.log(`Recovered ${recovered} active auction(s), resolved ${resolvedOverdue} overdue auction(s)`);
  }

  static async recoverScheduledAuctions() {
    const auctions = await Auction.find({ status: 'SCHEDULED' });
    for (const auction of auctions) {
      await this.scheduleAuctionStart(auction);
    }
    console.log(`Recovered ${auctions.length} scheduled auction(s)`);
  }
}

module.exports = AuctionService;