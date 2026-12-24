import express from 'express';
const router = express.Router();
import { registerUser, loginUser, getMe, uploadAvatar, removeAvatar, updateProfile } from '../controllers/authController.js';
import { protect } from '../middleware/authMiddleware.js';
import { uploadAvatarImage } from '../middleware/uploadMiddleware.js';

router.post('/register', registerUser);
router.post('/login', loginUser);
router.get('/me', protect, getMe);

// Profile management
router.put('/profile', protect, updateProfile);

// Avatar (profile photo) management
router.post('/avatar', protect, uploadAvatarImage.single('avatar'), uploadAvatar);
router.delete('/avatar', protect, removeAvatar);

export default router;

