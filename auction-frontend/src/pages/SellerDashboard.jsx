import React, { useState, useEffect, useCallback } from 'react';
import { Plus, X, AlertTriangle } from 'lucide-react';
import api from '../services/api';
import AuctionForm from '../components/AuctionForm';
import AuctionCard from '../components/AuctionCard';
import LoadingSpinner from '../components/LoadingSpinner';
import { useConfirm } from '../utils/useConfirm';
import { STATUS_GROUPS, normalizeAuctionStatus } from '../utils/constants';
import { formatCurrency, formatDateTime } from '../utils/formatters';

const SellerDashboard = () => {
  const { showConfirm, ConfirmDialog } = useConfirm();
  const [auctions, setAuctions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [sellerStatus, setSellerStatus] = useState({
    pendingEscrowBalance: 0,
    unpaidPenalty: 0,
    nonShipmentStrikes: 0,
    sellingSuspendedUntil: null
  });

  const fetchMyAuctions = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      const [auctionsRes, walletRes] = await Promise.all([
        api.get('/auctions/seller'),
        api.get('/wallet')
      ]);
      setAuctions(auctionsRes.data || []);
      setSellerStatus({
        pendingEscrowBalance: Number(walletRes.data?.pendingEscrowBalance) || 0,
        unpaidPenalty: Number(walletRes.data?.unpaidPenalty) || 0,
        nonShipmentStrikes: Number(walletRes.data?.nonShipmentStrikes) || 0,
        sellingSuspendedUntil: walletRes.data?.sellingSuspendedUntil || null
      });
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Failed to load your auctions');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchMyAuctions();
  }, [fetchMyAuctions]);

  const handleExtend = async (auctionId) => {
    const confirmed = await showConfirm({
      title: 'Extend Auction',
      message: 'Extend this auction by 1 day? An extension fee of ₹100 will apply.',
      confirmText: 'Extend 1 Day',
      confirmVariant: 'warning'
    });
    if (!confirmed) return;
    try {
      await api.post(`/extend/${auctionId}`);
      fetchMyAuctions();
    } catch (err) {
      setError(err.response?.data?.message || 'Extension failed');
    }
  };

  const handleClose = async (auctionId) => {
    const confirmed = await showConfirm({
      title: 'Cancel Auction',
      message: 'Are you sure you want to cancel this auction? This action cannot be undone.',
      confirmText: 'Cancel Auction',
      confirmVariant: 'danger'
    });
    if (!confirmed) return;
    try {
      await api.post(`/auctions/${auctionId}/close`);
      fetchMyAuctions();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to cancel auction');
    }
  };

  const handlePublish = async (auctionId) => {
    const confirmed = await showConfirm({
      title: 'Publish Draft Auction',
      message: 'Publish this draft auction? It will go LIVE immediately or become SCHEDULED if its start date is in the future.',
      confirmText: 'Publish',
      confirmVariant: 'primary'
    });
    if (!confirmed) return;
    try {
      await api.post(`/auctions/${auctionId}/publish`);
      fetchMyAuctions();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to publish auction');
    }
  };

  // Stats
  const liveCount = auctions.filter(a => normalizeAuctionStatus(a.status) === 'ACTIVE').length;
  const scheduledCount = auctions.filter(a => normalizeAuctionStatus(a.status) === 'SCHEDULED').length;
  const completedCount = auctions.filter(a => normalizeAuctionStatus(a.status) === 'COMPLETED').length;

  const isSuspended = Boolean(
    sellerStatus.sellingSuspendedUntil && new Date(sellerStatus.sellingSuspendedUntil).getTime() > Date.now()
  );
  const showPenaltyBanner = isSuspended || sellerStatus.unpaidPenalty > 0 || sellerStatus.nonShipmentStrikes > 0;

  return (
    <div className="page-shell">
      <div className="page-header">
        <h1>Seller Dashboard</h1>
        <p className="page-subtitle">Manage your auctions and listings</p>
      </div>

      {showPenaltyBanner && (
        <div
          style={{
            padding: '14px 18px',
            marginBottom: '20px',
            borderRadius: '10px',
            background: 'rgba(239, 68, 68, 0.12)',
            border: '1px solid rgba(239, 68, 68, 0.35)',
            color: '#fca5a5',
            display: 'flex',
            alignItems: 'flex-start',
            gap: '10px'
          }}
        >
          <AlertTriangle size={20} style={{ color: '#ef4444', flexShrink: 0, marginTop: '2px' }} />
          <div style={{ fontSize: '0.9rem' }}>
            <strong>Seller Compliance Notice:</strong>{' '}
            Strikes: <strong>{sellerStatus.nonShipmentStrikes} / 3</strong>
            {sellerStatus.unpaidPenalty > 0 && (
              <> · Unpaid Penalty: <strong>{formatCurrency(sellerStatus.unpaidPenalty)}</strong> (deposit funds to clear before listing)</>
            )}
            {isSuspended && (
              <> · Selling suspended until <strong>{formatDateTime(sellerStatus.sellingSuspendedUntil)}</strong></>
            )}
          </div>
        </div>
      )}

      {/* Stats row */}
      <div className="seller-stats">
        <div className="stat-card">
          <strong>{auctions.length}</strong>
          <span>Total</span>
        </div>
        <div className="stat-card">
          <strong>{scheduledCount}</strong>
          <span>Scheduled</span>
        </div>
        <div className="stat-card">
          <strong>{liveCount}</strong>
          <span>Live</span>
        </div>
        <div className="stat-card">
          <strong>{completedCount}</strong>
          <span>Completed</span>
        </div>
        <div className="stat-card">
          <strong style={{ color: '#10b981' }}>{formatCurrency(sellerStatus.pendingEscrowBalance)}</strong>
          <span>Pending in Escrow</span>
        </div>
      </div>

      <button
        type="button"
        className="primary-button toggle-form-btn"
        onClick={() => setShowForm(!showForm)}
        style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}
      >
        {showForm ? <X size={16} /> : <Plus size={16} />}
        <span>{showForm ? 'Cancel Creation' : 'Create New Auction'}</span>
      </button>

      {showForm && (
        <AuctionForm onAuctionCreated={() => { fetchMyAuctions(); setShowForm(false); }} />
      )}

      {error && <div className="error-alert" style={{ marginBottom: '1rem', color: '#ef4444' }}>{error}</div>}

      {loading ? (
        <LoadingSpinner message="Loading your auctions..." />
      ) : auctions.length === 0 ? (
        <div className="empty-results-box">
          <p>You haven't created any auctions yet.</p>
        </div>
      ) : (
        <>
          {STATUS_GROUPS.map(group => {
            const groupAuctions = auctions.filter(a => normalizeAuctionStatus(a.status) === group.key);
            if (groupAuctions.length === 0) return null;
            return (
              <section key={group.key} className="auction-group">
                <h2 className="auction-group-title">
                  {group.isLive && <span className="pulse-dot" />}
                  {group.label}
                </h2>
                <div className="auction-grid">
                  {groupAuctions.map(auction => {
                    const norm = normalizeAuctionStatus(auction.status);
                    const hasBids = (auction.bids?.length || 0) > 0;
                    return (
                      <div key={auction._id} className="seller-auction-wrapper">
                        <AuctionCard auction={auction} onExtend={norm === 'ACTIVE' && !hasBids ? handleExtend : undefined} />
                        <div className="seller-action-row">
                          {norm === 'DRAFT' && (
                            <button
                              type="button"
                              className="primary-button"
                              onClick={() => handlePublish(auction._id)}
                            >
                              Publish
                            </button>
                          )}
                          {(norm === 'ACTIVE' || norm === 'SCHEDULED' || norm === 'DRAFT') && (
                            <button
                              type="button"
                              className="danger-button"
                              disabled={hasBids}
                              title={hasBids ? 'Locked: Cannot cancel once bids are placed' : 'Cancel this auction'}
                              style={hasBids ? { opacity: 0.45, cursor: 'not-allowed' } : undefined}
                              onClick={() => handleClose(auction._id)}
                            >
                              Cancel Auction
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </>
      )}
      {ConfirmDialog}
    </div>
  );
};

export default SellerDashboard;
