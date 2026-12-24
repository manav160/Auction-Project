// Fix DNS resolution for MongoDB Atlas on Windows
import dns from 'dns';
dns.setServers(['8.8.8.8', '8.8.4.4', '1.1.1.1']);

import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import http from 'http';
import connectDB from './config/db.js';
import socket from './socket.js';
import AuctionService from './services/auctionService.js';
import FulfillmentService from './services/fulfillmentService.js';
import ReconciliationService from './services/reconciliationService.js';
import PlatformSettingsService from './services/platformSettingsService.js';
import WalletService from './services/walletService.js';
import authRoutes from './routes/auth.js';
import auctionRoutes from './routes/auctions.js';
import bidRoutes from './routes/bid.js';
import buyerRoutes from './routes/buyer.js';
import joinRoutes from './routes/join.js';
import participationRoutes from './routes/participations.js';
import extendRoutes from './routes/extend.js';
import watchlistRoutes from './routes/watchlist.js';
import walletRoutes from './routes/walletRoutes.js';

dotenv.config();

const app = express();
const server = http.createServer(app);

// Initialize Socket.io
socket.init(server);

// Middleware
app.use(cors());
app.use(express.json());

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/auctions', auctionRoutes);
app.use('/api/bid', bidRoutes);
app.use('/api/buyer', buyerRoutes);
app.use('/api/join', joinRoutes);
app.use('/api/participations', participationRoutes);
app.use('/api/extend', extendRoutes);
app.use('/api/watchlist', watchlistRoutes);
app.use('/api/wallet', walletRoutes);

const PORT = process.env.PORT || 3001;

// Connect to DB, run background checks, recover timers, and start server
connectDB().then(async () => {
  // Background reconciliation check
  ReconciliationService.runReconciliation().catch((err) => {
    console.error('[Reconciliation] Error:', err);
  });

  // Initialize Platform Settings cache & internal wallets
  await PlatformSettingsService.getSettings();
  await WalletService.getGatewayWallet();

  // Recovery sweep: re-schedule timers for all ACTIVE, SCHEDULED auctions and SHIPPED escrows
  await AuctionService.recoverActiveAuctions().catch((err) => {
    console.error('[Recovery] Failed to recover active auctions:', err);
  });
  await AuctionService.recoverScheduledAuctions().catch((err) => {
    console.error('[Recovery] Failed to recover scheduled auctions:', err);
  });
  await FulfillmentService.recoverPendingEscrows().catch((err) => {
    console.error('[Recovery] Failed to recover pending escrows:', err);
  });

  server.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
  });
});

