// Fix DNS resolution for MongoDB Atlas on Windows
import dns from 'dns';
dns.setServers(['8.8.8.8', '8.8.4.4', '1.1.1.1']);

import mongoose from 'mongoose';
import dotenv from 'dotenv';
import path from 'path';
import assert from 'assert';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.join(__dirname, '../.env') });

import User from '../models/User.js';
import Wallet from '../models/Wallet.js';
import Auction from '../models/Auction.js';
import Participation from '../models/Participation.js';
import Transaction from '../models/Transaction.js';
import LedgerEntry from '../models/LedgerEntry.js';
import PlatformSettings from '../models/PlatformSettings.js';
import AuctionService from '../services/auctionService.js';
import BiddingService from '../services/biddingService.js';
import WalletService from '../services/walletService.js';
import PlatformSettingsService from '../services/platformSettingsService.js';
import { joinAuction, unjoinAuction } from '../controllers/joinController.js';

function createMockRes() {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    }
  };
  return res;
}

async function createTestUser(name, initialBalance = 20000) {
  const user = await User.create({
    name,
    email: `${Date.now()}_${Math.random().toString(36).slice(2)}@test.com`,
    password: 'password123',
    role: 'user'
  });
  await Wallet.create({
    userId: user._id,
    availableBalance: initialBalance,
    lockedBalance: 0,
    version: 0
  });
  return user;
}

async function createTestAuction(sellerId, opts = {}) {
  return await Auction.create({
    title: opts.title || 'Refundable Deposit Test Item',
    description: 'Testing 100% refundable entry deposit',
    startingPrice: opts.startingPrice ?? 1000,
    currentHighestBid: opts.startingPrice ?? 1000,
    buyNowPrice: opts.buyNowPrice ?? null,
    entryFee: opts.entryFee ?? 500,
    sellerId,
    listingType: opts.listingType || 'STANDARD',
    finalValueCommissionPct: opts.finalValueCommissionPct ?? 8,
    endDate: opts.endDate || new Date(Date.now() + 86400000),
    status: 'ACTIVE'
  });
}

async function joinViaController(auctionId, userId) {
  const req = { params: { id: auctionId.toString() }, body: {}, user: { id: userId.toString() } };
  const res = createMockRes();
  await joinAuction(req, res);
  assert.ok(res.statusCode < 400, `Join failed with ${res.statusCode}: ${JSON.stringify(res.body)}`);
  return res.body;
}

async function unjoinViaController(auctionId, userId) {
  const req = { params: { id: auctionId.toString() }, body: {}, user: { id: userId.toString() } };
  const res = createMockRes();
  await unjoinAuction(req, res);
  assert.ok(res.statusCode < 400, `Unjoin failed with ${res.statusCode}: ${JSON.stringify(res.body)}`);
  return res.body;
}

async function assertAuctionLedgerZeroSum(auctionId) {
  const txs = await Transaction.find({ referenceId: auctionId });
  assert.ok(txs.length > 0, 'Expected at least one transaction for auction');
  for (const tx of txs) {
    const entries = await LedgerEntry.find({ transactionId: tx._id });
    assert.ok(entries.length >= 2, `Transaction ${tx._id} must have >= 2 ledger entries`);
    let net = 0;
    for (const e of entries) {
      net += e.type === 'CREDIT' ? e.amount : -e.amount;
    }
    assert.ok(Math.abs(net) < 0.0001, `Transaction ${tx.referenceType} (${tx._id}) is not zero-sum: ${net}`);
  }
}

