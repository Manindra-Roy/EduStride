import React, { createContext, useState, useEffect, useContext, useRef, useCallback, useMemo } from 'react';
import axios from 'axios';
import { clearGetDedupCache } from '../utils/requestDedup';
import { socket } from '../config/socket';

const ACTIVE_INSTITUTION_KEY = 'edustride_active_institution_id';
const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
  const [token, setToken] = useState(() => {
    const savedToken = localStorage.getItem('token');
    if (savedToken) {
      axios.defaults.headers.common['Authorization'] = `Bearer ${savedToken}`;
    }
    return savedToken || null;
  });
  const [activeInstitutionId, setActiveInstitutionId] = useState(() => {
    const savedInstId = localStorage.getItem(ACTIVE_INSTITUTION_KEY);
    if (savedInstId) {
      axios.defaults.headers.common['X-Institution-Id'] = savedInstId;
    }
    return savedInstId || null;
  });
  const [user, setUser] = useState(null);
  const [institution, setInstitution] = useState(null);
  const [loading, setLoading] = useState(true);
  const skipNextLoadRef = useRef(false);

  const clearLocalSession = useCallback(() => {
    clearGetDedupCache();
    delete axios.defaults.headers.common['Authorization'];
    delete axios.defaults.headers.common['X-Institution-Id'];
    localStorage.removeItem('token');
    localStorage.removeItem(ACTIVE_INSTITUTION_KEY);
    localStorage.removeItem('edustride_chat_stealth');
    if (socket.connected) {
      socket.disconnect();
    }
    setToken(null);
    setActiveInstitutionId(null);
    setUser(null);
    setInstitution(null);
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
          const loadedUser = response.data.user;
          const loadedInst = response.data.institution || null;
          setUser(loadedUser);
          setInstitution(loadedInst);

          if (loadedUser?.role !== 'PlatformAdmin') {
            localStorage.removeItem(ACTIVE_INSTITUTION_KEY);
            delete axios.defaults.headers.common['X-Institution-Id'];
            setActiveInstitutionId(null);
          } else if (!loadedInst) {
            localStorage.removeItem(ACTIVE_INSTITUTION_KEY);
            delete axios.defaults.headers.common['X-Institution-Id'];
            setActiveInstitutionId(null);
          }
        } else {
          logout({ revokeServer: false });
        }
      } catch (err) {
        console.error('Failed to load user profile', err);
        const status = err.response?.status;
        // If PlatformAdmin's saved x-institution-id was deleted/invalid, clear just the institution selection and retry /me
        if (
          (status === 400 || status === 404) &&
          localStorage.getItem(ACTIVE_INSTITUTION_KEY)
        ) {
          localStorage.removeItem(ACTIVE_INSTITUTION_KEY);
          delete axios.defaults.headers.common['X-Institution-Id'];
          setActiveInstitutionId(null);
          try {
            const retryRes = await axios.get('/api/auth/me');
            if (retryRes.data?.success) {
              setUser(retryRes.data.user);
              setInstitution(retryRes.data.institution || null);
              setLoading(false);
              return;
            }
          } catch {
            // fall through to logout
          }
        }
        // Clear half-authenticated local state so ProtectedRoute/Register never stay inconsistent
        logout({ revokeServer: false });
      } finally {
        setLoading(false);
      }
    };
    loadUser();
  }, [token, logout]);

  const login = useCallback(async (email, password, institutionCode = '') => {
    try {
      const cleanCode = typeof institutionCode === 'string' ? institutionCode.trim().toUpperCase() : '';
      const payload = { email, password };
      if (cleanCode) {
        payload.institution_code = cleanCode;
      }
      const response = await axios.post('/api/auth/login', payload);
      if (response.data.success) {
        const tokenVal = response.data.token;
        const loggedUser = response.data.user;
        const loggedInst = response.data.institution || null;

        clearGetDedupCache();
        axios.defaults.headers.common['Authorization'] = `Bearer ${tokenVal}`;
        localStorage.setItem('token', tokenVal);

        if (loggedUser?.role !== 'PlatformAdmin') {
          localStorage.removeItem(ACTIVE_INSTITUTION_KEY);
          delete axios.defaults.headers.common['X-Institution-Id'];
          setActiveInstitutionId(null);
        } else {
          localStorage.removeItem(ACTIVE_INSTITUTION_KEY);
          delete axios.defaults.headers.common['X-Institution-Id'];
          setActiveInstitutionId(null);
        }

        skipNextLoadRef.current = true;
        setUser(loggedUser);
        setInstitution(loggedInst);
        setToken(tokenVal);
        setLoading(false);
        return { success: true, user: loggedUser, institution: loggedInst };
      }
      return {
        success: false,
        message: response.data?.message || 'Login failed. Please check credentials.'
      };
    } catch (err) {
      if (err.response?.status === 409 && err.response?.data?.requires_institution_code) {
        return {
          success: false,
          requiresInstitutionCode: true,
          institutions: err.response.data.institutions || [],
          message: err.response.data.message || 'Multiple institutions match this account. Please select your institution.'
        };
      }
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
        clearGetDedupCache();
        localStorage.removeItem(ACTIVE_INSTITUTION_KEY);
        delete axios.defaults.headers.common['X-Institution-Id'];
        setActiveInstitutionId(null);
        axios.defaults.headers.common['Authorization'] = `Bearer ${tokenVal}`;
        localStorage.setItem('token', tokenVal);
        skipNextLoadRef.current = true;
        setUser(response.data.user);
        setInstitution(response.data.institution || null);
        setToken(tokenVal);
        setLoading(false);
        return { success: true, user: response.data.user };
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

  const enterInstitution = useCallback((instObj) => {
    const instId = instObj?.id || instObj?._id;
    if (!instId) return;
    const cleanId = String(instId);
    clearGetDedupCache();
    localStorage.setItem(ACTIVE_INSTITUTION_KEY, cleanId);
    axios.defaults.headers.common['X-Institution-Id'] = cleanId;
    if (socket.connected) {
      socket.disconnect();
    }
    setActiveInstitutionId(cleanId);
    setInstitution(instObj);
    window.dispatchEvent(new Event('classesUpdated'));
  }, []);

  const exitInstitution = useCallback(() => {
    clearGetDedupCache();
    localStorage.removeItem(ACTIVE_INSTITUTION_KEY);
    delete axios.defaults.headers.common['X-Institution-Id'];
    if (socket.connected) {
      socket.disconnect();
    }
    setActiveInstitutionId(null);
    setInstitution(null);
  }, []);

  const updateInstitution = useCallback((instObj) => {
    if (!instObj) return;
    setInstitution(prev => (prev ? { ...prev, ...instObj } : instObj));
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
        if (response.data.institution !== undefined) {
          setInstitution(response.data.institution || null);
        }
        return response.data.user;
      }
    } catch {
      // non-fatal
    }
    return null;
  }, []);

  const isPlatformAdmin = user?.role === 'PlatformAdmin';
  const isCampusAdmin = user?.role === 'SuperAdmin' || (isPlatformAdmin && Boolean(activeInstitutionId));
  const isCampusStaff = isCampusAdmin || user?.role === 'Teacher';

  const contextValue = useMemo(() => ({
    user,
    token,
    loading,
    institution,
    activeInstitutionId,
    isPlatformAdmin,
    isCampusAdmin,
    isCampusStaff,
    login,
    register,
    logout,
    refreshToken,
    reloadUser,
    enterInstitution,
    exitInstitution,
    updateInstitution,
    updateUserProfilePic,
    updateUserThemeColor
  }), [
    user,
    token,
    loading,
    institution,
    activeInstitutionId,
    isPlatformAdmin,
    isCampusAdmin,
    isCampusStaff,
    login,
    register,
    logout,
    refreshToken,
    reloadUser,
    enterInstitution,
    exitInstitution,
    updateInstitution,
    updateUserProfilePic,
    updateUserThemeColor
  ]);

  return (
    <AuthContext.Provider value={contextValue}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
export default AuthContext;
