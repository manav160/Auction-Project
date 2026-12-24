import express from 'express';
const router = express.Router();
import { extendAuction } from '../controllers/extendController.js';
import { protect } from '../middleware/authMiddleware.js';

router.post('/', protect, extendAuction);
router.post('/:id', protect, extendAuction);

export default router;

