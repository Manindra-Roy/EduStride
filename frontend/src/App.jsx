import React, { useState, useEffect, useRef, lazy, Suspense } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { CallProvider } from './context/CallContext';
import { ThemeProvider } from './context/ThemeContext';
import Sidebar from './components/Sidebar';
import Preloader from './components/Preloader';
import Logo from './components/Logo';
import Footer from './components/Footer';
import PageTitleUpdater from './components/PageTitleUpdater';
import ThemeToggle from './components/ThemeToggle';
import { Menu, X, ShieldCheck, ArrowLeftRight } from 'lucide-react';
import { applyThemeAccent, getSavedThemeAccent } from './config/theme';
import { resolveAssetUrl } from './utils/url';
import axios from 'axios';

// Route-level code splitting for faster initial bundle load
const Login = lazy(() => import('./pages/Login'));
const Register = lazy(() => import('./pages/Register'));
const PlatformAdmin = lazy(() => import('./pages/PlatformAdmin'));
const Dashboard = lazy(() => import('./pages/Dashboard'));
const ClassGrid = lazy(() => import('./pages/ClassGrid'));
const FeeLedgerPanel = lazy(() => import('./pages/FeeLedgerPanel'));
const LmsDownload = lazy(() => import('./pages/LmsDownload'));
const ClassChat = lazy(() => import('./pages/ClassChat'));
const AutomationsPanel = lazy(() => import('./pages/AutomationsPanel'));
const TimetablePage = lazy(() => import('./pages/TimetablePage'));
const SpecialBatchesPanel = lazy(() => import('./pages/SpecialBatchesPanel'));
const BiometricGatePanel = lazy(() => import('./pages/BiometricGatePanel'));

