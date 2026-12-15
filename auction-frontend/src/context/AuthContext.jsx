import React, { createContext, useContext, useState, useCallback, useMemo, useEffect } from 'react';
import api from '../services/api';
import {
  getToken,
  setToken,
  removeToken,
  getUserName,
  getUserRole,
  getUserType,
  getUserAvatar,
  getUserEmail,
  setUserInfo,
  setUserAvatar as storeUserAvatar
} from '../services/auth';

const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
  const [authToken, setAuthTokenState] = useState(() => getToken());
  const [userName, setUserName] = useState(() => getUserName());
  const [userRole, setUserRole] = useState(() => getUserRole());
  const [userType, setUserType] = useState(() => getUserType());
  const [userAvatar, setUserAvatarState] = useState(() => getUserAvatar());
  const [userEmail, setUserEmailState] = useState(() => getUserEmail());
  const [availableBalance, setAvailableBalance] = useState(0);
  const [lockedBalance, setLockedBalance] = useState(0);

  const authenticated = !!authToken;
  const admin = userType === 'admin';
  const seller = userRole === 'user' || userRole === 'seller';
  const buyer = userRole === 'user' || userRole === 'buyer';

  const setWalletBalances = useCallback(({ availableBalance: avail, lockedBalance: locked }) => {
    if (avail !== undefined) setAvailableBalance(Number(avail) || 0);
    if (locked !== undefined) setLockedBalance(Number(locked) || 0);
  }, []);

  const refreshWallet = useCallback(async () => {
    if (!getToken()) return;
    try {
      const res = await api.get('/wallet');
      setAvailableBalance(Number(res.data?.availableBalance) || 0);
      setLockedBalance(Number(res.data?.lockedBalance) || 0);
    } catch (err) {
      // Ignore silent background wallet refresh failure
    }
  }, []);

  useEffect(() => {
    if (authenticated) {
      refreshWallet();
    } else {
      setAvailableBalance(0);
      setLockedBalance(0);
    }
  }, [authenticated, refreshWallet]);

  const login = useCallback((token, user) => {
    setToken(token);
    setAuthTokenState(token);
    if (user) {
      setUserInfo(user);
      setUserName(user.name || '');
      setUserRole(user.role || 'user');
      setUserType(user.userType || 'user');
      setUserEmailState(user.email || '');
      setUserAvatarState(user.avatar || null);
      if (user.availableBalance !== undefined) setAvailableBalance(Number(user.availableBalance) || 0);
      if (user.lockedBalance !== undefined) setLockedBalance(Number(user.lockedBalance) || 0);
    }
  }, []);

  const logout = useCallback(() => {
    removeToken();
    setAuthTokenState(null);
    setUserName('');
    setUserRole('user');
    setUserType('user');
    setUserAvatarState(null);
    setUserEmailState('');
    setAvailableBalance(0);
    setLockedBalance(0);
  }, []);

  const updateUser = useCallback((userData) => {
    setUserInfo(userData);
    if (userData.name !== undefined) setUserName(userData.name);
    if (userData.role !== undefined) setUserRole(userData.role);
    if (userData.userType !== undefined) setUserType(userData.userType);
    if (userData.email !== undefined) setUserEmailState(userData.email);
    if (userData.avatar !== undefined) setUserAvatarState(userData.avatar);
  }, []);

  const setAvatar = useCallback((avatarUrl) => {
    storeUserAvatar(avatarUrl);
    setUserAvatarState(avatarUrl);
  }, []);

  const value = useMemo(() => ({
    authenticated,
    token: authToken,
    userName,
    userRole,
    userType,
    userAvatar,
    userEmail,
    availableBalance,
    lockedBalance,
    isAdmin: admin,
    isSeller: seller,
    isBuyer: buyer,
    login,
    logout,
    updateUser,
    setAvatar,
    refreshWallet,
    setWalletBalances
  }), [authenticated, authToken, userName, userRole, userType, userAvatar, userEmail, availableBalance, lockedBalance, admin, seller, buyer, login, logout, updateUser, setAvatar, refreshWallet, setWalletBalances]);

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
