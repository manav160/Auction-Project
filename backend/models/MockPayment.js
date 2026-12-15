const mongoose = require('mongoose');

const mockPaymentSchema = new mongoose.Schema({
  auctionId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Auction',
    required: false,
    default: null
  },
  sellerId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: false,
    default: null
  },
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: false,
    default: null
  },
  amount: {
    type: Number,
    required: true,
    min: 0
  },
  method: {
    type: String,
    default: 'UPI'
  },
  payoutDetails: {
    type: String,
    default: null
  },
  idempotencyKey: {
    type: String,
    default: null
  },
  paymentType: {
    type: String,
    default: 'ExtensionFee'
  },
  status: {
    type: String,
    enum: ['SUCCESS', 'FAILED', 'Success', 'Failed'],
    default: 'SUCCESS'
  }
}, { timestamps: true });

module.exports = mongoose.model('MockPayment', mockPaymentSchema);