const RouteLoader = () => (
  <div className="flex-1 flex items-center justify-center min-h-[240px]">
    <div className="w-8 h-8 rounded-full border-2 border-primary-500/30 border-t-primary-500 animate-spin" />
  </div>
);

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: import.meta.env.DEV
        ? (error?.message || 'An unexpected rendering error occurred.')
        : 'An unexpected error occurred while rendering this page. Please reload the portal.'
    };
  }

  componentDidCatch(error, errorInfo) {
    console.error('App ErrorBoundary caught error:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-[100dvh] flex items-center justify-center bg-dark-950 text-slate-100 p-6">
          <div className="glass-panel max-w-md w-full p-6 rounded-2xl border border-rose-500/30 text-center space-y-4 shadow-2xl">
            <div className="w-12 h-12 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-400 flex items-center justify-center mx-auto text-xl font-bold">
              !
            </div>
            <div className="space-y-1.5">
              <h2 className="text-lg font-bold text-white font-outfit">Something went wrong</h2>
              <p className="text-xs text-slate-400 leading-relaxed">
                {this.state.errorMessage}
              </p>
            </div>
            <div className="flex items-center justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => window.location.assign('/')}
                className="px-4 py-2 rounded-xl bg-dark-900 hover:bg-dark-800 border border-dark-800 text-xs font-semibold text-slate-200 transition cursor-pointer"
              >
                Go Home
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-4 py-2 rounded-xl bg-primary-600 hover:bg-primary-500 text-xs font-bold text-white transition cursor-pointer"
              >
                Reload Portal
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const ProtectedRoute = ({ children, allowedRoles }) => {
  const { user, token, loading, activeInstitutionId } = useAuth();

  if (loading) {
    return null;
  }

  if (!token || !user) {
    return <Navigate to="/login" replace />;
  }

  if (allowedRoles) {
    const allowedDirectly = allowedRoles.includes(user.role);
    const allowedAsPlatformInCampus =
      user.role === 'PlatformAdmin' &&
      Boolean(activeInstitutionId) &&
      allowedRoles.includes('SuperAdmin') &&
      !allowedRoles.includes('PlatformAdmin');

    if (!allowedDirectly && !allowedAsPlatformInCampus) {
      return <Navigate to={user.role === 'PlatformAdmin' && !activeInstitutionId ? '/platform' : '/'} replace />;
    }
  }

  return children;
};

const Layout = () => {
  const { user, institution, activeInstitutionId, exitInstitution } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const location = useLocation();
  const [viewportHeight, setViewportHeight] = useState('100dvh');
  const mainRef = useRef(null);

  const isChatPage = location.pathname === '/chats';
  const isImpersonating = user?.role === 'PlatformAdmin' && Boolean(activeInstitutionId);
  const instLogoUrl = institution?.logo_url ? resolveAssetUrl(institution.logo_url) : null;
  const instName = institution?.name || 'EduStride';
  const instTagline = institution?.tagline || 'ERP & LMS';

  // Scroll to top on route change (except when staying on chat)
  useEffect(() => {
    if (!isChatPage) {
      window.scrollTo(0, 0);
      document.body.scrollTop = 0;
      document.documentElement.scrollTop = 0;
      if (mainRef.current) {
        mainRef.current.scrollTop = 0;
      }
    }
  }, [location.pathname, isChatPage]);

  useEffect(() => {
    if (!isChatPage || !window.visualViewport) return;

    const handleResize = () => {
      setViewportHeight(`${window.visualViewport.height}px`);
    };

    window.visualViewport.addEventListener('resize', handleResize);
    handleResize();

    return () => {
      window.visualViewport.removeEventListener('resize', handleResize);
    };
  }, [isChatPage]);

  if (user?.role === 'PlatformAdmin' && !activeInstitutionId) {
    return <Navigate to="/platform" replace />;
  }

  return (
    <div 
      style={{ height: isChatPage ? viewportHeight : undefined }}
      className={`w-full flex flex-col lg:flex-row bg-dark-950 text-slate-100 relative bg-grid-pattern transition-colors duration-200 ${
        isChatPage ? 'h-[100dvh] overflow-hidden' : 'min-h-[100dvh] lg:h-[100dvh] lg:overflow-hidden'
      }`}
    >
      {/* Background Glow Design Elements */}
      <div className="fixed inset-0 pointer-events-none glow-bg z-0" />
      <div className="fixed -top-48 -left-48 w-[600px] h-[600px] rounded-full bg-primary-600/10 blur-[180px] pointer-events-none z-0 animate-pulse" style={{ animationDuration: '8s' }} />
      <div className="fixed -bottom-48 -right-48 w-[600px] h-[600px] rounded-full bg-indigo-600/10 blur-[180px] pointer-events-none z-0 animate-pulse" style={{ animationDuration: '8s' }} />

      {/* Sidebar navigation */}
      <Sidebar isOpen={sidebarOpen} setIsOpen={setSidebarOpen} />
      
      {/* Main Panel Content Container */}
      <div 
        className={`flex-1 flex flex-col z-10 relative ${
          isChatPage ? 'h-full overflow-hidden' : 'min-h-full lg:h-full lg:overflow-hidden'
        }`}
      >
        {isImpersonating && (
          <div className="bg-primary-600/20 border-b border-primary-500/30 px-4 py-2 flex items-center justify-between gap-3 text-xs shrink-0 z-30">
            <div className="flex items-center gap-2 min-w-0 text-primary-100">
              <ShieldCheck size={14} className="text-primary-400 shrink-0" />
              <span className="font-semibold truncate">
                Platform Mode: <strong className="text-white">{instName}</strong>{' '}
                {institution?.code ? <span className="font-mono text-primary-300">({institution.code})</span> : null}
              </span>
            </div>
            <button
              type="button"
              onClick={() => exitInstitution()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-primary-600/30 hover:bg-primary-600/50 border border-primary-400/40 text-[11px] font-bold text-white shrink-0 cursor-pointer transition"
            >
              <ArrowLeftRight size={12} />
              <span>Platform Console</span>
            </button>
          </div>
        )}

        {/* Sticky Mobile Header */}
        {!isChatPage && (
          <header className="lg:hidden sticky top-0 flex items-center justify-between px-4 sm:px-5 py-3.5 sm:py-4 bg-dark-900/80 backdrop-blur-md border-b border-dark-800/80 z-30 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              {instLogoUrl ? (
                <img src={instLogoUrl} alt={instName} className="w-8 h-8 border border-primary-500/20 rounded-lg object-cover bg-dark-950/40 shrink-0" />
              ) : (
                <Logo size={32} className="border border-primary-500/20 rounded-lg bg-dark-950/40 shrink-0" />
              )}
              <div className="min-w-0">
                <span className="text-sm font-bold text-white font-outfit tracking-tight block truncate">{instName}</span>
                <span className="text-[9px] uppercase tracking-wider text-slate-400 font-semibold block leading-none truncate">{instTagline}</span>
              </div>
            </div>
            
            <div className="flex items-center gap-2">
              <ThemeToggle variant="icon" />
              <button 
                type="button"
                onClick={() => setSidebarOpen(!sidebarOpen)}
                className="p-2 rounded-lg bg-dark-950 border border-dark-800/80 text-slate-350 hover:text-white transition-colors"
                aria-label={sidebarOpen ? "Close menu" : "Open menu"}
              >
                {sidebarOpen ? <X size={18} /> : <Menu size={18} />}
              </button>
            </div>
          </header>
        )}

        {/* Scrollable Main Area */}
        <main 
          ref={mainRef}
          className={`flex-1 relative flex flex-col ${
            isChatPage 
              ? 'p-0 md:p-4 lg:p-6 overflow-hidden' 
              : 'p-3 sm:p-5 md:p-6 lg:p-8 lg:overflow-y-auto'
          }`}
        >
          <div className={`w-full mx-auto flex flex-col ${
            isChatPage 
              ? 'max-w-7xl h-full pb-0' 
              : 'max-w-7xl pb-8 sm:pb-12'
          }`}>
            <Suspense fallback={<RouteLoader />}>
              <Routes>
                <Route path="/" element={<Dashboard />} />
                <Route path="/special-batches" element={
                  <ProtectedRoute allowedRoles={['SuperAdmin', 'Teacher']}>
                    <SpecialBatchesPanel />
                  </ProtectedRoute>
                } />
                <Route path="/timetable" element={
                  <ProtectedRoute allowedRoles={['SuperAdmin', 'Teacher']}>
                    <TimetablePage />
                  </ProtectedRoute>
                } />
                <Route path="/class/:class_level" element={<ClassGrid />} />
                <Route path="/fees" element={<FeeLedgerPanel />} />
                <Route path="/lms" element={<LmsDownload />} />
                <Route path="/biometric-gate" element={<BiometricGatePanel />} />
                <Route path="/chats" element={<ClassChat setAppSidebarOpen={setSidebarOpen} />} />
                <Route path="/register" element={
                  <ProtectedRoute allowedRoles={['SuperAdmin', 'Teacher']}>
                    <Register />
                  </ProtectedRoute>
                } />
                <Route path="/automations" element={
                  <ProtectedRoute allowedRoles={['SuperAdmin']}>
                    <AutomationsPanel />
                  </ProtectedRoute>
                } />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Suspense>
            {!isChatPage && <Footer />}
          </div>
        </main>
      </div>
    </div>
  );
};

const AppContent = () => {
  const { user, token, loading, institution } = useAuth();
  const [showPreloader, setShowPreloader] = useState(true);
  const systemThemeRef = useRef(null);
  const prevInstIdRef = useRef(null);

  // Apply saved theme immediately on mount to eliminate initial accent flash
  useEffect(() => {
    const saved = getSavedThemeAccent();
    if (saved) applyThemeAccent(saved, { persist: false });
  }, []);

  useEffect(() => {
    let cancelled = false;
    const currentInstId = institution?.id || null;
    const instChanged = prevInstIdRef.current !== currentInstId;
    prevInstIdRef.current = currentInstId;

    const applyActiveTheme = async (forceRefresh = false) => {
      // Let Login.jsx ?code=XXX preview own the theme while unauthenticated
      if (!user && window.location.pathname === '/login' && new URLSearchParams(window.location.search).get('code')) {
        return;
      }
      let activeColor = systemThemeRef.current || 'indigo';
      let hasSystemTheme = systemThemeRef.current !== null;

      if (forceRefresh || instChanged || systemThemeRef.current === null) {
        try {
          const sysResponse = await axios.get('/api/system/theme', (forceRefresh || instChanged) ? { skipDedup: true } : undefined);
          if (cancelled) return;
          if (sysResponse.data.success && sysResponse.data.theme_color) {
            activeColor = sysResponse.data.theme_color;
            systemThemeRef.current = activeColor;
            hasSystemTheme = true;
          }
        } catch (err) {
          console.error('Failed to fetch system default theme', err);
        }
      }

      if (cancelled) return;
      if (user) {
        if (user.theme_color) {
          activeColor = user.theme_color;
        }
        applyThemeAccent(activeColor, { persist: true });
      } else {
        if (!hasSystemTheme) {
          const localColor = getSavedThemeAccent();
          if (localColor) activeColor = localColor;
        }
        applyThemeAccent(activeColor, { persist: false });
      }
    };

    applyActiveTheme(false);

    const handleSystemThemeUpdate = () => {
      applyActiveTheme(true);
    };

    window.addEventListener('systemThemeUpdated', handleSystemThemeUpdate);
    return () => {
      cancelled = true;
      window.removeEventListener('systemThemeUpdated', handleSystemThemeUpdate);
    };
  }, [user?.id, user?.theme_color, institution?.id]);

  return (
    <>
      {showPreloader && (
        <Preloader loading={loading} onFinished={() => setShowPreloader(false)} />
      )}
      <Router future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <PageTitleUpdater />
        <CallProvider>
          <Suspense fallback={<RouteLoader />}>
            <Routes>
              <Route path="/login" element={<Login />} />
              <Route path="/platform" element={
                <ProtectedRoute allowedRoles={['PlatformAdmin']}>
                  <PlatformAdmin />
                </ProtectedRoute>
              } />
              {!loading && !user && !token ? (
                <Route path="/register" element={<Register />} />
              ) : null}
              <Route path="*" element={
                <ProtectedRoute>
                  <Layout />
                </ProtectedRoute>
              } />
            </Routes>
          </Suspense>
        </CallProvider>
      </Router>
    </>
  );
};

function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <AuthProvider>
          <AppContent />
        </AuthProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;
