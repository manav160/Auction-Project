import express from 'express';
const router = express.Router();
import { joinAuction, unjoinAuction } from '../controllers/joinController.js';
import { protect } from '../middleware/authMiddleware.js';

// POST /api/join - Join an auction
router.post('/', protect, joinAuction);

// DELETE /api/join/:auctionId & POST /api/join/:auctionId/unjoin - Leave an auction
router.delete('/:auctionId', protect, unjoinAuction);
router.post('/:auctionId/unjoin', protect, unjoinAuction);

export default router;

