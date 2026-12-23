const mongoose = require('mongoose');

const walletSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    unique: true,
    required: true
  },
  availableBalance: {
    type: Number,
    required: true,
    min: 0,
    default: 0
  },
  lockedBalance: {
    type: Number,
    required: true,
    min: 0,
    default: 0
  },
  version: {
    type: Number,
    required: true,
    default: 0
  }
}, { timestamps: true, optimisticConcurrency: true });
// here optimisticconcurrency and version thing is important because we want to make sure that when we update the wallet, we are updating the correct version of the wallet and not an outdated version. This is important because we want to make sure that we are not overwriting any changes that have been made to the wallet since we last fetched it.
module.exports = mongoose.model('Wallet', walletSchema);