async function runTests() {
  console.log('Connecting to MongoDB for Refundable Entry Deposit Verification...');
  await mongoose.connect(process.env.MONGO_URI);
  console.log('MongoDB Connected.\n');

  await PlatformSettingsService.getSettings();
  const results = [];

  async function testWrapper(num, title, fn) {
    try {
      console.log(`=== TEST ${num}: ${title} ===`);
      await fn();
      console.log(`✅ PASSED: ${title}\n`);
      results.push({ num, title, status: 'PASSED' });
    } catch (err) {
      console.error(`❌ FAILED: ${title} -> ${err.message}\n`);
      results.push({ num, title, status: 'FAILED', error: err.message });
    }
  }

  // TEST 0: Schema default check
  await testWrapper(0, 'PlatformSettings schema defaults entryFeeCommissionPct to 0', async () => {
    const schemaDefault = PlatformSettings.schema.path('entryFeeCommissionPct').defaultValue;
    assert.strictEqual(schemaDefault, 0, `Expected default 0, got ${schemaDefault}`);
  });

  // TEST 1: Join + Unjoin (0 bids)
  await testWrapper(1, 'Join & Unjoin (0 bids) — 100% deposit held in Escrow and 100% refunded', async () => {
    const escrowBefore = (await WalletService.getEscrowWallet()).lockedBalance;
    const systemBefore = (await WalletService.getSystemWallet()).availableBalance;

    const seller = await createTestUser('Seller_Unjoin', 20000);
    const buyer = await createTestUser('Buyer_Unjoin', 20000);
    const auction = await createTestAuction(seller._id, { startingPrice: 1000, entryFee: 500 });

    await joinViaController(auction._id, buyer._id);

    const escrowMid = (await WalletService.getEscrowWallet()).lockedBalance;
    const systemMid = (await WalletService.getSystemWallet()).availableBalance;
    const buyerMid = await Wallet.findOne({ userId: buyer._id });

    assert.strictEqual(escrowMid - escrowBefore, 500, 'Escrow must hold 100% of ₹500 deposit');
    assert.strictEqual(systemMid - systemBefore, 0, 'System wallet must receive ₹0 from entry deposit');
    assert.strictEqual(buyerMid.availableBalance, 19500, 'Buyer available must drop by ₹500');

    await unjoinViaController(auction._id, buyer._id);

    const escrowAfter = (await WalletService.getEscrowWallet()).lockedBalance;
    const systemAfter = (await WalletService.getSystemWallet()).availableBalance;
    const buyerAfter = await Wallet.findOne({ userId: buyer._id });

    assert.strictEqual(escrowAfter, escrowBefore, 'Escrow lockedBalance must return to pre-auction level');
    assert.strictEqual(systemAfter, systemBefore, 'System wallet must remain unchanged');
    assert.strictEqual(buyerAfter.availableBalance, 20000, 'Buyer must receive 100% deposit refund');

    await assertAuctionLedgerZeroSum(auction._id);
  });

  // TEST 2: COMPLETED auction
  await testWrapper(2, 'COMPLETED auction — Winner & losers get 100% deposit refund; Seller gets only Bid - FVF%', async () => {
    const escrowBefore = (await WalletService.getEscrowWallet()).lockedBalance;
    const systemBefore = (await WalletService.getSystemWallet()).availableBalance;

    const seller = await createTestUser('Seller_Comp', 20000);
    const winner = await createTestUser('Winner_Comp', 20000);
    const loser = await createTestUser('Loser_Comp', 20000);
    const auction = await createTestAuction(seller._id, {
      startingPrice: 1000,
      entryFee: 500,
      finalValueCommissionPct: 8
    });

    await joinViaController(auction._id, winner._id);
    await joinViaController(auction._id, loser._id);

    const escrowMid = (await WalletService.getEscrowWallet()).lockedBalance;
    assert.strictEqual(escrowMid - escrowBefore, 1000, 'Escrow must hold ₹1000 for 2 participants');

    await BiddingService.placeBid({ auctionId: auction._id, userId: loser._id, amount: 2000 });
    await BiddingService.placeBid({ auctionId: auction._id, userId: winner._id, amount: 3000 });

    await AuctionService.transitionToPendingResolution(auction._id, { force: true });
    const finalized = await AuctionService.finalizeAuction(auction._id);
    assert.strictEqual(finalized.status, 'COMPLETED');

    const escrowAfter = (await WalletService.getEscrowWallet()).lockedBalance;
    const systemAfter = (await WalletService.getSystemWallet()).availableBalance;
    const sellerWallet = await Wallet.findOne({ userId: seller._id });
    const winnerWallet = await Wallet.findOne({ userId: winner._id });
    const loserWallet = await Wallet.findOne({ userId: loser._id });

    const expectedCommission = Math.round(3000 * 0.08); // 240
    const expectedSellerNet = 3000 - expectedCommission; // 2760

    assert.strictEqual(escrowAfter, escrowBefore, 'Escrow lockedBalance must net back to 0 for auction');
    assert.strictEqual(systemAfter - systemBefore, expectedCommission, 'System only gets FVF commission');
    assert.strictEqual(sellerWallet.availableBalance, 20000 + expectedSellerNet, 'Seller gets only winningBid - FVF');
    assert.strictEqual(winnerWallet.availableBalance, 20000 - 3000, 'Winner gets 100% deposit back, pays only winning bid');
    assert.strictEqual(winnerWallet.lockedBalance, 0, 'Winner lockedBalance must be 0');
    assert.strictEqual(loserWallet.availableBalance, 20000, 'Loser gets 100% deposit & outbid funds back');

    await assertAuctionLedgerZeroSum(auction._id);
  });

  // TEST 3: UNSOLD auction
  await testWrapper(3, 'UNSOLD auction — All participants get 100% deposit refund; Seller gets ₹0', async () => {
    const escrowBefore = (await WalletService.getEscrowWallet()).lockedBalance;
    const systemBefore = (await WalletService.getSystemWallet()).availableBalance;

    const seller = await createTestUser('Seller_Unsold', 20000);
    const p1 = await createTestUser('P1_Unsold', 20000);
    const p2 = await createTestUser('P2_Unsold', 20000);
    const auction = await createTestAuction(seller._id, { startingPrice: 1000, entryFee: 400 });

    await joinViaController(auction._id, p1._id);
    await joinViaController(auction._id, p2._id);

    await AuctionService.transitionToPendingResolution(auction._id, { force: true });
    const finalized = await AuctionService.finalizeAuction(auction._id);
    assert.strictEqual(finalized.status, 'UNSOLD');

    const escrowAfter = (await WalletService.getEscrowWallet()).lockedBalance;
    const systemAfter = (await WalletService.getSystemWallet()).availableBalance;
    const sellerWallet = await Wallet.findOne({ userId: seller._id });
    const p1Wallet = await Wallet.findOne({ userId: p1._id });
    const p2Wallet = await Wallet.findOne({ userId: p2._id });

    assert.strictEqual(escrowAfter, escrowBefore, 'Escrow must net back to 0');
    assert.strictEqual(systemAfter, systemBefore, 'System gets ₹0 on unsold auction');
    assert.strictEqual(sellerWallet.availableBalance, 20000, 'Seller gets ₹0 on unsold auction');
    assert.strictEqual(p1Wallet.availableBalance, 20000, 'Participant 1 gets 100% deposit back');
    assert.strictEqual(p2Wallet.availableBalance, 20000, 'Participant 2 gets 100% deposit back');

    await assertAuctionLedgerZeroSum(auction._id);
  });

  // TEST 4: Buy Now
  await testWrapper(4, 'Buy Now — All participants (incl. Buy Now buyer) get 100% deposit refund; Seller gets only BuyNow - FVF%', async () => {
    const escrowBefore = (await WalletService.getEscrowWallet()).lockedBalance;
    const systemBefore = (await WalletService.getSystemWallet()).availableBalance;

    const seller = await createTestUser('Seller_BN', 20000);
    const buyer = await createTestUser('Buyer_BN', 20000);
    const otherBidder = await createTestUser('Other_BN', 20000);
    const auction = await createTestAuction(seller._id, {
      startingPrice: 1000,
      buyNowPrice: 5000,
      entryFee: 600,
      finalValueCommissionPct: 8
    });

    await joinViaController(auction._id, buyer._id);
    await joinViaController(auction._id, otherBidder._id);
    await BiddingService.placeBid({ auctionId: auction._id, userId: otherBidder._id, amount: 2000 });

    const completed = await AuctionService.executeBuyNow({
      auctionId: auction._id,
      buyerId: buyer._id,
      idempotencyKey: `bn-refund-test-${auction._id}`
    });
    assert.strictEqual(completed.status, 'COMPLETED');
    assert.strictEqual(completed.buyNowPurchased, true);

    const escrowAfter = (await WalletService.getEscrowWallet()).lockedBalance;
    const systemAfter = (await WalletService.getSystemWallet()).availableBalance;
    const sellerWallet = await Wallet.findOne({ userId: seller._id });
    const buyerWallet = await Wallet.findOne({ userId: buyer._id });
    const otherWallet = await Wallet.findOne({ userId: otherBidder._id });

    const expectedCommission = Math.round(5000 * 0.08); // 400
    const expectedSellerNet = 5000 - expectedCommission; // 4600

    assert.strictEqual(escrowAfter, escrowBefore, 'Escrow must net back to 0');
    assert.strictEqual(systemAfter - systemBefore, expectedCommission, 'System only gets FVF commission');
    assert.strictEqual(sellerWallet.availableBalance, 20000 + expectedSellerNet, 'Seller gets only BuyNow - FVF');
    assert.strictEqual(buyerWallet.availableBalance, 20000 - 5000, 'Buy Now buyer gets ₹600 deposit back, pays ₹5000');
    assert.strictEqual(otherWallet.availableBalance, 20000, 'Other bidder gets ₹2000 bid + ₹600 deposit back');
    assert.strictEqual(otherWallet.lockedBalance, 0, 'Other bidder lockedBalance must be 0');

    await assertAuctionLedgerZeroSum(auction._id);
  });

  // TEST 5: CANCELED auction (0 bids)
  await testWrapper(5, 'CANCELED auction (0 bids) — 100% deposits refunded from Escrow', async () => {
    const escrowBefore = (await WalletService.getEscrowWallet()).lockedBalance;
    const systemBefore = (await WalletService.getSystemWallet()).availableBalance;

    const seller = await createTestUser('Seller_Cancel', 20000);
    const b1 = await createTestUser('B1_Cancel', 20000);
    const b2 = await createTestUser('B2_Cancel', 20000);
    const auction = await createTestAuction(seller._id, { startingPrice: 1000, entryFee: 350 });

    await joinViaController(auction._id, b1._id);
    await joinViaController(auction._id, b2._id);

    const canceled = await AuctionService.cancelAuctionWithRefunds(auction._id, seller._id);
    assert.strictEqual(canceled.status, 'CANCELED');

    const escrowAfter = (await WalletService.getEscrowWallet()).lockedBalance;
    const systemAfter = (await WalletService.getSystemWallet()).availableBalance;
    const b1Wallet = await Wallet.findOne({ userId: b1._id });
    const b2Wallet = await Wallet.findOne({ userId: b2._id });

    assert.strictEqual(escrowAfter, escrowBefore, 'Escrow must net back to 0');
    assert.strictEqual(systemAfter, systemBefore, 'System wallet must be untouched on cancel');
    assert.strictEqual(b1Wallet.availableBalance, 20000, 'Participant 1 gets deposit back');
    assert.strictEqual(b2Wallet.availableBalance, 20000, 'Participant 2 gets deposit back');

    await assertAuctionLedgerZeroSum(auction._id);
  });

  const failed = results.filter(r => r.status === 'FAILED');
  console.log(`Summary: ${results.length - failed.length}/${results.length} passed`);
  await mongoose.disconnect();
  if (failed.length > 0) process.exit(1);
}

runTests().catch(err => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
