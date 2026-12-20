// Fix DNS resolution for MongoDB Atlas on Windows
if (process.platform === 'win32') {
  const dns = require('dns');
  dns.setServers(['8.8.8.8', '8.8.4.4', '1.1.1.1']);
}

const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
const http = require('http');
const mongoose = require('mongoose');
const connectDB = require('./config/db');
const socket = require('./socket');
const AuctionService = require('./services/auctionService');
const FulfillmentService = require('./services/fulfillmentService');
const ReconciliationService = require('./services/reconciliationService');
const PlatformSettingsService = require('./services/platformSettingsService');
const WalletService = require('./services/walletService');

dotenv.config();

const app = express();
app.set('trust proxy', 1);

const server = http.createServer(app);

// Initialize Socket.io
socket.init(server);

const allowedOrigins = (process.env.CLIENT_URL || 'http://localhost:3000')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

// Middleware
app.use(cors({
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin)) {
      return callback(null, true);
    }
    return callback(new Error('Not allowed by CORS'));
  },
  credentials: true
}));
app.use(express.json());

// Health check (mounted before auth/API routes)
app.get('/health', (req, res) => {
  if (mongoose.connection.readyState === 1) {
    return res.status(200).json({
      status: 'ok',
      db: 'connected',
      uptime: process.uptime()
    });
  }
  return res.status(503).json({
    status: 'degraded',
    db: 'disconnected'
  });
});

// Routes
app.use('/api/auth', require('./routes/auth'));
app.use('/api/auctions', require('./routes/auctions'));
app.use('/api/bid', require('./routes/bid'));
app.use('/api/buyer', require('./routes/buyer'));
app.use('/api/join', require('./routes/join'));
app.use('/api/participations', require('./routes/participations'));
app.use('/api/extend', require('./routes/extend'));
app.use('/api/watchlist', require('./routes/watchlist'));
app.use('/api/wallet', require('./routes/walletRoutes'));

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

let isShuttingDown = false;

const gracefulShutdown = async (signal) => {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.log(`[Shutdown] Received ${signal}. Closing server gracefully...`);

  const forceExitTimer = setTimeout(() => {
    console.error('[Shutdown] Force exiting after 10s timeout.');
    process.exit(1);
  }, 10000);
  forceExitTimer.unref();

  const closeDbAndExit = async () => {
    try {
      await mongoose.connection.close();
      console.log('[Shutdown] MongoDB connection closed.');
    } catch (err) {
      console.error('[Shutdown] Error closing MongoDB connection:', err);
    } finally {
      clearTimeout(forceExitTimer);
      process.exit(0);
    }
  };

  try {
    socket.getIo().close();
  } catch (_) {
    // Socket.io may not be initialized
  }

  if (server.listening) {
    server.close(() => {
      closeDbAndExit();
    });
  } else {
    await closeDbAndExit();
  }
};

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
