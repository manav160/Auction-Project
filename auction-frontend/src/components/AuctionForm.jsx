import React, { useState, useRef, memo } from 'react';
import api from '../services/api';
import { animateAuctionSuccess, animateAuctionError } from '../utils/auctionAnimations';
import { CATEGORIES, CONDITIONS } from '../utils/constants';

const AuctionForm = ({ onAuctionCreated }) => {
  const now = new Date();
  const defaultStart = now.toISOString().slice(0, 16);
  const defaultEnd = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 16);

  const [formData, setFormData] = useState({
    title: '',
    description: '',
    startingPrice: '',
    buyNowPrice: '',
    category: 'Other',
    condition: 'NEW',
    startDate: '',
    endDate: '',
    bidIncrementOptions: [100, 500, 1000],
    listingType: 'STANDARD',
    entryFee: 0,
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const panelRef = useRef(null);
  const maxRoomCapacity = formData.listingType === 'PREMIUM' ? 100 : 15;

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    setFormData({ ...formData, [name]: type === 'checkbox' ? checked : value });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const parsedStart = parseFloat(formData.startingPrice);
      const parsedBuyNow = formData.buyNowPrice !== '' && formData.buyNowPrice != null
        ? parseFloat(formData.buyNowPrice)
        : null;

      if (parsedBuyNow !== null && !(parsedStart < parsedBuyNow * 0.7)) {
        setError(`Starting price (₹${parsedStart}) must be strictly below 70% of Buy Now price (₹${parsedBuyNow}) so Buy Now is available at launch.`);
        animateAuctionError(panelRef.current);
        setLoading(false);
        return;
      }

      const payload = {
        ...formData,
        startingPrice: parsedStart,
        entryFee: parseFloat(formData.entryFee) || 0,
        endDate: formData.endDate || defaultEnd,
        buyNowPrice: parsedBuyNow,
        category: formData.category,
        condition: formData.condition,
      };
      
      if (!payload.startDate) delete payload.startDate;

      await api.post('/auctions', payload);
      setFormData({
        title: '', description: '', startingPrice: '',
        startDate: '', endDate: '',
        bidIncrementOptions: [100, 500, 1000],
        listingType: 'STANDARD', entryFee: 0,
        category: 'Other', condition: 'NEW', buyNowPrice: ''
      });
      animateAuctionSuccess(panelRef.current);
      if (onAuctionCreated) onAuctionCreated();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to create auction');
      animateAuctionError(panelRef.current);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="panel-card" ref={panelRef}>
      <div className="panel-header">
        <h3>Create New Auction</h3>
      </div>
      {error && <p className="error-text">{error}</p>}
      <form onSubmit={handleSubmit} className="auction-form">

        {/* Listing Type Selection */}
        <div className="form-group">
          <label className="form-label">Listing Tier</label>
          <select 
            name="listingType" 
            value={formData.listingType} 
            onChange={handleChange} 
            className="form-field"
          >
            <option value="STANDARD">Standard (Free Listing, 8% Platform Commission)</option>
            <option value="PREMIUM">⭐ Premium (₹500 Fee, Featured Priority, 5% Reduced Commission, Up to 100 Bidders)</option>
          </select>
        </div>

        {/* Category & Condition Row */}
        <div className="form-row" style={{ display: 'flex', gap: '1rem' }}>
          <div style={{ flex: 1 }}>
            <label className="form-label">Category</label>
            <select
              name="category"
              value={formData.category}
              onChange={handleChange}
              className="form-field"
            >
              {CATEGORIES.map(cat => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>
          </div>
          <div style={{ flex: 1 }}>
            <label className="form-label">Condition</label>
            <select
              name="condition"
              value={formData.condition}
              onChange={handleChange}
              className="form-field"
            >
              {CONDITIONS.map(cond => (
                <option key={cond.value} value={cond.value}>{cond.label}</option>
              ))}
            </select>
          </div>
        </div>

        <input 
          type="text" 
          name="title" 
          placeholder="Auction Title" 
          value={formData.title}
          onChange={handleChange} 
          required 
          className="form-field" 
        />

        <textarea 
          name="description" 
          placeholder="Description" 
          value={formData.description}
          onChange={handleChange} 
          required 
          className="form-field textarea-field" 
        />

        <div className="form-row" style={{ display: 'flex', gap: '1rem' }}>
          <div style={{ flex: 1 }}>
            <label className="form-label">Starting Price (₹)</label>
            <input 
              type="number" 
              name="startingPrice" 
              placeholder="1000" 
              value={formData.startingPrice}
              onChange={handleChange} 
              required 
              className="form-field" 
              min="10" 
            />
          </div>

          <div style={{ flex: 1 }}>
            <label className="form-label">Refundable Entry Deposit (₹)</label>
            <input 
              type="number" 
              name="entryFee" 
              placeholder="0" 
              value={formData.entryFee}
              onChange={handleChange} 
              className="form-field" 
              min="0" 
              max="1000" 
            />
            <span className="form-hint" style={{ fontSize: '0.75rem' }}>₹0 = Free Entry · 100% refunded when auction ends</span>
          </div>
        </div>

        {/* Buy Now Price */}
        <div className="form-group">
          <label className="form-label">Buy Now Price (₹)</label>
          <input
            type="number"
            name="buyNowPrice"
            placeholder="Optional"
            value={formData.buyNowPrice}
            onChange={handleChange}
            className="form-field"
            min={formData.startingPrice ? Math.floor(parseFloat(formData.startingPrice) / 0.7) + 1 : 1}
          />
          <span className="form-hint" style={{ fontSize: '0.75rem' }}>
            Leave blank for no instant purchase · Starting price must be strictly below 70% of Buy Now price (Buy Now closes once bidding reaches 70%)
          </span>
        </div>

        {/* Start date */}
        <div className="form-group">
          <label className="form-label">
            Start Date &amp; Time
            <span className="form-hint"> — Leave blank to go live immediately</span>
          </label>
          <input
            type="datetime-local"
            name="startDate"
            value={formData.startDate}
            onChange={handleChange}
            className="form-field"
            min={defaultStart}
          />
        </div>

        {/* End Date */}
        <div className="form-group">
          <label className="form-label">End Date &amp; Time</label>
          <input
            type="datetime-local"
            name="endDate"
            value={formData.endDate || defaultEnd}
            onChange={handleChange}
            required
            className="form-field"
            min={formData.startDate || defaultStart}
          />
          <span className="form-hint" style={{ fontSize: '0.75rem' }}>
            Auctions run until this scheduled end time (with anti-sniping extensions) or Buy Now
          </span>
        </div>

        {/* Tier Room Capacity */}
        <div className="form-group">
          <label className="form-label">Max Room Capacity</label>
          <div className="form-field" style={{ opacity: 0.9, cursor: 'default' }}>
            {maxRoomCapacity} participants ({formData.listingType === 'PREMIUM' ? 'Premium Tier' : 'Standard Tier'})
          </div>
          <span className="form-hint" style={{ fontSize: '0.75rem' }}>
            Caps how many buyers can join this room; filling the room does not close the auction early
          </span>
        </div>

        <button type="submit" disabled={loading} className="primary-button">
          {loading ? 'Creating...' : formData.listingType === 'PREMIUM' ? 'Pay ₹500 & Launch Premium Auction' : 'Launch Auction'}
        </button>
      </form>
    </div>
  );
};

export default memo(AuctionForm);
