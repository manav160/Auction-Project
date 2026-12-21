import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Camera, Wallet, PlusCircle, ArrowDownToLine, X, AlertTriangle } from 'lucide-react';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { formatCurrency, formatDateTime } from '../utils/formatters';
import { getImageUrl } from '../utils/config';
import LoadingSpinner from '../components/LoadingSpinner';

const DEPOSIT_PRESETS = [1000, 5000, 25000];

const ProfilePage = () => {
  const { userName, userRole, updateUser, setAvatar, setWalletBalances } = useAuth();

  const [profile, setProfile] = useState(null);
  const [wallet, setWallet] = useState({
    availableBalance: 0,
    lockedBalance: 0,
    pendingEscrowBalance: 0,
    unpaidPenalty: 0,
    nonShipmentStrikes: 0,
    sellingSuspendedUntil: null,
    transactions: []
  });
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState({ name: '', email: '' });
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState({ text: '', type: '' });
  const [showDepositModal, setShowDepositModal] = useState(false);
  const [showWithdrawModal, setShowWithdrawModal] = useState(false);
  const [depositAmount, setDepositAmount] = useState('');
  const [depositMethod, setDepositMethod] = useState('UPI');
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [payoutDetails, setPayoutDetails] = useState('');
  const [walletBusy, setWalletBusy] = useState(false);
  const fileInputRef = useRef(null);

  const fetchProfileAndWallet = useCallback(async () => {
    try {
      const [meRes, walletRes] = await Promise.all([
        api.get('/auth/me'),
        api.get('/wallet')
      ]);
      setProfile(meRes.data);
      setEditForm({ name: meRes.data.name || '', email: meRes.data.email || '' });
      const wData = {
        availableBalance: Number(walletRes.data?.availableBalance) || 0,
        lockedBalance: Number(walletRes.data?.lockedBalance) || 0,
        pendingEscrowBalance: Number(walletRes.data?.pendingEscrowBalance) || 0,
        unpaidPenalty: Number(walletRes.data?.unpaidPenalty) || 0,
        nonShipmentStrikes: Number(walletRes.data?.nonShipmentStrikes) || 0,
        sellingSuspendedUntil: walletRes.data?.sellingSuspendedUntil || null,
        transactions: walletRes.data?.transactions || []
      };
      setWallet(wData);
      setWalletBalances(wData);
    } catch (err) {
      console.error('Failed to load profile or wallet');
    } finally {
      setLoading(false);
    }
  }, [setWalletBalances]);

  useEffect(() => {
    fetchProfileAndWallet();
  }, [fetchProfileAndWallet]);

  const showMessage = (text, type = 'success') => {
    setMessage({ text, type });
    setTimeout(() => setMessage({ text: '', type: '' }), 4000);
  };

  // Avatar upload handler
  const handleAvatarUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    // Validate file type
    const allowed = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    if (!allowed.includes(file.type)) {
      showMessage('Only JPG, PNG, and WEBP images are allowed.', 'error');
      return;
    }

    // Validate size (5MB)
    if (file.size > 5 * 1024 * 1024) {
      showMessage('Image must be under 5MB.', 'error');
      return;
    }

    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('avatar', file);

      const res = await api.post('/auth/avatar', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      // Update local state and AuthContext
      setProfile((prev) => ({ ...prev, avatar: res.data.avatar }));
      setAvatar(res.data.avatar);
      showMessage('Profile photo updated!');
    } catch (err) {
      showMessage(err.response?.data?.message || 'Failed to upload photo.', 'error');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // Avatar remove handler
  const handleAvatarRemove = async () => {
    if (!window.confirm('Remove your profile photo?')) return;
    setUploading(true);
    try {
      await api.delete('/auth/avatar');
      setProfile((prev) => ({ ...prev, avatar: null }));
      setAvatar(null);
      showMessage('Profile photo removed.');
    } catch (err) {
      showMessage(err.response?.data?.message || 'Failed to remove photo.', 'error');
    } finally {
      setUploading(false);
    }
  };

  // Profile update handler
  const handleProfileSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.put('/auth/profile', editForm);
      setProfile((prev) => ({ ...prev, ...res.data }));
      updateUser(res.data);
      setEditing(false);
      showMessage('Profile updated!');
    } catch (err) {
      showMessage(err.response?.data?.message || 'Failed to update profile.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDepositSubmit = async (e) => {
    e.preventDefault();
    const num = Number(depositAmount);
    if (!Number.isFinite(num) || num < 100 || num > 500000) {
      showMessage('Deposit amount must be between ₹100 and ₹5,00,000.', 'error');
      return;
    }
    setWalletBusy(true);
    try {
      const res = await api.post('/wallet/deposit', {
        amount: num,
        method: depositMethod,
        idempotencyKey: `ui-dep-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      });
      showMessage(res.data?.message || 'Funds added!');
      setShowDepositModal(false);
      setDepositAmount('');
      await fetchProfileAndWallet();
    } catch (err) {
      showMessage(err.response?.data?.message || 'Deposit failed.', 'error');
    } finally {
      setWalletBusy(false);
    }
  };

  const handleWithdrawSubmit = async (e) => {
    e.preventDefault();
    const num = Number(withdrawAmount);
    if (!Number.isFinite(num) || num < 100) {
      showMessage('Withdrawal amount must be at least ₹100.', 'error');
      return;
    }
    if (num > wallet.availableBalance) {
      showMessage(`Cannot withdraw more than Available Balance (${formatCurrency(wallet.availableBalance)}).`, 'error');
      return;
    }
    setWalletBusy(true);
    try {
      const res = await api.post('/wallet/withdraw', {
        amount: num,
        payoutDetails: payoutDetails.trim() || 'Mock UPI / Bank',
        idempotencyKey: `ui-wd-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      });
      showMessage(res.data?.message || 'Withdrawal processed!');
      setShowWithdrawModal(false);
      setWithdrawAmount('');
      setPayoutDetails('');
      await fetchProfileAndWallet();
    } catch (err) {
      showMessage(err.response?.data?.message || 'Withdrawal failed.', 'error');
    } finally {
      setWalletBusy(false);
    }
  };

  const userInitial = (profile?.name || userName || 'U').charAt(0).toUpperCase();
  const avatarSrc = getImageUrl(profile?.avatar);

  return (
    <div className="page-shell">
      <div className="page-header">
        <h1>My Profile</h1>
      </div>

      {/* Status Message */}
      {message.text && (
        <div
          style={{
            padding: '12px 20px',
            marginBottom: '20px',
            borderRadius: '10px',
            fontWeight: 600,
            fontSize: '0.9rem',
            maxWidth: '500px',
            background: message.type === 'error'
              ? 'rgba(239, 68, 68, 0.15)'
              : 'rgba(16, 185, 129, 0.15)',
            color: message.type === 'error' ? '#ef4444' : '#10b981',
            border: `1px solid ${message.type === 'error' ? 'rgba(239,68,68,0.3)' : 'rgba(16,185,129,0.3)'}`,
          }}
        >
          {message.text}
        </div>
      )}

      <div className="detail-card" style={{ maxWidth: '500px' }}>
        {/* Avatar Section */}
        <div style={{ textAlign: 'center', padding: '20px 0' }}>
          <div
            style={{
              position: 'relative',
              display: 'inline-block',
              marginBottom: '16px',
            }}
          >
            {/* Avatar Circle */}
            <div
              style={{
                width: '100px',
                height: '100px',
                borderRadius: '50%',
                background: avatarSrc
                  ? 'transparent'
                  : 'linear-gradient(135deg, #6366f1, #a855f7)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '2.5rem',
                fontWeight: 700,
                color: '#fff',
                overflow: 'hidden',
                border: '3px solid rgba(255,255,255,0.1)',
                boxShadow: '0 4px 20px rgba(0,0,0,0.3)',
              }}
            >
              {avatarSrc ? (
                <img
                  src={avatarSrc}
                  alt="Profile"
                  style={{
                    width: '100%',
                    height: '100%',
                    objectFit: 'cover',
                  }}
                />
              ) : (
                userInitial
              )}
            </div>

            {/* Upload overlay button */}
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              title="Upload photo"
              style={{
                position: 'absolute',
                bottom: '0',
                right: '0',
                width: '32px',
                height: '32px',
                borderRadius: '50%',
                background: '#6366f1',
                border: '2px solid var(--bg-primary, #1a1a2e)',
                color: '#fff',
                fontSize: '1rem',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: uploading ? 'not-allowed' : 'pointer',
                opacity: uploading ? 0.5 : 1,
                transition: 'all 0.2s',
              }}
            >
              {uploading ? <div className="loading-spinner" style={{ width: '14px', height: '14px', borderWidth: '2px' }} /> : <Camera size={16} />}
            </button>

            {/* Hidden file input */}
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleAvatarUpload}
              accept="image/jpeg,image/jpg,image/png,image/webp"
              style={{ display: 'none' }}
            />
          </div>

          {/* Remove avatar button */}
          {profile?.avatar && (
            <div style={{ marginBottom: '12px' }}>
              <button
                type="button"
                onClick={handleAvatarRemove}
                disabled={uploading}
                style={{
                  background: 'transparent',
                  border: '1px solid rgba(239, 68, 68, 0.4)',
                  color: '#ef4444',
                  padding: '6px 16px',
                  borderRadius: '8px',
                  fontSize: '0.8rem',
                  cursor: uploading ? 'not-allowed' : 'pointer',
                  transition: 'all 0.2s',
                }}
              >
                Remove Photo
              </button>
            </div>
          )}

          <h2 style={{ margin: '0 0 4px' }}>{profile?.name || userName}</h2>
          <span
            className="status-pill status-active"
            style={{ textTransform: 'capitalize' }}
          >
            {userRole}
          </span>
        </div>

        {/* Profile Edit Section */}
        {editing ? (
          <form onSubmit={handleProfileSave} style={{ padding: '0 16px 16px' }}>
            <div style={{ marginBottom: '12px' }}>
              <label style={{ display: 'block', marginBottom: '4px', fontWeight: 600, fontSize: '0.85rem' }}>
                Name
              </label>
              <input
                type="text"
                value={editForm.name}
                onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                required
                style={{
                  width: '100%',
                  padding: '10px 14px',
                  borderRadius: '8px',
                  border: '1px solid rgba(255,255,255,0.1)',
                  background: 'var(--bg-secondary, #16213e)',
                  color: 'var(--text-primary, #fff)',
                  fontSize: '0.95rem',
                  outline: 'none',
                  boxSizing: 'border-box',
                }}
              />
            </div>
            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', marginBottom: '4px', fontWeight: 600, fontSize: '0.85rem' }}>
                Email
              </label>
              <input
                type="email"
                value={editForm.email}
                onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                required
                style={{
                  width: '100%',
                  padding: '10px 14px',
                  borderRadius: '8px',
                  border: '1px solid rgba(255,255,255,0.1)',
                  background: 'var(--bg-secondary, #16213e)',
                  color: 'var(--text-primary, #fff)',
                  fontSize: '0.95rem',
                  outline: 'none',
                  boxSizing: 'border-box',
                }}
              />
            </div>
            <div style={{ display: 'flex', gap: '10px' }}>
              <button
                type="submit"
                disabled={saving}
                className="btn btn-primary"
                style={{ flex: 1 }}
              >
                {saving ? 'Saving…' : 'Save Changes'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditing(false);
                  setEditForm({ name: profile?.name || '', email: profile?.email || '' });
                }}
                className="btn"
                style={{
                  flex: 1,
                  background: 'transparent',
                  border: '1px solid rgba(255,255,255,0.15)',
                  color: 'var(--text-primary, #fff)',
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <>
            {loading ? (
              <LoadingSpinner message="Loading profile..." />
            ) : profile ? (
              <div className="detail-metrics">
                <div style={{ gridColumn: '1 / -1', minWidth: 0 }}>
                  <strong>Email</strong>
                  <p style={{ overflowWrap: 'anywhere', wordBreak: 'break-word', margin: '4px 0 0' }}>
                    {profile.email}
                  </p>
                </div>
                <div>
                  <strong>Available Balance</strong>
                  <p style={{ color: '#10b981', fontWeight: 700, fontSize: '1.2rem' }}>
                    {formatCurrency(wallet.availableBalance)}
                  </p>
                </div>
                <div>
                  <strong>Locked in Active Bids</strong>
                  <p style={{ color: '#f59e0b', fontWeight: 700 }}>
                    {formatCurrency(wallet.lockedBalance)}
                  </p>
                </div>
                <div>
                  <strong>Pending in Escrow</strong>
                  <p style={{ color: '#6366f1', fontWeight: 700 }}>
                    {formatCurrency(wallet.pendingEscrowBalance)}
                  </p>
                </div>
                <div>
                  <strong>Total Wallet Value</strong>
                  <p style={{ color: '#3b82f6', fontWeight: 700 }}>
                    {formatCurrency(wallet.availableBalance + wallet.lockedBalance)}
                  </p>
                </div>
              </div>
            ) : null}
            {(wallet.unpaidPenalty > 0 || wallet.nonShipmentStrikes > 0 || (wallet.sellingSuspendedUntil && new Date(wallet.sellingSuspendedUntil).getTime() > Date.now())) && (
              <div
                style={{
                  margin: '0 16px 8px',
                  padding: '10px 14px',
                  borderRadius: '8px',
                  background: 'rgba(239, 68, 68, 0.12)',
                  border: '1px solid rgba(239, 68, 68, 0.35)',
                  color: '#fca5a5',
                  fontSize: '0.84rem',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px'
                }}
              >
                <AlertTriangle size={16} style={{ color: '#ef4444', flexShrink: 0 }} />
                <span>
                  Strikes: <strong>{wallet.nonShipmentStrikes} / 3</strong>
                  {wallet.unpaidPenalty > 0 && ` · Unpaid Penalty: ${formatCurrency(wallet.unpaidPenalty)}`}
                  {wallet.sellingSuspendedUntil && new Date(wallet.sellingSuspendedUntil).getTime() > Date.now() &&
                    ` · Suspended until ${formatDateTime(wallet.sellingSuspendedUntil)}`}
                </span>
              </div>
            )}
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', flexWrap: 'wrap', padding: '16px' }}>
              <button
                type="button"
                onClick={() => setShowDepositModal(true)}
                className="btn btn-primary"
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
              >
                <PlusCircle size={16} /> Add Funds
              </button>
              <button
                type="button"
                onClick={() => setShowWithdrawModal(true)}
                className="btn"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  background: 'transparent',
                  border: '1px solid rgba(255,255,255,0.2)',
                  color: 'var(--text-primary, #fff)'
                }}
              >
                <ArrowDownToLine size={16} /> Withdraw
              </button>
              <button
                type="button"
                onClick={() => setEditing(true)}
                className="btn"
                style={{
                  background: 'transparent',
                  border: '1px solid rgba(255,255,255,0.15)',
                  color: 'var(--text-primary, #fff)'
                }}
              >
                Edit Profile
              </button>
            </div>
          </>
        )}
      </div>

      {/* Recent Wallet Transactions */}
      <div className="detail-card" style={{ maxWidth: '820px', marginTop: '24px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '14px' }}>
          <Wallet size={18} style={{ color: '#6366f1' }} />
          <h3 style={{ margin: 0 }}>Recent Wallet Transactions</h3>
        </div>
        {wallet.transactions.length === 0 ? (
          <p style={{ color: 'var(--text-muted)', margin: 0 }}>No wallet transactions yet. Add funds to start bidding.</p>
        ) : (
          <div className="admin-table-wrapper">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Type</th>
                  <th>Description</th>
                  <th>Ledger</th>
                  <th>Amount</th>
                </tr>
              </thead>
              <tbody>
                {wallet.transactions.map((tx) => (
                  <tr key={tx._id}>
                    <td>{formatDateTime(tx.createdAt)}</td>
                    <td><span className="status-pill status-active">{tx.referenceType}</span></td>
                    <td>{tx.description || '-'}</td>
                    <td>{tx.balanceType}</td>
                    <td style={{ fontWeight: 700, color: tx.type === 'CREDIT' ? '#10b981' : '#f59e0b' }}>
                      {tx.type === 'CREDIT' ? '+' : '-'}{formatCurrency(tx.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add Funds Modal */}
      {showDepositModal && (
        <div className="confirm-modal-backdrop" onClick={() => setShowDepositModal(false)}>
          <div className="confirm-modal-card" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <h3 style={{ margin: 0 }}>Add Funds (Mock Payment)</h3>
              <button type="button" onClick={() => setShowDepositModal(false)} style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer' }}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleDepositSubmit}>
              <div style={{ display: 'flex', gap: '8px', marginBottom: '12px', flexWrap: 'wrap' }}>
                {DEPOSIT_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    className="quick-bid-btn"
                    onClick={() => setDepositAmount(String((Number(depositAmount) || 0) + preset))}
                  >
                    +{formatCurrency(preset)}
                  </button>
                ))}
              </div>
              <div className="form-group" style={{ marginBottom: '12px' }}>
                <label className="form-label">Amount (₹100 – ₹5,00,000)</label>
                <input
                  type="number"
                  min="100"
                  max="500000"
                  required
                  value={depositAmount}
                  onChange={(e) => setDepositAmount(e.target.value)}
                  placeholder="Enter amount"
                  className="form-field"
                />
              </div>
              <div className="form-group" style={{ marginBottom: '16px' }}>
                <label className="form-label">Payment Method</label>
                <select value={depositMethod} onChange={(e) => setDepositMethod(e.target.value)} className="form-field">
                  <option value="UPI">UPI (Instant Mock)</option>
                  <option value="CARD">Debit / Credit Card (Mock)</option>
                </select>
              </div>
              <div className="confirm-modal-actions">
                <button type="button" className="btn-secondary-action" onClick={() => setShowDepositModal(false)}>Cancel</button>
                <button type="submit" disabled={walletBusy} className="btn-primary-action">
                  {walletBusy ? 'Processing…' : 'Deposit Funds'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Withdraw Modal */}
      {showWithdrawModal && (
        <div className="confirm-modal-backdrop" onClick={() => setShowWithdrawModal(false)}>
          <div className="confirm-modal-card" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <h3 style={{ margin: 0 }}>Withdraw Funds</h3>
              <button type="button" onClick={() => setShowWithdrawModal(false)} style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer' }}>
                <X size={18} />
              </button>
            </div>
            <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginTop: 0 }}>
              Available to withdraw: <strong>{formatCurrency(wallet.availableBalance)}</strong> (funds locked in active bids cannot be withdrawn)
            </p>
            <form onSubmit={handleWithdrawSubmit}>
              <div className="form-group" style={{ marginBottom: '12px' }}>
                <label className="form-label">Amount (Min ₹100)</label>
                <input
                  type="number"
                  min="100"
                  max={wallet.availableBalance}
                  required
                  value={withdrawAmount}
                  onChange={(e) => setWithdrawAmount(e.target.value)}
                  placeholder="Enter withdrawal amount"
                  className="form-field"
                />
              </div>
              <div className="form-group" style={{ marginBottom: '16px' }}>
                <label className="form-label">UPI ID / Bank Account (Mock)</label>
                <input
                  type="text"
                  value={payoutDetails}
                  onChange={(e) => setPayoutDetails(e.target.value)}
                  placeholder="e.g. name@upi"
                  className="form-field"
                />
              </div>
              <div className="confirm-modal-actions">
                <button type="button" className="btn-secondary-action" onClick={() => setShowWithdrawModal(false)}>Cancel</button>
                <button type="submit" disabled={walletBusy} className="btn-primary-action">
                  {walletBusy ? 'Processing…' : 'Confirm Withdraw'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default ProfilePage;
