const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
  },
  email: {
    type: String,
    required: true,
    unique: true,
  },
  password: {
    type: String,
    required: true,
    select: false,
  },
  role: {
    type: String,
    enum: ['user', 'buyer', 'seller'],
    required: true,
    default: 'user',
  },
  avatar: {
    type: String,
    default: null,
  },
  unpaidPenalty: {
    type: Number,
    default: 0,
    min: 0,
  },
  nonShipmentStrikes: {
    type: Number,
    default: 0,
    min: 0,
  },
  sellingSuspendedUntil: {
    type: Date,
    default: null,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },

});

module.exports = mongoose.model('User', userSchema);
