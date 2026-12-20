import React, { memo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Sparkles, Clock, Heart, ArrowRight } from 'lucide-react';
import { STATUS_META, normalizeAuctionStatus } from '../utils/constants';
import { formatCurrency, formatTimeLeft } from '../utils/formatters';
import { getImageUrl } from '../utils/config';

const AuctionCard = ({ auction, onExtend, onToggleWatchlist }) => {
  const navigate = useNavigate();
  const handleClick = () => navigate(`/auction/${auction._id}`);

  const rawStatus = normalizeAuctionStatus(auction.status || (auction.isActive ? 'ACTIVE' : 'CANCELED'));
  const meta = STATUS_META[rawStatus] || { label: rawStatus, css: 'status-draft' };

  const isLive = rawStatus === 'ACTIVE';
  const isPremium = auction.listingType === 'PREMIUM';
  const hasBuyNow = auction.buyNowPrice && auction.buyNowPrice > 0 && (!auction.currentHighestBid || auction.currentHighestBid < 0.7 * auction.buyNowPrice);

  const imageSrc = getImageUrl(auction.picture || auction.imageUrl);
  const timeRemaining = formatTimeLeft(auction.endDate, rawStatus);

  return (
    <div className={`auction-card-wrapper ${isPremium ? 'premium-wrapper' : ''}`}>
      <div className={`auction-card ${isPremium ? 'premium-card' : ''}`} onClick={handleClick}>

        {/* Product Image Frame with Overlay Badges */}
        <div className="card-image-box">
          {imageSrc ? (
            <img
              src={imageSrc}
              alt={auction.title}
              className="card-hero-img"
              loading="lazy"
            />
          ) : (
            <div className="card-placeholder-img">
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
                <circle cx="8.5" cy="8.5" r="1.5" />
                <polyline points="21 15 16 10 5 21" />
              </svg>
              <span className="placeholder-text">No Image</span>
            </div>
          )}

          {/* Top-Left Status Badge */}
          <span className={`card-status-badge ${meta.css}`}>
            {meta.isLive && <span className="pulse-dot" />}
            {meta.label}
          </span>

          {/* Top-Right Watchlist Heart Button */}
          {onToggleWatchlist && (
            <button
              type="button"
              className={`card-watchlist-btn ${auction.isWatchlisted ? 'active' : ''}`}
              onClick={(e) => {
                e.stopPropagation();
                onToggleWatchlist(auction._id);
              }}
              title={auction.isWatchlisted ? 'Remove from Watchlist' : 'Add to Watchlist'}
              aria-label="Toggle Watchlist"
            >
              <Heart
                size={16}
                fill={auction.isWatchlisted ? 'currentColor' : 'none'}
                stroke="currentColor"
              />
            </button>
          )}
        </div>

        <div className="card-content-body">
          {/* Eyebrow: Category & Condition */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '4px' }}>
            <span style={{ fontSize: '0.74rem', fontWeight: 600, color: 'var(--text-muted)' }}>
              {auction.category || 'General'}{auction.condition ? ` · ${auction.condition.replace('_', ' ')}` : ''}
            </span>
            {auction.isParticipated && (
              <span style={{ fontSize: '0.72rem', fontWeight: 600, color: 'var(--color-success)' }}>Joined</span>
            )}
          </div>

          <div className="card-title-row">
            <h3 className="card-item-title">
              {isPremium && <Sparkles size={14} style={{ color: 'var(--color-warning)', marginRight: '5px', verticalAlign: 'middle' }} />}
              {auction.title}
            </h3>
          </div>

          {/* Two-Column Price Row */}
          <div
            className="card-financial-box"
            style={{
              display: 'grid',
              gridTemplateColumns: hasBuyNow ? '1fr 1fr' : '1fr',
              gap: '10px',
              padding: '10px 12px',
              borderRadius: '8px',
              background: 'var(--bg-input)',
              border: '1px solid var(--border-subtle)',
              margin: '10px 0'
            }}
          >
            <div>
              <div className="price-label" style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Current Bid</div>
              <div className="price-amount" style={{ fontSize: '1.05rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                {formatCurrency(auction.currentHighestBid || 0)}
              </div>
            </div>
            {hasBuyNow && (
              <div style={{ borderLeft: '1px solid var(--border-color)', paddingLeft: '10px' }}>
                <div className="price-label" style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Buy Now</div>
                <div className="price-amount" style={{ fontSize: '0.95rem', fontWeight: 600, color: 'var(--accent-primary)' }}>
                  {formatCurrency(auction.buyNowPrice)}
                </div>
              </div>
            )}
          </div>

          {/* Compact Footer: Countdown & Participants */}
          <div className="card-meta-details" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
            <span>{auction.participantsCount || 0} / {auction.maxParticipants || 15} joined</span>
            {timeRemaining && (
              <span className={`countdown-val ${timeRemaining.urgency === 'critical' ? 'countdown-critical' : timeRemaining.urgency === 'warning' ? 'countdown-warning' : ''}`}>
                {isLive ? timeRemaining.text : 'Ended'}
              </span>
            )}
          </div>
        </div>

        {onExtend && isLive && (
          <div className="card-extend-bar">
            <button
              className="extend-button"
              onClick={(e) => {
                e.stopPropagation();
                onExtend(auction._id);
              }}
            >
              <Clock size={14} style={{ marginRight: '6px' }} />
              Extend Auction
            </button>
          </div>
        )}

        {/* Subtle primary action */}
        <div className="card-view-action">
          <span className="view-auction-link">
            View Auction <ArrowRight size={14} style={{ marginLeft: '4px', verticalAlign: 'middle' }} />
          </span>
        </div>
      </div>
    </div>
  );
};

export default memo(AuctionCard);
