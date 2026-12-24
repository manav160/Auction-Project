import express from 'express';
const router = express.Router();
import {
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
  closeAuction
} from '../controllers/auctionController.js';
import { joinAuction, unjoinAuction } from '../controllers/joinController.js';
import { shipOrder, confirmDelivery, claimUnshippedRefund } from '../controllers/fulfillmentController.js';
import { protect, optionalAuth } from '../middleware/authMiddleware.js';
import upload from '../middleware/uploadMiddleware.js';

router.get('/seller', protect, getSellerAuctions);
router.get('/', optionalAuth, getAuctions);
router.post('/', protect, upload.single('image'), createAuction);
router.get('/:id', optionalAuth, getAuctionById);
router.put('/:id', protect, upload.single('image'), updateAuction);
router.delete('/:id', protect, deleteAuction);
router.post('/:id/publish', protect, publishAuction);
router.post('/:id/close', protect, closeAuction);

// Buy Now
router.post('/:id/buynow', protect, buyNow);

// Join / Participate / Unjoin
router.post('/:id/join', protect, joinAuction);
router.delete('/:id/join', protect, unjoinAuction);
router.get('/:id/participants', protect, getParticipants);

// Bids
router.post('/:id/bid', protect, placeBid);
router.get('/:id/bids', getBidHistory);

// Extend
router.post('/:id/extend', protect, extendAuction);

// Post-auction fulfillment & escrow
router.post('/:id/ship', protect, shipOrder);
router.post('/:id/confirm-delivery', protect, confirmDelivery);
router.post('/:id/claim-unshipped-refund', protect, claimUnshippedRefund);

export default router;
