import React, { useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Mail, Lock, User, Eye, EyeOff, ArrowRight, CheckCircle2 } from 'lucide-react';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { animateSuccess, animateError } from '../utils/authAnimations';

const AuthPage = () => {
  const navigate = useNavigate();
  const { login } = useAuth();

  const [isRegister, setIsRegister] = useState(false);
  const [rememberDevice, setRememberDevice] = useState(true);
  const [formData, setFormData] = useState({ name: '', email: '', password: '' });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const cardRef = useRef(null);

  const handleChange = (e) => setFormData({ ...formData, [e.target.name]: e.target.value });

  const switchMode = (registerMode) => {
    setIsRegister(registerMode);
    setError('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const endpoint = isRegister ? '/auth/register' : '/auth/login';
      const payload = { name: formData.name, email: formData.email, password: formData.password };
      const response = await api.post(endpoint, payload);

      if (!response.data?.token) throw new Error('Invalid response from server');

      login(response.data.token, response.data);
      import('./HomePage');
      animateSuccess(cardRef.current);
      setTimeout(() => {
        navigate('/');
      }, 350);
    } catch (err) {
      const msg = err.response?.data?.message || err.message || 'An error occurred';
      setError(msg);
      animateError(cardRef.current);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page-wrapper">
      <div className="auth-shell-column" ref={cardRef}>
        <div className="auth-session-pill">
          <Lock size={12} strokeWidth={2} />
          <span>SECURE SESSION ENCRYPTED</span>
        </div>

        <div className="auth-header-block">
          <h1 className="auth-title">{isRegister ? 'Create your BIDX account' : 'Sign in to BIDX'}</h1>
          <p className="auth-subtitle">
            {isRegister
              ? 'Register to bid, list auctions, and manage your escrow wallet.'
              : 'Access live auctions, active bids, and your escrow wallet.'}
          </p>
        </div>

        <div className="auth-segmented-tabs" role="tablist" aria-label="Authentication mode">
          <button
            type="button"
            role="tab"
            aria-selected={!isRegister}
            className={`auth-tab-btn ${!isRegister ? 'active' : ''}`}
            onClick={() => switchMode(false)}
          >
            Sign In
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={isRegister}
            className={`auth-tab-btn ${isRegister ? 'active' : ''}`}
            onClick={() => switchMode(true)}
          >
            Register
          </button>
        </div>

        {error && <div className="auth-error-banner">{error}</div>}

        <form onSubmit={handleSubmit} className="auth-form-clean">
          {isRegister && (
            <div className="auth-field-group">
              <label htmlFor="name" className="auth-field-label">Full Name</label>
              <div className="auth-input-box">
                <User size={16} className="auth-input-icon" />
                <input
                  id="name"
                  type="text"
                  name="name"
                  value={formData.name}
                  onChange={handleChange}
                  required
                  className="auth-input-control"
                  placeholder="John Doe"
                />
              </div>
            </div>
          )}

          <div className="auth-field-group">
            <label htmlFor="email" className="auth-field-label">Email Address</label>
            <div className="auth-input-box">
              <Mail size={16} className="auth-input-icon" />
              <input
                id="email"
                type="email"
                name="email"
                value={formData.email}
                onChange={handleChange}
                required
                className="auth-input-control"
                placeholder="you@company.com"
              />
            </div>
          </div>

          <div className="auth-field-group">
            <label htmlFor="password" className="auth-field-label">Password</label>
            <div className="auth-input-box">
              <Lock size={16} className="auth-input-icon" />
              <input
                id="password"
                type={showPassword ? 'text' : 'password'}
                name="password"
                value={formData.password}
                onChange={handleChange}
                required
                className="auth-input-control has-right-btn"
                placeholder="••••••••••••"
              />
              <button
                type="button"
                className="auth-eye-btn"
                onClick={() => setShowPassword(!showPassword)}
                aria-label="Toggle password visibility"
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          <label className="auth-remember-row">
            <input
              type="checkbox"
              checked={rememberDevice}
              onChange={(e) => setRememberDevice(e.target.checked)}
            />
            <div>
              <div className="auth-remember-title">Remember this device</div>
              <div className="auth-remember-sub">Trusted device for 30 days</div>
            </div>
          </label>

          <button type="submit" disabled={loading} className="primary-button auth-submit-btn">
            <span>{loading ? 'Processing...' : isRegister ? 'Create Account' : 'Sign In'}</span>
            {!loading && <ArrowRight size={16} />}
          </button>
        </form>

        <div className="auth-switch-footer">
          {isRegister ? 'Already have an account?' : "Don't have an account?"}{' '}
          <button type="button" onClick={() => switchMode(!isRegister)} className="auth-switch-link">
            {isRegister ? 'Sign In' : 'Register'}
          </button>
        </div>

        <div className="auth-trust-card">
          <div className="auth-trust-title">
            <Lock size={14} />
            <span>Secure &amp; Trusted Authentication</span>
          </div>
          <p className="auth-trust-desc">
            Protected with salted bcrypt password hashing and signed 30-day JWT sessions.
          </p>
          <div className="auth-trust-pills">
            <span className="auth-trust-pill">
              <CheckCircle2 size={12} /> Salted bcrypt
            </span>
            <span className="auth-trust-pill">
              <CheckCircle2 size={12} /> JWT Verified
            </span>
            <span className="auth-trust-pill">
              <CheckCircle2 size={12} /> Escrow Ledger
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AuthPage;
