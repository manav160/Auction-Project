const { isValidObjectId } = require('mongoose');
const FulfillmentService = require('../services/fulfillmentService');

// @desc    Seller marks a completed order as shipped
// @route   POST /api/auctions/:id/ship
const shipOrder = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid auction ID' });
    }
    const { trackingInfo = '' } = req.body || {};
    const auction = await FulfillmentService.markShipped({
      auctionId: req.params.id,
      sellerId: req.user.id,
      trackingInfo
    });
    res.json({
      success: true,
      message: 'Order marked as shipped. Escrow will auto-release in 7 days unless confirmed sooner.',
      auction
    });
  } catch (error) {
    console.error('Ship Order Error:', error);
    res.status(error.statusCode || 400).json({ message: error.message || 'Failed to mark order as shipped' });
  }
};

// @desc    Buyer confirms delivery and releases escrow to seller
// @route   POST /api/auctions/:id/confirm-delivery
const confirmDelivery = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid auction ID' });
    }
    const auction = await FulfillmentService.confirmDelivery({
      auctionId: req.params.id,
      buyerId: req.user.id
    });
    res.json({
      success: true,
      message: 'Delivery confirmed! Escrow funds have been released to the seller.',
      auction
    });
  } catch (error) {
    console.error('Confirm Delivery Error:', error);
    res.status(error.statusCode || 400).json({ message: error.message || 'Failed to confirm delivery' });
  }
};

// @desc    Buyer claims 100% refund after seller misses shipping deadline
// @route   POST /api/auctions/:id/claim-unshipped-refund
const claimUnshippedRefund = async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid auction ID' });
    }
    const auction = await FulfillmentService.claimUnshippedRefund({
      auctionId: req.params.id,
      buyerId: req.user.id
    });
    res.json({
      success: true,
      message: '100% refund processed to your wallet and seller non-shipment penalty recorded.',
      auction
    });
  } catch (error) {
    console.error('Claim Unshipped Refund Error:', error);
    res.status(error.statusCode || 400).json({ message: error.message || 'Failed to claim refund' });
  }
};

module.exports = {
  shipOrder,
  confirmDelivery,
  claimUnshippedRefund
};
