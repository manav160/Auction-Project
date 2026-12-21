import React, { useState, useEffect, lazy, Suspense } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, NavLink, Link, useNavigate, useLocation } from 'react-router-dom';
import {
  Sun, Moon, LogOut, Menu, X, Gavel, Heart, Grid, ShieldCheck,
  User, Wallet, Search, Trophy, ArrowRight
} from 'lucide-react';
import './App.css';
import { AuthProvider, useAuth } from './context/AuthContext';
import { getImageUrl } from './utils/config';
import { formatCurrency } from './utils/formatters';
import LoadingSpinner from './components/LoadingSpinner';

const HomePage = lazy(() => import('./pages/HomePage'));
const AuctionDetailPage = lazy(() => import('./pages/AuctionDetailPage'));
const SellerDashboard = lazy(() => import('./pages/SellerDashboard'));
const MyParticipationsPage = lazy(() => import('./pages/MyParticipationsPage'));
const WatchlistPage = lazy(() => import('./pages/WatchlistPage'));
const ProfilePage = lazy(() => import('./pages/ProfilePage'));
const AuthPage = lazy(() => import('./pages/AuthPage'));

const AppShell = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { authenticated, userName, userAvatar, availableBalance, logout } = useAuth();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [topSearch, setTopSearch] = useState('');
  const [theme, setTheme] = useState(() => localStorage.getItem('theme') || 'light');

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('theme', theme);
  }, [theme]);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname]);

  const toggleTheme = () => {
    setTheme((prevTheme) => (prevTheme === 'dark' ? 'light' : 'dark'));
  };

  const handleLogout = () => {
    logout();
    navigate('/auth');
  };

  const handleTopSearchSubmit = (e) => {
    e.preventDefault();
    const q = topSearch.trim();
    navigate(q ? `/?q=${encodeURIComponent(q)}` : '/');
  };

  const userInitial = userName ? userName.charAt(0).toUpperCase() : 'U';
  const avatarSrc = getImageUrl(userAvatar);
  const isAuthPage = location.pathname === '/auth';
  const showSidebarLayout = authenticated && !isAuthPage;

  const BrandLogo = () => (
    <Link to="/" className="brand" title="BIDX Marketplace">
      <div className="bidx-brand-square">
        <Gavel size={16} strokeWidth={2.2} />
      </div>
      <span className="brand-wordmark">
        <span className="brand-bid">BID</span><span className="brand-x">X</span>
      </span>
    </Link>
  );

  return (
    <div className={`App ${showSidebarLayout ? 'app-with-sidebar' : ''}`}>
      {/* Desktop Left Sidebar (Authenticated App Shell) */}
      {showSidebarLayout && (
        <aside className="app-sidebar">
          <div className="sidebar-brand-row">
            <BrandLogo />
          </div>

          <nav className="sidebar-nav-group">
            <NavLink to="/" end className={({ isActive }) => `sidebar-nav-item ${isActive ? 'active' : ''}`}>
              <Gavel size={17} strokeWidth={1.8} />
              <span>Auctions</span>
            </NavLink>
            <NavLink to="/seller" className={({ isActive }) => `sidebar-nav-item ${isActive ? 'active' : ''}`}>
              <Grid size={17} strokeWidth={1.8} />
              <span>My Auctions</span>
            </NavLink>
            <NavLink to="/my-participations" className={({ isActive }) => `sidebar-nav-item ${isActive ? 'active' : ''}`}>
              <ShieldCheck size={17} strokeWidth={1.8} />
              <span>My Bids</span>
            </NavLink>
            <NavLink to="/watchlist" className={({ isActive }) => `sidebar-nav-item ${isActive ? 'active' : ''}`}>
              <Heart size={17} strokeWidth={1.8} />
              <span>Watchlist</span>
            </NavLink>
          </nav>

          <div className="sidebar-divider" />

          <nav className="sidebar-nav-group">
            <NavLink to="/profile" className={({ isActive }) => `sidebar-nav-item ${isActive ? 'active' : ''}`}>
              <Wallet size={17} strokeWidth={1.8} />
              <span>Wallet</span>
            </NavLink>
            <NavLink to="/profile" className={({ isActive }) => `sidebar-nav-item ${isActive ? 'active' : ''}`}>
              <User size={17} strokeWidth={1.8} />
              <span>Profile</span>
            </NavLink>
          </nav>

          <div className="sidebar-spacer" />

          <div className="sidebar-promo-card">
            <div className="sidebar-promo-icon">
              <Trophy size={22} strokeWidth={1.8} />
            </div>
            <div className="sidebar-promo-title">Start Bidding, Win Big</div>
            <p className="sidebar-promo-desc">Discover escrow-protected auctions and live deals.</p>
            <Link to="/seller" className="sidebar-promo-btn">
              <span>Create Auction</span>
              <ArrowRight size={14} />
            </Link>
          </div>

          <div className="sidebar-footer-copy">
            © 2026 BIDX · All rights reserved.
          </div>
        </aside>
      )}

      {/* Main Content Area */}
      <div className="app-workspace">
        <header className={`app-header ${showSidebarLayout ? 'app-topbar' : ''}`}>
          <div className="header-left">
            {showSidebarLayout ? (
              <>
                <button
                  type="button"
                  className="mobile-menu-toggle"
                  onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
                  aria-label="Toggle navigation menu"
                >
                  {mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
                </button>
                <form onSubmit={handleTopSearchSubmit} className="topbar-search-form">
                  <Search size={15} className="topbar-search-icon" />
                  <input
                    type="text"
                    value={topSearch}
                    onChange={(e) => setTopSearch(e.target.value)}
                    placeholder="Search auctions, categories..."
                    className="topbar-search-input"
                  />
                </form>
              </>
            ) : (
              <>
                <BrandLogo />
                {isAuthPage && (
                  <span className="auth-gateway-tag">• IDENTITY &amp; ACCESS GATEWAY</span>
                )}
              </>
            )}
          </div>

          <div className="nav-user-actions">
            {!isAuthPage && (authenticated ? (
              <>
                <Link
                  to="/profile"
                  className="wallet-pill-badge"
                  title="Manage Wallet & Profile"
                >
                  <Wallet size={15} strokeWidth={1.9} />
                  <span className="wallet-balance-text">
                    {formatCurrency(availableBalance)}
                  </span>
                </Link>

                <Link to="/profile" className="user-profile-badge" title="View Profile">
                  <div className="user-avatar">
                    {avatarSrc ? (
                      <img
                        src={avatarSrc}
                        alt={userName}
                        style={{ width: '100%', height: '100%', borderRadius: '999px', objectFit: 'cover' }}
                      />
                    ) : (
                      userInitial
                    )}
                  </div>
                  <span className="user-name">{userName}</span>
                </Link>

                <button type="button" className="logout-btn" onClick={handleLogout} title="Sign Out">
                  <LogOut size={15} />
                  <span className="logout-text">Logout</span>
                </button>
              </>
            ) : (
              <Link to="/auth" className="nav-link active">Sign In</Link>
            ))}

            <button
              type="button"
              className="theme-segmented-toggle"
              onClick={toggleTheme}
              title={`Switch to ${theme === 'dark' ? 'Light' : 'Dark'} Mode`}
              aria-label="Toggle theme"
            >
              <span className={`theme-seg-option ${theme === 'light' ? 'active' : ''}`}>
                <Sun size={14} strokeWidth={2} />
              </span>
              <span className={`theme-seg-option ${theme === 'dark' ? 'active' : ''}`}>
                <Moon size={14} strokeWidth={2} />
              </span>
            </button>
          </div>
        </header>

        {/* Mobile Drawer Overlay */}
        {showSidebarLayout && mobileMenuOpen && (
          <div className="mobile-drawer-overlay" onClick={() => setMobileMenuOpen(false)}>
            <div className="mobile-drawer-content" onClick={(e) => e.stopPropagation()}>
              <div className="mobile-drawer-header">
                <BrandLogo />
                <button
                  type="button"
                  className="mobile-drawer-close"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close mobile navigation"
                >
                  <X size={18} />
                </button>
              </div>
              <nav className="mobile-nav-links">
                <NavLink to="/" end className={({ isActive }) => `mobile-nav-item ${isActive ? 'active' : ''}`}>
                  <Gavel size={18} />
                  <span>Auctions</span>
                </NavLink>
                <NavLink to="/seller" className={({ isActive }) => `mobile-nav-item ${isActive ? 'active' : ''}`}>
                  <Grid size={18} />
                  <span>My Auctions</span>
                </NavLink>
                <NavLink to="/my-participations" className={({ isActive }) => `mobile-nav-item ${isActive ? 'active' : ''}`}>
                  <ShieldCheck size={18} />
                  <span>My Bids</span>
                </NavLink>
                <NavLink to="/watchlist" className={({ isActive }) => `mobile-nav-item ${isActive ? 'active' : ''}`}>
                  <Heart size={18} />
                  <span>Watchlist</span>
                </NavLink>
                <NavLink to="/profile" className={({ isActive }) => `mobile-nav-item ${isActive ? 'active' : ''}`}>
                  <User size={18} />
                  <span>Profile &amp; Wallet</span>
                </NavLink>
              </nav>
            </div>
          </div>
        )}

        <main className="app-main-content">
          <Suspense fallback={<LoadingSpinner message="Loading page..." />}>
            <Routes>
              <Route path="/auth" element={<AuthPage />} />
              <Route path="/" element={authenticated ? <HomePage /> : <Navigate to="/auth" replace />} />
              <Route path="/auction/:id" element={authenticated ? <AuctionDetailPage /> : <Navigate to="/auth" replace />} />
              <Route path="/seller" element={authenticated ? <SellerDashboard /> : <Navigate to="/auth" replace />} />
              <Route path="/my-participations" element={authenticated ? <MyParticipationsPage /> : <Navigate to="/auth" replace />} />
              <Route path="/watchlist" element={authenticated ? <WatchlistPage /> : <Navigate to="/auth" replace />} />
              <Route path="/profile" element={authenticated ? <ProfilePage /> : <Navigate to="/auth" replace />} />
            </Routes>
          </Suspense>
        </main>
      </div>
    </div>
  );
};

const App = () => (
  <Router>
    <AuthProvider>
      <AppShell />
    </AuthProvider>
  </Router>
);

export default App;
