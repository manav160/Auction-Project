const { isValidObjectId } = require('mongoose');
const Auction = require('../models/Auction');
const Participation = require('../models/Participation');
const User = require('../models/User');
const { enrichAuction, enrichAuctions } = require('../utils/enricher');
const AuctionService = require('../services/auctionService');
const WalletService = require('../services/walletService');
const PlatformSettingsService = require('../services/platformSettingsService');
const { withTransaction } = require('../utils/transaction');
const { placeBid, getBidHistory } = require('./bidController');
const { extendAuction } = require('./extendController');

/**
 * Validates that startingPrice is strictly below 70% of buyNowPrice so Buy Now is active at launch.
 */
const validateBuyNowPricing = (startingPrice, buyNowPrice) => {
  if (buyNowPrice == null) return null;
  if (isNaN(buyNowPrice) || buyNowPrice <= 0) {
    return 'Buy Now price must be greater than 0';
  }
  if (!(startingPrice < buyNowPrice * 0.7)) {
    return `Starting price (₹${startingPrice}) must be strictly below 70% of Buy Now price (₹${buyNowPrice}) so Buy Now is available at launch.`;
  }
  return null;
};

const MIN_DURATION_MS = 15 * 60 * 1000;
const MAX_DURATION_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Validates auction duration is between 15 minutes and 30 days.
 */
const validateAuctionDuration = (startDate, endDate) => {
  const startMs = startDate ? new Date(startDate).getTime() : Date.now();
  const endMs = new Date(endDate).getTime();
  const durationMs = endMs - startMs;

  if (Number.isNaN(durationMs)) {
    return 'Invalid start or end date.';
  }
  if (durationMs < MIN_DURATION_MS) {
    return 'Auction duration must be at least 15 minutes.';
  }
  if (durationMs > MAX_DURATION_MS) {
    return 'Auction duration cannot exceed 30 days.';
  }
  return null;
};

/**
 * Parses, validates (>= ₹10), deduplicates, and sorts bidIncrementOptions ascending.
 */
const sanitizeBidIncrementOptions = (rawOptions) => {
  if (rawOptions === undefined || rawOptions === null || rawOptions === '') {
    return { options: [100, 500, 1000], error: null };
  }
  let parsed = rawOptions;
  if (!Array.isArray(parsed)) {
    try {
      parsed = JSON.parse(rawOptions);
    } catch {
      return { options: null, error: 'Bid increments must be positive amounts of at least ₹10.' };
    }
  }
  if (!Array.isArray(parsed) || parsed.length === 0) {
    return { options: null, error: 'Bid increments must be positive amounts of at least ₹10.' };
  }
  const nums = parsed.map(Number);
  if (nums.some((n) => !Number.isFinite(n) || n < 10)) {
    return { options: null, error: 'Bid increments must be positive amounts of at least ₹10.' };
  }
  return {
    options: [...new Set(nums)].sort((a, b) => a - b),
    error: null
  };
};

/**
 * Builds MongoDB query filter from request parameters
 */
const buildAuctionFilter = ({ status, q, search, category, condition, listingType, hasBuyNow, entryFeeType, minPrice, maxPrice }) => {
  const filter = {};

  if (status === 'active') filter.status = 'ACTIVE';
  else if (status === 'closed') filter.status = { $in: ['PENDING_RESOLUTION', 'COMPLETED', 'UNSOLD', 'CANCELED'] };
  else if (status && status !== 'all') filter.status = status.toUpperCase();

  if (listingType && listingType !== 'all') filter.listingType = listingType.toUpperCase();
  if (category && category !== 'all') filter.category = category;
  if (condition && condition !== 'all') filter.condition = condition.toUpperCase();
  if (hasBuyNow === 'true') filter.buyNowPrice = { $ne: null, $gt: 0 };
  if (entryFeeType === 'FREE') filter.entryFee = 0;
  if (entryFeeType === 'PAID') filter.entryFee = { $gt: 0 };

  if (minPrice || maxPrice) {
    filter.startingPrice = {};
    if (minPrice) filter.startingPrice.$gte = parseFloat(minPrice);
    if (maxPrice) filter.startingPrice.$lte = parseFloat(maxPrice);
  }

  const searchTerm = q || search;
  if (searchTerm) {
    filter.$or = [
      { title: { $regex: searchTerm, $options: 'i' } },
      { description: { $regex: searchTerm, $options: 'i' } }
    ];
  }

  return filter;
};

