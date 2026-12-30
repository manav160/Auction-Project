import React, { useState, memo } from 'react';
import { ShieldCheck, Truck, CheckCircle2, AlertTriangle, RotateCcw } from 'lucide-react';
import { formatCurrency, formatDateTime } from '../utils/formatters';

const STATUS_LABELS = {
  AWAITING_SHIPMENT: 'Awaiting Shipment',
  SHIPPED: 'Shipped',
  DELIVERED: 'Delivered',
  REFUNDED_TO_BUYER: 'Refunded to Buyer'
};

const EscrowProtectionCard = ({
  auction,
  onMarkShipped,
  onConfirmDelivery,
  onClaimRefund
}) => {
  const [trackingInfo, setTrackingInfo] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const fulfillment = auction?.fulfillment;
  if (
    auction?.status !== 'COMPLETED' ||
    !fulfillment ||
    !fulfillment.status ||
    fulfillment.status === 'NONE' ||
    (!auction.isOwner && !auction.isWinner)
  ) {
    return null;
  }

  const fStatus = fulfillment.status;
  const shipByMs = fulfillment.shipBy ? new Date(fulfillment.shipBy).getTime() : 0;
  const isOverdue = fStatus === 'AWAITING_SHIPMENT' && shipByMs > 0 && Date.now() > shipByMs;

  const handleShip = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await onMarkShipped(trackingInfo);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="seller-panel-box" style={{ marginTop: '20px' }}>
      <div className="seller-panel-header">
        <h3 style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
          <ShieldCheck size={18} style={{ color: '#10b981' }} />
          Order &amp; Escrow Protection
        </h3>
        <span className="status-pill status-active">
          {STATUS_LABELS[fStatus] || fStatus}
        </span>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px', marginBottom: '14px' }}>
        <div>
          <span className="control-section-label">Escrow Held</span>
          <div style={{ fontWeight: 700, fontSize: '1.05rem', color: '#10b981' }}>
            {formatCurrency(fulfillment.escrowAmount || 0)}
          </div>
        </div>
        {fulfillment.shipBy && fStatus === 'AWAITING_SHIPMENT' && (
          <div>
            <span className="control-section-label">Ship By Deadline</span>
            <div style={{ fontWeight: 600, color: isOverdue ? '#ef4444' : 'var(--text-primary)' }}>
              {formatDateTime(fulfillment.shipBy)} {isOverdue ? '(Overdue)' : ''}
            </div>
          </div>
        )}
        {fulfillment.autoReleaseAt && fStatus === 'SHIPPED' && (
          <div>
            <span className="control-section-label">Auto-Release Escrow</span>
            <div style={{ fontWeight: 600 }}>{formatDateTime(fulfillment.autoReleaseAt)}</div>
          </div>
        )}
        {fulfillment.trackingInfo && (
          <div>
            <span className="control-section-label">Tracking / Handoff Note</span>
            <div style={{ fontWeight: 600 }}>{fulfillment.trackingInfo}</div>
          </div>
        )}
      </div>

      {/* Seller View: Awaiting Shipment */}
      {auction.isOwner && fStatus === 'AWAITING_SHIPMENT' && (
        <form onSubmit={handleShip} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <input
              type="text"
              value={trackingInfo}
              onChange={(e) => setTrackingInfo(e.target.value)}
              placeholder="Tracking number or handoff note (optional)"
              className="form-field"
              style={{ flex: 1, minWidth: '220px' }}
            />
            <button type="submit" disabled={submitting} className="btn-primary-action" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <Truck size={16} />
              {submitting ? 'Updating...' : 'Mark as Shipped'}
            </button>
          </div>
          <p className="form-hint" style={{ color: '#f59e0b', margin: 0, display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.82rem' }}>
            <AlertTriangle size={14} />
            Warning: Failing to ship before {formatDateTime(fulfillment.shipBy)} incurs a 2× commission (min ₹100) non-shipment penalty and an account strike.
          </p>
        </form>
      )}

      {/* Buyer View: Confirm Delivery & Overdue Refund */}
      {auction.isWinner && (fStatus === 'AWAITING_SHIPMENT' || fStatus === 'SHIPPED') && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {fStatus === 'SHIPPED' && (
            <p className="form-hint" style={{ margin: 0, fontSize: '0.84rem' }}>
              Item marked as shipped. Funds will automatically release to the seller on {formatDateTime(fulfillment.autoReleaseAt)} (7-day protection window) unless you confirm delivery earlier.
            </p>
          )}
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={onConfirmDelivery}
              className="btn-primary-action"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
            >
              <CheckCircle2 size={16} />
              Confirm Delivery &amp; Release Payment
            </button>

            {isOverdue && (
              <button
                type="button"
                onClick={onClaimRefund}
                className="danger-button"
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
              >
                <RotateCcw size={16} />
                Claim 100% Refund (Seller Overdue)
              </button>
            )}
          </div>
        </div>
      )}

      {fStatus === 'DELIVERED' && (
        <p style={{ margin: 0, color: '#10b981', fontWeight: 600, fontSize: '0.9rem' }}>
          Delivery confirmed on {formatDateTime(fulfillment.deliveredAt)}. Escrow payment released to seller.
        </p>
      )}

      {fStatus === 'REFUNDED_TO_BUYER' && (
        <p style={{ margin: 0, color: '#ef4444', fontWeight: 600, fontSize: '0.9rem' }}>
          100% refunded to buyer due to missed shipment deadline. Penalty charged: {formatCurrency(fulfillment.penaltyCharged || 0)}.
        </p>
      )}
    </div>
  );
};

export default memo(EscrowProtectionCard);
