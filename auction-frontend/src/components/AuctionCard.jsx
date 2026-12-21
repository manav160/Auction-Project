import React, { memo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Sparkles, Clock, Heart, ArrowRight, Gavel, Users, ArrowUpRight } from 'lucide-react';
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
        {/* Product Image Frame */}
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

          <span className={`card-status-badge ${meta.css}`}>
            {meta.isLive && <span className="pulse-dot" />}
            {meta.label}
          </span>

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
                size={15}
                fill={auction.isWatchlisted ? 'currentColor' : 'none'}
                stroke="currentColor"
              />
            </button>
          )}
        </div>

        <div className="card-content-body">
          {/* Eyebrow */}
          <div className="card-eyebrow-row">
            <span className="card-eyebrow-text">
              {auction.category || 'Other'}{auction.condition ? ` · ${auction.condition.replace('_', ' ')}` : ''}
            </span>
            {auction.isParticipated && (
              <span className="card-joined-pill">Joined</span>
            )}
          </div>

          {/* 2-line Clamped Title */}
          <h3 className="card-item-title">
            {isPremium && <Sparkles size={14} style={{ color: 'var(--color-warning)', marginRight: '5px', verticalAlign: 'middle' }} />}
            {auction.title}
          </h3>

          {/* Two-Column Price Box */}
          <div className={`card-price-grid ${hasBuyNow ? 'two-col' : ''}`}>
            <div className="card-price-cell">
              <div className="card-price-label">
                <Gavel size={12} />
                <span>Current Bid</span>
              </div>
              <div className="price-amount card-price-val">
                {formatCurrency(auction.currentHighestBid || 0)}
              </div>
            </div>

            {hasBuyNow && (
              <div className="card-price-cell has-divider">
                <div className="card-price-label">
                  <ArrowUpRight size={12} />
                  <span>Buy Now</span>
                </div>
                <div className="price-amount card-price-val buynow">
                  {formatCurrency(auction.buyNowPrice)}
                </div>
              </div>
            )}
          </div>

          {/* Meta Footer */}
          <div className="card-meta-footer">
            <span className="card-meta-item tabular-nums">
              <Users size={13} />
              <span>{auction.participantsCount || 0} / {auction.maxParticipants || 15} joined</span>
            </span>
            <span className="card-meta-sep">|</span>
            {timeRemaining && (
              <span className={`card-meta-item countdown-val ${timeRemaining.urgency === 'critical' ? 'countdown-critical' : timeRemaining.urgency === 'warning' ? 'countdown-warning' : ''}`}>
                <Clock size={13} />
                <span>{isLive ? timeRemaining.text : 'Ended'}</span>
              </span>
            )}
          </div>

          {onExtend && isLive && (
            <button
              type="button"
              className="extend-button"
              style={{ width: '100%', marginTop: '10px' }}
              onClick={(e) => {
                e.stopPropagation();
                onExtend(auction._id);
              }}
            >
              <Clock size={14} style={{ marginRight: '6px' }} />
              Extend Auction
            </button>
          )}

          {/* Full-width Primary View Auction CTA */}
          <button type="button" className="primary-button card-cta-btn">
            <span>View Auction</span>
            <ArrowRight size={15} />
          </button>
        </div>
      </div>
    </div>
  );
};

export default memo(AuctionCard);
