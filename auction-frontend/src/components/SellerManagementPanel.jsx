import React, { memo } from 'react';

const EXTENSION_OPTIONS = [1, 2, 3, 4, 5, 6, 7];

const SellerManagementPanel = ({
  isOwner,
  isLive,
  hasBids = false,
  extendDays,
  setExtendDays,
  onExtend
}) => {
  if (!isOwner || !isLive) return null;

  return (
    <div className="seller-panel-box">
      <div className="seller-panel-header">
        <h3>Seller Management</h3>
        <span className="fee-notice-tag">Extension Fee: ₹100 / Day</span>
      </div>
      
      <div className="seller-action-row">
        <span className="control-section-label">Extend Auction Duration:</span>
        <div className="extend-input-group">
          <select 
            value={extendDays}
            onChange={(e) => setExtendDays(Number(e.target.value))}
            disabled={hasBids}
            className="form-field extend-select"
            style={hasBids ? { opacity: 0.45, cursor: 'not-allowed' } : undefined}
          >
            {EXTENSION_OPTIONS.map((d) => (
              <option key={d} value={d}>{d} Day{d > 1 ? 's' : ''}</option>
            ))}
          </select>
          <button
            onClick={onExtend}
            disabled={hasBids}
            className="btn-primary-action extend-confirm-btn"
            title={hasBids ? 'Locked: Extensions are disabled once bids are placed.' : 'Extend auction duration'}
            style={hasBids ? { opacity: 0.45, cursor: 'not-allowed' } : undefined}
          >
            Extend ({extendDays}d — ₹{extendDays * 100})
          </button>
        </div>
        {hasBids && (
          <p className="form-hint" style={{ color: '#f59e0b', fontSize: '0.8rem', marginTop: '8px', marginBottom: 0 }}>
            Locked: Extensions are disabled once bids are placed.
          </p>
        )}
      </div>
    </div>
  );
};

export default memo(SellerManagementPanel);
