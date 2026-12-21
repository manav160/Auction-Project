import React, { memo } from 'react';
import { Search, Filter, RotateCcw, X, ShieldCheck, Star } from 'lucide-react';
import CustomSelect from './CustomSelect';
import { CATEGORIES, CONDITIONS, LISTING_TIERS } from '../utils/constants';

const MAX_SLIDER_PRICE = 50000;

const AuctionFilterSidebar = ({
  search,
  setSearch,
  category,
  setCategory,
  condition,
  setCondition,
  listingType,
  setListingType,
  status,
  setStatus,
  minPrice,
  setMinPrice,
  maxPrice,
  setMaxPrice,
  isAnyFilterActive,
  showMobileFilters,
  setShowMobileFilters,
  onApplyFilters,
  onClearFilters
}) => {
  const sliderValue =
    maxPrice === '' || Number(maxPrice) >= MAX_SLIDER_PRICE
      ? MAX_SLIDER_PRICE
      : Math.max(0, Number(maxPrice) || 0);

  const handleSliderChange = (e) => {
    const val = Number(e.target.value);
    setMinPrice('');
    setMaxPrice(val >= MAX_SLIDER_PRICE ? '' : String(val));
  };

  return (
    <aside className={`filter-panel-card panel-card ${showMobileFilters ? 'mobile-filters-open' : ''}`}>
      <div className="panel-header filter-panel-header">
        <h3>
          <Filter size={18} style={{ marginRight: '8px', verticalAlign: 'middle' }} />
          Filters
        </h3>
        {showMobileFilters && (
          <button
            type="button"
            className="mobile-filter-close"
            onClick={() => setShowMobileFilters(false)}
            aria-label="Close filters"
          >
            <X size={18} />
          </button>
        )}
        <button
          type="button"
          className="text-button reset-link"
          onClick={onClearFilters}
          style={{
            color: 'var(--primary, #2563eb)',
            fontWeight: 600,
            opacity: isAnyFilterActive ? 1 : 0.75
          }}
        >
          {isAnyFilterActive && <RotateCcw size={13} style={{ marginRight: '4px' }} />}
          Reset All
        </button>
      </div>

      <form onSubmit={onApplyFilters} className="filter-scroll-container">
        {/* Search Input */}
        <div className="form-group">
          <label className="form-label">Search</label>
          <div className="input-with-icon">
            <Search size={15} className="field-icon" />
            <input
              type="text"
              placeholder="Search auctions..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="form-field search-input-glow"
            />
          </div>
        </div>

        {/* Category Filter Chips */}
        <div className="form-group">
          <label className="form-label">Category</label>
          <div className="category-filter-rail" style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            <button
              type="button"
              className={`category-chip ${category === '' ? 'active' : ''}`}
              onClick={() => setCategory('')}
            >
              All
            </button>
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                className={`category-chip ${category === cat ? 'active' : ''}`}
                onClick={() => setCategory(cat)}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {/* Condition Dropdown */}
        <div className="form-group">
          <label className="form-label" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <ShieldCheck size={14} style={{ color: 'var(--text-secondary)' }} />
            Condition
          </label>
          <CustomSelect
            options={[
              { value: '', label: 'Any Condition' },
              ...CONDITIONS.map((cond) => ({ value: cond.value, label: cond.label }))
            ]}
            value={condition}
            onChange={(val) => setCondition(val)}
            placeholder="Any Condition"
          />
        </div>

        {/* Listing Tier Dropdown */}
        <div className="form-group">
          <label className="form-label" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <Star size={14} style={{ color: 'var(--text-secondary)' }} />
            Listing Tier
          </label>
          <CustomSelect
            options={LISTING_TIERS}
            value={listingType}
            onChange={(val) => setListingType(val)}
            placeholder="All Tiers"
          />
        </div>

        {/* Status Segmented Control */}
        <div className="form-group">
          <label className="form-label">Status</label>
          <div className="status-segmented-control">
            <button
              type="button"
              className={`segment-btn ${status === '' ? 'active' : ''}`}
              onClick={() => setStatus('')}
            >
              Live
            </button>
            <button
              type="button"
              className={`segment-btn ${status === 'closed' ? 'active' : ''}`}
              onClick={() => setStatus('closed')}
            >
              Ended
            </button>
            <button
              type="button"
              className={`segment-btn ${status === 'all' ? 'active' : ''}`}
              onClick={() => setStatus('all')}
            >
              All
            </button>
          </div>
        </div>

        {/* Price Range Slider */}
        <div className="form-group">
          <label className="form-label">Price Range</label>
          <input
            type="range"
            min={0}
            max={MAX_SLIDER_PRICE}
            step={500}
            value={sliderValue}
            onChange={handleSliderChange}
            aria-label="Maximum price range"
            style={{
              width: '100%',
              accentColor: '#2563eb',
              cursor: 'pointer',
              margin: '6px 0 4px'
            }}
          />
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              fontSize: '0.78rem',
              fontWeight: 600,
              color: 'var(--text-secondary)',
              fontVariantNumeric: 'tabular-nums'
            }}
          >
            <span>₹0</span>
            <span>
              {sliderValue >= MAX_SLIDER_PRICE
                ? '₹50,000+'
                : `₹${sliderValue.toLocaleString('en-IN')}`}
            </span>
          </div>
        </div>

        {/* Apply Filters Button */}
        <div className="filter-actions-group">
          <button
            type="submit"
            className="btn-primary-action apply-filters-btn"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              background: '#1d4ed8',
              color: '#ffffff',
              borderRadius: '10px',
              fontWeight: 600
            }}
          >
            <Filter size={15} />
            Apply Filters
          </button>
        </div>
      </form>
    </aside>
  );
};

export default memo(AuctionFilterSidebar);
