import React, { useState, useEffect } from 'react';
import { useNavigate, Link, Navigate, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { useAuth } from '../context/AuthContext';
import { Mail, Lock, ArrowRight, Eye, EyeOff, Smartphone, Building2, CheckCircle2 } from 'lucide-react';
import Logo from '../components/Logo';
import ThemeToggle from '../components/ThemeToggle';
import { APP_VERSION, APK_FILENAME, APK_DOWNLOAD_URL } from '../config/appVersion';
import { resolveAssetUrl } from '../utils/url';
import { applyThemeAccent } from '../config/theme';

const Login = () => {
  const [searchParams] = useSearchParams();
  const initialCode = (searchParams.get('code') || '').trim().toUpperCase();

  const [institutionCode, setInstitutionCode] = useState(initialCode);
  const [previewInst, setPreviewInst] = useState(null);
  const [lookupState, setLookupState] = useState('idle'); // idle | loading | found | not_found
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [emailFocused, setEmailFocused] = useState(false);
  const [passwordFocused, setPasswordFocused] = useState(false);
  const [codeFocused, setCodeFocused] = useState(false);
  const [disambiguationOptions, setDisambiguationOptions] = useState(null);
  const [initialized, setInitialized] = useState(true);

  const { login, token, user, loading, activeInstitutionId } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    let active = true;
    axios.get('/api/auth/init-status')
      .then((res) => {
        if (active && res.data?.success) {
          setInitialized(Boolean(res.data.initialized));
        }
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const clean = institutionCode.trim().toUpperCase();
    if (!clean || clean.length < 2) {
      setPreviewInst(null);
      setLookupState('idle');
      applyThemeAccent('indigo', { persist: false });
      return;
    }

    if (clean === 'PLATFORM') {
      setPreviewInst({
        code: 'PLATFORM',
        name: 'EduStride Platform Console',
        tagline: 'Platform Owner Console',
        logo_url: null,
        theme_color: 'indigo'
      });
      setLookupState('found');
      applyThemeAccent('indigo', { persist: false });
      return;
    }

    let cancelled = false;
    setLookupState('loading');
    const timer = setTimeout(async () => {
      try {
        const res = await axios.get(`/api/auth/institution/${encodeURIComponent(clean)}`);
        if (!cancelled && res.data?.success && res.data.institution) {
          setPreviewInst(res.data.institution);
          setLookupState('found');
          if (res.data.institution.theme_color) {
            applyThemeAccent(res.data.institution.theme_color, { persist: false });
          }
        } else if (!cancelled) {
          setPreviewInst(null);
          setLookupState('not_found');
          applyThemeAccent('indigo', { persist: false });
        }
      } catch {
        if (!cancelled) {
          setPreviewInst(null);
          setLookupState('not_found');
          applyThemeAccent('indigo', { persist: false });
        }
      }
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [institutionCode]);

  if (!loading && token && user) {
    if (user.role === 'PlatformAdmin' && !activeInstitutionId) {
      return <Navigate to="/platform" replace />;
    }
    return <Navigate to="/" replace />;
  }

  const performLogin = async (codeOverride) => {
    setError('');
    setSubmitting(true);
    const targetCode = codeOverride !== undefined ? codeOverride : institutionCode;
    const result = await login(email, password, targetCode);
    setSubmitting(false);

    if (result.success) {
      setDisambiguationOptions(null);
      if (result.user?.role === 'PlatformAdmin') {
        navigate('/platform');
      } else {
        navigate('/');
      }
    } else if (result.requiresInstitutionCode) {
      setDisambiguationOptions(result.institutions || []);
      setError(result.message || 'Multiple institutions match this account. Please select your institution.');
    } else {
      setError(result.message);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    await performLogin();
  };

  const previewLogoUrl = previewInst?.logo_url ? resolveAssetUrl(previewInst.logo_url) : null;

  return (
    <div className="min-h-[100dvh] py-8 flex flex-col justify-center items-center bg-dark-950 text-slate-100 relative px-4 overflow-x-hidden bg-grid-pattern transition-colors duration-200">
      {/* Floating Light/Dark Theme Switcher */}
      <div className="fixed top-4 right-4 z-30">
        <ThemeToggle variant="corner" />
      </div>
      {/* Background Ambient Glow Nodes */}
      <div className="absolute -top-48 -left-48 w-[500px] h-[500px] rounded-full bg-primary-600/10 blur-[150px] pointer-events-none z-0 animate-pulse-slow" />
      <div className="absolute -bottom-48 -right-48 w-[500px] h-[500px] rounded-full bg-indigo-600/10 blur-[150px] pointer-events-none z-0 animate-pulse-slow" />
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[350px] h-[350px] bg-primary-500/5 rounded-full blur-[100px] pointer-events-none z-0" />

      {/* Central Content Panel */}
      <div className="w-full max-w-[420px] space-y-6 relative z-10">

        {/* Centered Brand Presentation */}
        <div className="flex flex-col items-center text-center space-y-3 animate-slideUp" style={{ animationDelay: '0ms' }}>
          <div className="bg-primary-600/10 p-2 rounded-2xl border border-primary-500/20 shadow-lg shadow-primary-500/5 backdrop-blur-md">
            {previewLogoUrl ? (
              <img
                src={previewLogoUrl}
                alt={previewInst?.name || 'Institution logo'}
                className="w-[42px] h-[42px] rounded-xl object-cover bg-dark-900/30"
              />
            ) : (
              <Logo size={42} className="bg-dark-900/30 rounded-xl" />
            )}
          </div>
          <div>
            <h1 className="text-2xl font-black text-white tracking-tight font-outfit">
              {previewInst?.name || 'EduStride'}
            </h1>
            <span className="text-[10px] uppercase tracking-widest text-slate-450 font-bold block mt-1">
              {previewInst?.tagline || 'Multi-Institutional ERP & LMS Portal'}
            </span>
          </div>
        </div>

        {/* Floating Glassmorphic Login Card */}
        <div
          className="glass-panel p-8 rounded-3xl border border-white/5 bg-dark-900/60 backdrop-blur-2xl shadow-2xl relative animate-slideUp shadow-[0_0_80px_-15px_rgba(99,102,241,0.1)]"
          style={{ animationDelay: '100ms' }}
        >
          <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/10 to-transparent pointer-events-none rounded-t-3xl" />

          {error && (
            <div className="mb-6 p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-[11px] font-semibold text-center select-none animate-fadeIn">
              ⚠️ {error}
            </div>
          )}

          {disambiguationOptions && disambiguationOptions.length > 0 && (
            <div className="mb-6 space-y-2 animate-fadeIn">
              <div className="text-[10px] font-extrabold uppercase tracking-widest text-primary-400">
                Select Your Institution
              </div>
              <div className="space-y-2">
                {disambiguationOptions.map((inst) => {
                  const logoUrl = inst.logo_url ? resolveAssetUrl(inst.logo_url) : null;
                  return (
                    <button
                      key={inst.code}
                      type="button"
                      disabled={submitting}
                      onClick={() => {
                        setInstitutionCode(inst.code);
                        performLogin(inst.code);
                      }}
                      className="w-full flex items-center gap-3 p-3 rounded-2xl bg-dark-950/70 border border-primary-500/30 hover:border-primary-400 hover:bg-primary-500/10 transition text-left cursor-pointer"
                    >
                      {logoUrl ? (
                        <img src={logoUrl} alt={inst.name} className="w-9 h-9 rounded-xl object-cover shrink-0 border border-white/10" />
                      ) : (
                        <div className="w-9 h-9 rounded-xl bg-primary-600/20 border border-primary-500/30 flex items-center justify-center text-primary-300 font-black text-xs shrink-0">
                          {inst.name?.slice(0, 2).toUpperCase() || inst.code.slice(0, 2)}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-white truncate">{inst.name}</div>
                        <div className="text-[10px] font-mono text-primary-400">{inst.code}</div>
                      </div>
                      <ArrowRight size={14} className="text-primary-400 shrink-0" />
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5 relative">
            {/* Optional Institution Code Field */}
            <div>
              <label className="block text-[9.5px] font-extrabold uppercase tracking-widest text-slate-450 mb-2 flex items-center justify-between select-none">
                <span className="flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary-500/50" />
                  <span>Institution Code</span>
                </span>
                <span className="text-[9px] font-semibold text-slate-500 normal-case tracking-normal">
                  Optional
                </span>
              </label>
              <div className="relative group">
                <span className={`absolute inset-y-0 left-0 pl-4 flex items-center transition-colors duration-200 ${codeFocused ? 'text-primary-400' : 'text-slate-500'}`}>
                  <Building2 size={16} />
                </span>
                <input
                  type="text"
                  value={institutionCode}
                  onChange={(e) => {
                    setInstitutionCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''));
                    setDisambiguationOptions(null);
                  }}
                  onFocus={() => setCodeFocused(true)}
                  onBlur={() => setCodeFocused(false)}
                  placeholder="e.g. MAIN"
                  maxLength={24}
                  className="w-full pl-12 pr-10 py-3 rounded-2xl bg-dark-950/60 border border-dark-800/80 hover:border-dark-700 focus:border-primary-500/80 focus:ring-4 focus:ring-primary-500/5 text-white transition-all duration-300 outline-none text-xs font-mono font-bold tracking-wider placeholder:font-sans placeholder:font-normal placeholder:tracking-normal placeholder:text-slate-600 focus:bg-dark-950/70"
                />
                {lookupState === 'found' && (
                  <span className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-emerald-400" title={`Matched: ${previewInst?.name}`}>
                    <CheckCircle2 size={15} />
                  </span>
                )}
              </div>
              <p className="text-[10px] text-slate-500 mt-1.5">
                {lookupState === 'found' && previewInst
                  ? `Campus: ${previewInst.name}`
                  : lookupState === 'not_found'
                    ? 'No active campus found for this code.'
                    : 'Leave blank if your email belongs to one campus.'}
              </p>
            </div>

            {/* Email Field */}
            <div>
              <label className="block text-[9.5px] font-extrabold uppercase tracking-widest text-slate-450 mb-2 flex items-center gap-1.5 select-none">
                <span className="w-1.5 h-1.5 rounded-full bg-primary-500/50" />
                <span>Email Address</span>
              </label>
              <div className="relative group">
                <span className={`absolute inset-y-0 left-0 pl-4 flex items-center transition-colors duration-200 ${emailFocused ? 'text-primary-400' : 'text-slate-500'}`}>
                  <Mail size={16} />
                </span>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setDisambiguationOptions(null);
                  }}
                  onFocus={() => setEmailFocused(true)}
                  onBlur={() => setEmailFocused(false)}
                  className="w-full pl-12 pr-4 py-3.5 rounded-2xl bg-dark-950/60 border border-dark-800/80 hover:border-dark-700 focus:border-primary-500/80 focus:ring-4 focus:ring-primary-500/5 text-white transition-all duration-300 outline-none text-xs font-semibold focus:bg-dark-950/70"
                />
              </div>
            </div>

            {/* Password Field */}
            <div>
              <label className="block text-[9.5px] font-extrabold uppercase tracking-widest text-slate-450 mb-2 flex items-center gap-1.5 select-none">
                <span className="w-1.5 h-1.5 rounded-full bg-primary-500/50" />
                <span>Password</span>
              </label>
              <div className="relative group">
                <span className={`absolute inset-y-0 left-0 pl-4 flex items-center transition-colors duration-200 ${passwordFocused ? 'text-primary-400' : 'text-slate-500'}`}>
                  <Lock size={16} />
                </span>
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onFocus={() => setPasswordFocused(true)}
                  onBlur={() => setPasswordFocused(false)}
                  className="w-full pl-12 pr-12 py-3.5 rounded-2xl bg-dark-950/60 border border-dark-800/80 hover:border-dark-700 focus:border-primary-500/80 focus:ring-4 focus:ring-primary-500/5 text-white transition-all duration-300 outline-none text-xs font-semibold focus:bg-dark-950/70"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(prev => !prev)}
                  className="absolute inset-y-0 right-0 pr-4 flex items-center text-slate-500 hover:text-slate-350 transition cursor-pointer"
                  title={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            {/* Submit Button */}
            <button
              type="submit"
              disabled={submitting}
              className="w-full mt-6 py-3.5 rounded-xl bg-gradient-to-r from-primary-600 to-indigo-600 hover:from-primary-500 hover:to-indigo-500 active:scale-[0.98] text-white font-extrabold text-xs uppercase tracking-widest transition duration-150 flex items-center justify-center gap-1.5 shadow-lg hover:shadow-primary-500/10 cursor-pointer border border-primary-500/25"
            >
              {submitting ? (
                <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              ) : (
                <>
                  <span>Sign In</span>
                  <ArrowRight size={13} />
                </>
              )}
            </button>
          </form>

        </div>

        {/* Get Mobile App Banner */}
        <div className="animate-slideUp flex justify-center" style={{ animationDelay: '150ms' }}>
          <a
            href={APK_DOWNLOAD_URL}
            download={APK_FILENAME}
            className="flex items-center gap-3 px-5 py-3 rounded-2xl border border-primary-500/10 bg-primary-950/20 backdrop-blur-xl hover:bg-primary-950/30 hover:border-primary-500/20 transition-all duration-300 group shadow-md hover:shadow-lg shadow-primary-500/5"
          >
            <span className="p-2 rounded-xl bg-primary-600/10 text-primary-400 group-hover:scale-105 transition-transform duration-300">
              <Smartphone size={18} />
            </span>
            <div className="text-left">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block leading-none mb-1">Get the Mobile Portal</span>
              <span className="text-xs font-black text-white group-hover:text-primary-450 transition-colors">
                Download Android App <span className="text-primary-400 font-mono font-bold">v{APP_VERSION}</span>
              </span>
            </div>
          </a>
        </div>

        {/* Footer Navigation & Credits */}
        <div
          className="text-center animate-slideUp space-y-4"
          style={{ animationDelay: '200ms' }}
        >
          {!initialized && (
            <p className="text-slate-400 text-xs">
              First-time setup?{' '}
              <Link to="/register" className="text-primary-450 hover:text-primary-300 font-bold transition">
                Initialize Platform Admin
              </Link>
            </p>
          )}
          <p className="text-[11px] text-slate-500">
            Forgot your password? Ask your campus Admin / Teacher to reset it for you.
          </p>
          <div className="text-[10px] text-slate-500 font-bold tracking-wider uppercase select-none">
            Platform Architected by{' '}
            <a
              href="https://manindra.in"
              target="_blank"
              rel="noreferrer"
              className="text-primary-400 hover:text-primary-300 hover:underline transition font-bold"
            >
              manindra.in
            </a>
          </div>
        </div>

      </div>
    </div>
  );
};

export default Login;
