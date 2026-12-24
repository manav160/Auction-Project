import express from 'express';
const router = express.Router();
import { getMyParticipations, checkParticipation, getAuctionParticipants } from '../controllers/participationController.js';
import { protect } from '../middleware/authMiddleware.js';

router.get('/me', protect, getMyParticipations);
router.get('/check/:auctionId', protect, checkParticipation);
// GET /api/participations/:auctionId - list all participants of an auction
router.get('/:auctionId', protect, getAuctionParticipants);

export default router;
