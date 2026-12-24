import express from 'express';
const router = express.Router();
import { placeBid, getBidHistory } from '../controllers/bidController.js';
import { protect } from '../middleware/authMiddleware.js';

// POST /api/bid - Place a bid (auctionId in body)
router.post('/', protect, placeBid);

// GET /api/bid/:auctionId - Get bid history
router.get('/:auctionId', getBidHistory);

export default router;