// @desc    Get all auctions with filters, search & pagination
// @route   GET /api/auctions
const getAuctions = async (req, res) => {
  try {
    const filter = buildAuctionFilter(req.query);
    const { page = 1, limit = 24, sort } = req.query;

    const sortOptions = {
      'ending-soon': { endDate: 1 },
      'newest': { createdAt: -1 },
      'highest-bid': { currentHighestBid: -1 },
      'buy-now-asc': { buyNowPrice: 1 },
      'buy-now-desc': { buyNowPrice: -1 },
      'most-participants': { participantsCount: -1 }
    };
    const sortOption = sortOptions[sort] || { listingType: -1, createdAt: -1 };

    const pageNum = parseInt(page, 10) || 1;
    const limitNum = parseInt(limit, 10) || 24;
    const skip = (pageNum - 1) * limitNum;

    const [auctions, totalCount] = await Promise.all([
      Auction.find(filter).populate('sellerId', 'name email').sort(sortOption).skip(skip).limit(limitNum),
      Auction.countDocuments(filter)
    ]);

    const enrichedAuctions = await enrichAuctions(auctions, req.user?.id);

    res.json({
      auctions: enrichedAuctions,
      pagination: {
        total: totalCount,
        page: pageNum,
        pages: Math.ceil(totalCount / limitNum) || 1
      }
    });
  } catch (error) {
    console.error('getAuctions error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// @desc    Get single auction by ID
// @route   GET /api/auctions/:id
const getAuctionById = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid auction ID' });
    }

    const auction = await Auction.findById(req.params.id)
      .populate('sellerId', 'name email')
      .populate('winnerId', 'name email');

    if (!auction) return res.status(404).json({ message: 'Auction not found' });

    const enriched = await enrichAuction(auction, req.user?.id);
    res.json(enriched);
  } catch (error) {
    console.error('getAuctionById error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// @desc    Create an auction
// @route   POST /api/auctions
const createAuction = async (req, res) => {
  try {
    const seller = await User.findById(req.user.id);
    if (!seller) {
      return res.status(404).json({ message: 'User not found' });
    }

    if (seller.sellingSuspendedUntil && Date.now() >= new Date(seller.sellingSuspendedUntil).getTime()) {
      seller.sellingSuspendedUntil = null;
      seller.nonShipmentStrikes = 0;
      await seller.save();
    }

    if (seller.sellingSuspendedUntil) {
      return res.status(403).json({
        message: `Your selling privileges are suspended until ${new Date(seller.sellingSuspendedUntil).toLocaleString()} due to repeated non-shipment strikes.`
      });
    }

    if ((seller.unpaidPenalty || 0) > 0) {
      return res.status(403).json({
        message: `You have an unpaid non-shipment penalty of ₹${seller.unpaidPenalty}. Deposit funds to clear it before listing new auctions.`
      });
    }

    const settings = await PlatformSettingsService.getSettings();
    const {
      title, description, startingPrice, buyNowPrice, category = 'Other', condition = 'NEW',
      startDate, endDate, bidIncrementOptions,
      listingType = 'STANDARD', entryFee = 0
    } = req.body;

    if (!title || !description || startingPrice == null || !endDate) {
      return res.status(400).json({ message: 'Please add all required fields' });
    }

    if (new Date(endDate) <= new Date()) {
      return res.status(400).json({ message: 'End date must be in the future' });
    }

    const durationError = validateAuctionDuration(startDate, endDate);
    if (durationError) {
      return res.status(400).json({ message: durationError });
    }

    const { options: sanitizedIncrements, error: incrementError } = sanitizeBidIncrementOptions(bidIncrementOptions);
    if (incrementError) {
      return res.status(400).json({ message: incrementError });
    }

    const numericStartingPrice = parseFloat(startingPrice);
    if (numericStartingPrice <= 0) {
      return res.status(400).json({ message: 'Starting price must be greater than 0' });
    }

    let numericBuyNowPrice = null;
    if (buyNowPrice != null && buyNowPrice !== '') {
      numericBuyNowPrice = parseFloat(buyNowPrice);
      const pricingError = validateBuyNowPricing(numericStartingPrice, numericBuyNowPrice);
      if (pricingError) {
        return res.status(400).json({ message: pricingError });
      }
    }

    const numericEntryFee = parseFloat(entryFee) || 0;
    if (numericEntryFee < 0 || numericEntryFee > settings.maxEntryFee) {
      return res.status(400).json({ message: `Entry fee must be between ₹0 and ₹${settings.maxEntryFee}` });
    }

    const isPremium = listingType.toUpperCase() === 'PREMIUM';
    const finalValueCommissionPct = isPremium ? settings.premiumCommissionPct : settings.standardCommissionPct;
    const allowedMaxParticipants = isPremium
      ? settings.maxPremiumParticipants
      : settings.maxStandardParticipants;

    const imageUrl = req.file ? req.file.path : null;
    const effectiveStartDate = startDate ? new Date(startDate) : new Date();
    const saveAsDraft = req.body.status === 'DRAFT' || req.body.saveAsDraft === true || req.body.saveAsDraft === 'true';
    const initialStatus = saveAsDraft
      ? 'DRAFT'
      : (effectiveStartDate.getTime() > Date.now() ? 'SCHEDULED' : 'ACTIVE');

    const auction = await withTransaction(async (session) => {
      const [newAuction] = await Auction.create([{
        title,
        description,
        startingPrice: numericStartingPrice,
        buyNowPrice: numericBuyNowPrice,
        category,
        condition,
        startDate: effectiveStartDate,
        endDate,
        imageUrl,
        sellerId: req.user.id,
        bidIncrementOptions: sanitizedIncrements,
        maxParticipants: allowedMaxParticipants,
        endCondition: 'time',
        listingType: isPremium ? 'PREMIUM' : 'STANDARD',
        premiumFeePaid: isPremium ? settings.premiumListingFee : 0,
        entryFee: numericEntryFee,
        finalValueCommissionPct,
        status: initialStatus
      }], { session, ordered: true });

      if (isPremium) {
        await WalletService.payPremiumFee({
          sellerId: req.user.id,
          amount: settings.premiumListingFee,
          auctionId: newAuction._id
        }, session);
      }

      return newAuction;
    });

    if (auction.status === 'SCHEDULED') {
      await AuctionService.scheduleAuctionStart(auction);
    } else if (auction.status === 'ACTIVE') {
      await AuctionService.scheduleAuctionEnd(auction);
    }
    res.status(201).json(auction);
  } catch (error) {
    console.error('Create Auction Error:', error);
    res.status(400).json({ message: error.message || 'Server error creating auction' });
  }
};

// @desc    Execute Buy Now instant purchase
// @route   POST /api/auctions/:id/buynow
const buyNow = async (req, res) => {
  try {
    const auctionId = req.params.id;
    const buyerId = req.user.id;
    const idempotencyKey = req.headers['x-idempotency-key'] || req.headers['idempotency-key'] || req.body?.idempotencyKey;

    const completedAuction = await AuctionService.executeBuyNow({ auctionId, buyerId, idempotencyKey });

    res.json({
      success: true,
      message: 'Buy Now purchase completed successfully! You have won this item.',
      auction: completedAuction
    });
  } catch (error) {
    console.error('Buy Now Error:', error);
    const statusCode = error.statusCode || (error.message?.includes('no longer available') ? 409 : 400);
    res.status(statusCode).json({ message: error.message || 'Failed to process Buy Now purchase' });
  }
};

// @desc    Update an auction before bids are placed
// @route   PUT /api/auctions/:id
const updateAuction = async (req, res) => {
  try {
    const { title, description, startingPrice, buyNowPrice, category, condition, endDate, bidIncrementOptions } = req.body;
    const updateFields = {};

    if (title) updateFields.title = title;
    if (description) updateFields.description = description;
    if (category) updateFields.category = category;
    if (condition) updateFields.condition = condition;

    if (startingPrice !== undefined) {
      const parsedStart = parseFloat(startingPrice);
      if (isNaN(parsedStart) || parsedStart <= 0) {
        return res.status(400).json({ message: 'Starting price must be greater than 0' });
      }
      updateFields.startingPrice = parsedStart;
      updateFields.currentHighestBid = parsedStart;
    }

    if (buyNowPrice !== undefined) {
      updateFields.buyNowPrice = buyNowPrice !== '' && buyNowPrice !== null ? parseFloat(buyNowPrice) : null;
    }

    if (updateFields.startingPrice !== undefined || updateFields.buyNowPrice !== undefined) {
      const existingForPricing = await Auction.findById(req.params.id).select('startingPrice buyNowPrice');
      if (existingForPricing) {
        const effectiveStart = updateFields.startingPrice !== undefined ? updateFields.startingPrice : existingForPricing.startingPrice;
        const effectiveBuyNow = updateFields.buyNowPrice !== undefined ? updateFields.buyNowPrice : existingForPricing.buyNowPrice;
        const pricingError = validateBuyNowPricing(effectiveStart, effectiveBuyNow);
        if (pricingError) {
          return res.status(400).json({ message: pricingError });
        }
      }
    }

    if (endDate) {
      if (new Date(endDate) <= new Date()) {
        return res.status(400).json({ message: 'End date must be in the future' });
      }
      updateFields.endDate = new Date(endDate);
    }

    if (req.body.startDate) {
      updateFields.startDate = new Date(req.body.startDate);
    }

    if (updateFields.endDate || updateFields.startDate) {
      const existingForDates = await Auction.findById(req.params.id).select('startDate endDate');
      if (existingForDates) {
        const effectiveStartDate = updateFields.startDate || existingForDates.startDate;
        const effectiveEndDate = updateFields.endDate || existingForDates.endDate;
        const durationError = validateAuctionDuration(effectiveStartDate, effectiveEndDate);
        if (durationError) {
          return res.status(400).json({ message: durationError });
        }
      }
    }

    if (bidIncrementOptions !== undefined) {
      const { options: sanitizedIncrements, error: incrementError } = sanitizeBidIncrementOptions(bidIncrementOptions);
      if (incrementError) {
        return res.status(400).json({ message: incrementError });
      }
      updateFields.bidIncrementOptions = sanitizedIncrements;
    }

    if (req.file) updateFields.imageUrl = req.file.path;

    const updatedAuction = await Auction.findOneAndUpdate(
      {
        _id: req.params.id,
        sellerId: req.user.id,
        $or: [{ bids: { $size: 0 } }, { bids: { $exists: false } }]
      },
      { $set: updateFields },
      { returnDocument: 'after', runValidators: true }
    );

    if (!updatedAuction) {
      const existing = await Auction.findById(req.params.id);
      if (!existing) return res.status(404).json({ message: 'Auction not found' });
      if (existing.sellerId.toString() !== req.user.id) return res.status(403).json({ message: 'Not authorized to update this auction' });
      if ((existing.bids || []).length > 0) return res.status(400).json({ message: 'Cannot update auction after bids have been placed' });
      return res.status(400).json({ message: 'Failed to update auction' });
    }

    if (updatedAuction.status !== 'DRAFT' && (endDate || req.body.startDate)) {
      if (new Date(updatedAuction.startDate).getTime() > Date.now()) {
        if (updatedAuction.status === 'ACTIVE') {
          updatedAuction.status = 'SCHEDULED';
          await Auction.updateOne({ _id: updatedAuction._id }, { $set: { status: 'SCHEDULED' } });
          AuctionService.cancelScheduledEnd(updatedAuction._id);
        }
        await AuctionService.scheduleAuctionStart(updatedAuction);
      } else if (updatedAuction.status === 'SCHEDULED') {
        const started = await AuctionService.startAuction(updatedAuction._id);
        if (started) return res.json(started);
      } else if (endDate) {
        await AuctionService.scheduleAuctionEnd(updatedAuction);
      }
    }

    res.json(updatedAuction);
  } catch (error) {
    console.error('Update Auction Error:', error);
    if (error.name === 'VersionError') {
      return res.status(409).json({ message: 'Auction was updated concurrently. Please refresh and try again.' });
    }
    res.status(500).json({ message: error.message || 'Server error' });
  }
};

// @desc    Delete an auction before bids are placed
// @route   DELETE /api/auctions/:id
const deleteAuction = async (req, res) => {
  try {
    await withTransaction(async (session) => {
      const auction = await Auction.findOne({
        _id: req.params.id,
        sellerId: req.user.id,
        $or: [{ bids: { $size: 0 } }, { bids: { $exists: false } }]
      }).session(session);

      if (!auction) {
        const existing = await Auction.findById(req.params.id);
        if (!existing) {
          const err = new Error('Auction not found');
          err.statusCode = 404;
          throw err;
        }
        if (existing.sellerId.toString() !== req.user.id) {
          const err = new Error('Not authorized to delete this auction');
          err.statusCode = 403;
          throw err;
        }
        if ((existing.bids || []).length > 0) {
          const err = new Error('Cannot delete auction after bids have been placed');
          err.statusCode = 400;
          throw err;
        }
        throw new Error('Failed to delete auction');
      }

      await Participation.deleteMany({ auctionId: auction._id }).session(session);
      await Auction.deleteOne({ _id: auction._id }).session(session);
    });

    AuctionService.cancelScheduledEnd(req.params.id);
    AuctionService.cancelScheduledStart(req.params.id);
    res.json({ message: 'Auction deleted successfully' });
  } catch (error) {
    console.error('Delete Auction Error:', error);
    res.status(error.statusCode || 500).json({ message: error.message || 'Server error' });
  }
};

// @desc    Get logged-in seller's auctions
// @route   GET /api/auctions/seller
const getSellerAuctions = async (req, res) => {
  try {
    const auctions = await Auction.find({ sellerId: req.user.id }).sort({ createdAt: -1 });
    const enrichedAuctions = await enrichAuctions(auctions, req.user.id);
    res.json(enrichedAuctions);
  } catch (error) {
    console.error('Error in getSellerAuctions:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// @desc    Get participants of an auction
// @route   GET /api/auctions/:id/participants
const getParticipants = async (req, res) => {
  try {
    const auctionId = req.params.id;
    const auction = await Auction.findById(auctionId);
    if (!auction) return res.status(404).json({ message: 'Auction not found' });

    const participants = await Participation.find({ auctionId })
      .populate('userId', 'name email')
      .sort({ joinedAt: -1 });

    res.json({ count: participants.length, participants });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Server error' });
  }
};

// @desc    Close / Cancel an auction manually
// @route   POST /api/auctions/:id/close
const closeAuction = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid auction ID' });
    }

    const auction = await Auction.findById(req.params.id);
    if (!auction) return res.status(404).json({ message: 'Auction not found' });

    if (auction.sellerId.toString() !== req.user.id) {
      return res.status(403).json({ message: 'Only the seller can close the auction' });
    }

    if (!['ACTIVE', 'SCHEDULED', 'DRAFT'].includes(auction.status)) {
      return res.status(400).json({ message: 'Auction is already closed or resolved' });
    }

    if ((auction.bids || []).length > 0) {
      return res.status(400).json({ message: 'Cannot cancel an auction after bids have been placed.' });
    }

    const updatedAuction = await AuctionService.cancelAuctionWithRefunds(auction._id, req.user.id);

    res.json({
      message: 'Auction closed successfully and all entry deposits refunded',
      auction: updatedAuction
    });
  } catch (error) {
    console.error('Close Auction Error:', error);
    res.status(error.statusCode || 400).json({ message: error.message || 'Server error' });
  }
};

// @desc    Publish a DRAFT auction (sets SCHEDULED or ACTIVE and starts timer)
// @route   POST /api/auctions/:id/publish
const publishAuction = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid auction ID' });
    }

    const existing = await Auction.findById(req.params.id);
    if (!existing) return res.status(404).json({ message: 'Auction not found' });

    if (existing.sellerId.toString() !== req.user.id) {
      return res.status(403).json({ message: 'Only the seller can publish this auction' });
    }

    if (existing.status !== 'DRAFT') {
      return res.status(400).json({ message: 'Only DRAFT auctions can be published' });
    }

    if (new Date(existing.endDate) <= new Date()) {
      return res.status(400).json({ message: 'End date must be in the future before publishing' });
    }

    const durationError = validateAuctionDuration(existing.startDate, existing.endDate);
    if (durationError) {
      return res.status(400).json({ message: durationError });
    }

    const targetStatus = new Date(existing.startDate).getTime() > Date.now() ? 'SCHEDULED' : 'ACTIVE';

    const publishedAuction = await Auction.findOneAndUpdate(
      { _id: existing._id, sellerId: req.user.id, status: 'DRAFT' },
      { $set: { status: targetStatus } },
      { returnDocument: 'after' }
    );

    if (!publishedAuction) {
      return res.status(400).json({ message: 'Auction could not be published' });
    }

    if (publishedAuction.status === 'SCHEDULED') {
      await AuctionService.scheduleAuctionStart(publishedAuction);
    } else {
      await AuctionService.scheduleAuctionEnd(publishedAuction);
    }

    res.json({
      success: true,
      message: publishedAuction.status === 'SCHEDULED'
        ? 'Auction published and scheduled for future start.'
        : 'Auction published and is now LIVE!',
      auction: publishedAuction
    });
  } catch (error) {
    console.error('Publish Auction Error:', error);
    res.status(400).json({ message: error.message || 'Server error publishing auction' });
  }
};

module.exports = {
  getAuctions,
  getAuctionById,
  createAuction,
  buyNow,
  updateAuction,
  deleteAuction,
  publishAuction,
  getSellerAuctions,
  getParticipants,
  placeBid,
  getBidHistory,
  extendAuction,
  closeAuction,
};
