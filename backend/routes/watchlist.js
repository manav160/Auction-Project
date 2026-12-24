import express from 'express';
const router = express.Router();
import { toggleWatchlist, getWatchlist } from '../controllers/watchlistController.js';
import { protect } from '../middleware/authMiddleware.js';

router.get('/', protect, getWatchlist);
router.post('/:auctionId/toggle', protect, toggleWatchlist);

export default router;
