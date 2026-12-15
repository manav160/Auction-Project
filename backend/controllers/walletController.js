const LedgerEntry = require('../models/LedgerEntry');
const User = require('../models/User');
const WalletService = require('../services/walletService');
const { withTransaction } = require('../utils/transaction');

// @desc    Get authenticated user's wallet balances and recent transactions
// @route   GET /api/wallet
const getWallet = async (req, res) => {
  try {
    const [wallet, user, pendingEscrowBalance] = await Promise.all([
      WalletService.getWalletByUserId(req.user.id),
      User.findById(req.user.id).select('unpaidPenalty nonShipmentStrikes sellingSuspendedUntil').lean(),
      WalletService.getPendingEscrowBalance(req.user.id)
    ]);

    const entries = await LedgerEntry.find({ walletId: wallet._id })
      .populate('transactionId', 'referenceType referenceId description createdAt')
      .sort({ createdAt: -1 })
      .limit(30)
      .lean();

    const transactions = entries.map((entry) => ({
      _id: entry._id,
      transactionId: entry.transactionId?._id || null,
      referenceType: entry.transactionId?.referenceType || 'TRANSACTION',
      description: entry.transactionId?.description || '',
      type: entry.type,
      balanceType: entry.balanceType,
      amount: entry.amount,
      createdAt: entry.transactionId?.createdAt || entry.createdAt
    }));

    res.json({
      availableBalance: wallet.availableBalance,
      lockedBalance: wallet.lockedBalance,
      pendingEscrowBalance,
      unpaidPenalty: user?.unpaidPenalty || 0,
      nonShipmentStrikes: user?.nonShipmentStrikes || 0,
      sellingSuspendedUntil: user?.sellingSuspendedUntil || null,
      transactions
    });
  } catch (error) {
    console.error('Get Wallet Error:', error);
    res.status(500).json({ message: error.message || 'Failed to load wallet' });
  }
};

// @desc    Deposit funds into user's wallet via Mock UPI/Card
// @route   POST /api/wallet/deposit
const deposit = async (req, res) => {
  try {
    const { amount, method = 'UPI' } = req.body;
    const numericAmount = Number(amount);

    if (!Number.isFinite(numericAmount) || numericAmount < 100 || numericAmount > 500000) {
      return res.status(400).json({
        message: 'Deposit amount must be between ₹100 and ₹5,00,000.'
      });
    }

    const idempotencyKey =
      req.headers['x-idempotency-key'] ||
      req.headers['idempotency-key'] ||
      req.body?.idempotencyKey ||
      `deposit-${req.user.id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    const result = await withTransaction(async (session) => {
      let updatedWallet = await WalletService.depositFunds(
        {
          userId: req.user.id,
          amount: numericAmount,
          method: String(method || 'UPI').toUpperCase(),
          idempotencyKey
        },
        session
      );

      const user = await User.findById(req.user.id).session(session);
      let penaltySettled = 0;
      if (user && (user.unpaidPenalty || 0) > 0) {
        penaltySettled = Math.min(numericAmount, user.unpaidPenalty);
        if (penaltySettled > 0) {
          updatedWallet = await WalletService.payFee(
            {
              userId: req.user.id,
              amount: penaltySettled,
              referenceType: 'SELLER_NON_SHIPMENT_PENALTY',
              referenceId: user._id,
              idempotencyKey: `penalty-autosettle-${idempotencyKey}`,
              description: `Auto-settled unpaid non-shipment penalty of ₹${penaltySettled} on deposit`
            },
            session
          );
          user.unpaidPenalty = Number((user.unpaidPenalty - penaltySettled).toFixed(2));
          await user.save({ session });
        }
      }

      return { updatedWallet, penaltySettled };
    });

    res.status(201).json({
      success: true,
      message: result.penaltySettled > 0
        ? `Added ₹${numericAmount.toLocaleString('en-IN')} and auto-settled ₹${result.penaltySettled.toLocaleString('en-IN')} unpaid penalty.`
        : `Successfully added ₹${numericAmount.toLocaleString('en-IN')} to your wallet.`,
      availableBalance: result.updatedWallet.availableBalance,
      lockedBalance: result.updatedWallet.lockedBalance,
      penaltySettled: result.penaltySettled
    });
  } catch (error) {
    console.error('Wallet Deposit Error:', error);
    res.status(400).json({ message: error.message || 'Deposit failed' });
  }
};

// @desc    Withdraw available funds from user's wallet
// @route   POST /api/wallet/withdraw
const withdraw = async (req, res) => {
  try {
    const { amount, payoutDetails = 'Mock UPI / Bank' } = req.body;
    const numericAmount = Number(amount);

    if (!Number.isFinite(numericAmount) || numericAmount < 100) {
      return res.status(400).json({
        message: 'Withdrawal amount must be at least ₹100.'
      });
    }

    const idempotencyKey =
      req.headers['x-idempotency-key'] ||
      req.headers['idempotency-key'] ||
      req.body?.idempotencyKey ||
      `withdraw-${req.user.id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    const updatedWallet = await withTransaction(async (session) => {
      return await WalletService.withdrawFunds(
        {
          userId: req.user.id,
          amount: numericAmount,
          payoutDetails: String(payoutDetails || 'Mock UPI / Bank').trim(),
          idempotencyKey
        },
        session
      );
    });

    res.json({
      success: true,
      message: `Withdrawal of ₹${numericAmount.toLocaleString('en-IN')} processed successfully.`,
      availableBalance: updatedWallet.availableBalance,
      lockedBalance: updatedWallet.lockedBalance
    });
  } catch (error) {
    console.error('Wallet Withdraw Error:', error);
    res.status(400).json({ message: error.message || 'Withdrawal failed' });
  }
};

module.exports = {
  getWallet,
  deposit,
  withdraw
};
