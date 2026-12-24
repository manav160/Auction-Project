import express from 'express';
const router = express.Router();
import { getWallet, deposit, withdraw } from '../controllers/walletController.js';
import { protect } from '../middleware/authMiddleware.js';

router.get('/', protect, getWallet);
router.post('/deposit', protect, deposit);
router.post('/withdraw', protect, withdraw);

export default router;
