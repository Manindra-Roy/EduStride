import React, { createContext, useState, useEffect, useContext, useRef, useCallback, useMemo } from 'react';
import axios from 'axios';
import { clearGetDedupCache } from '../utils/requestDedup';

const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
  const [token, setToken] = useState(() => {
    const savedToken = localStorage.getItem('token');
    if (savedToken) {
      axios.defaults.headers.common['Authorization'] = `Bearer ${savedToken}`;
    }
    return savedToken || null;
  });
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const skipNextLoadRef = useRef(false);

  const clearLocalSession = useCallback(() => {
    clearGetDedupCache();
    delete axios.defaults.headers.common['Authorization'];
    localStorage.removeItem('token');
    localStorage.removeItem('edustride_chat_stealth');
    setToken(null);
    setUser(null);
  }, []);

  const logout = useCallback(({ revokeServer = true } = {}) => {
    const currentAuth = axios.defaults.headers.common['Authorization'];
    clearLocalSession();
    if (revokeServer && currentAuth) {
      axios.post('/api/auth/logout', {}, { headers: { Authorization: currentAuth } }).catch(() => {});
    }
  }, [clearLocalSession]);

  const refreshToken = useCallback((newToken) => {
    if (!newToken || typeof newToken !== 'string') return;
    axios.defaults.headers.common['Authorization'] = `Bearer ${newToken}`;
    localStorage.setItem('token', newToken);
    skipNextLoadRef.current = true;
    setToken(newToken);
  }, []);

  // Set up global response interceptor for 401 handling
  useEffect(() => {
    const interceptor = axios.interceptors.response.use(
      (response) => response,
      (error) => {
        const reqUrl = error.config?.url || '';
        const isAuthCredentialCheck =
          reqUrl.includes('/api/auth/change-password') ||
          reqUrl.includes('/api/auth/login');
        if (error.response && error.response.status === 401 && !isAuthCredentialCheck) {
          logout({ revokeServer: false });
        }
        return Promise.reject(error);
      }
    );
    return () => {
      axios.interceptors.response.eject(interceptor);
    };
  }, [logout]);

  useEffect(() => {
    const loadUser = async () => {
      if (!token) {
        setLoading(false);
        return;
      }
      if (skipNextLoadRef.current) {
        skipNextLoadRef.current = false;
        setLoading(false);
        return;
      }
      try {
        const response = await axios.get('/api/auth/me');
        if (response.data.success) {
          setUser(response.data.user);
        } else {
          logout({ revokeServer: false });
        }
      } catch (err) {
        console.error('Failed to load user profile', err);
        // Clear half-authenticated local state so ProtectedRoute/Register never stay inconsistent
        logout({ revokeServer: false });
      } finally {
        setLoading(false);
      }
    };
    loadUser();
  }, [token, logout]);

  const login = useCallback(async (email, password) => {
    try {
      const response = await axios.post('/api/auth/login', { email, password });
      if (response.data.success) {
        const tokenVal = response.data.token;
        axios.defaults.headers.common['Authorization'] = `Bearer ${tokenVal}`;
        localStorage.setItem('token', tokenVal);
        skipNextLoadRef.current = true;
        setUser(response.data.user);
        setToken(tokenVal);
        setLoading(false);
        return { success: true };
      }
      return {
        success: false,
        message: response.data?.message || 'Login failed. Please check credentials.'
      };
    } catch (err) {
      return {
        success: false,
        message: err.response?.data?.message || 'Login failed. Please check credentials.'
      };
    }
  }, []);

  const register = useCallback(async (email, password, role, class_level, roll_number) => {
    try {
      const payload = { email, password, role };
      if (role === 'Student') {
        payload.class_level = class_level;
        payload.roll_number = roll_number;
      }
      const response = await axios.post('/api/auth/register', payload);
      if (response.data.success) {
        const tokenVal = response.data.token;
        axios.defaults.headers.common['Authorization'] = `Bearer ${tokenVal}`;
        localStorage.setItem('token', tokenVal);
        skipNextLoadRef.current = true;
        setUser(response.data.user);
        setToken(tokenVal);
        setLoading(false);
        return { success: true };
      }
      return {
        success: false,
        message: response.data?.message || 'Registration failed.'
      };
    } catch (err) {
      return {
        success: false,
        message: err.response?.data?.message || 'Registration failed.'
      };
    }
  }, []);

  const updateUserProfilePic = useCallback((profile_pic) => {
    setUser(prev => prev ? { ...prev, profile_pic } : null);
  }, []);

  const updateUserThemeColor = useCallback((theme_color) => {
    setUser(prev => prev ? { ...prev, theme_color } : null);
  }, []);

  const reloadUser = useCallback(async () => {
    try {
      const response = await axios.get('/api/auth/me');
      if (response.data?.success && response.data.user) {
        setUser(response.data.user);
        return response.data.user;
      }
    } catch {
      // non-fatal
    }
    return null;
  }, []);

  const contextValue = useMemo(() => ({
    user,
    token,
    loading,
    login,
    register,
    logout,
    refreshToken,
    reloadUser,
    updateUserProfilePic,
    updateUserThemeColor
  }), [user, token, loading, login, register, logout, refreshToken, reloadUser, updateUserProfilePic, updateUserThemeColor]);

  return (
    <AuthContext.Provider value={contextValue}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
export default AuthContext;
