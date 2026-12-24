import express from 'express';
const router = express.Router();
import { getJoinedAuctions, increaseBid } from '../controllers/buyerController.js';
import { protect } from '../middleware/authMiddleware.js';

// GET /api/buyer/my-auctions - Get auctions the buyer has joined
router.get('/my-auctions', protect, getJoinedAuctions);

// POST /api/buyer/increase-bid - Increase bid
router.post('/increase-bid', protect, increaseBid);

export default router;
