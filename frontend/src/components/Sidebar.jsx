import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { useAuth } from '../context/AuthContext';
import { socket } from '../config/socket';
import { getDisplayName } from '../utils/istDate';
import { resolveAssetUrl } from '../utils/url';
import { useEscapeKey } from '../utils/useEscapeKey';
import { 
  LayoutDashboard, 
  Users, 
  CreditCard, 
  BookOpen, 
  MessageSquare, 
  Settings, 
  LogOut, 
  Menu, 
  X,
  GraduationCap,
  UserPlus,
  Palette,
  Calendar,
  Zap,
  Fingerprint,
  Building2,
  ShieldCheck,
  Upload
} from 'lucide-react';

import Logo from './Logo';
import ThemeToggle from './ThemeToggle';
import { applyThemeAccent, getSavedThemeAccent, themes } from '../config/theme';

const Sidebar = ({ isOpen, setIsOpen }) => {
  const {
    user,
    institution,
    activeInstitutionId,
    isPlatformAdmin,
    isCampusAdmin,
    isCampusStaff,
    exitInstitution,
    updateInstitution,
    logout,
    refreshToken,
    updateUserProfilePic,
    updateUserThemeColor
  } = useAuth();
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [rawImageSrc, setRawImageSrc] = useState('');
  const [loadedImage, setLoadedImage] = useState(null);
  const [imageDimensions, setImageDimensions] = useState({ width: 0, height: 0 });
  const [cropZoom, setCropZoom] = useState(1);
  const [cropX, setCropX] = useState(0);
  const [cropY, setCropY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [avatarError, setAvatarError] = useState('');
  const [classesList, setClassesList] = useState([]);
  const [activeTheme, setActiveTheme] = useState(user?.theme_color || getSavedThemeAccent());
  const [systemDefaultTheme, setSystemDefaultTheme] = useState('indigo');
  const navigate = useNavigate();
  const rawImageSrcRef = useRef('');
  const passwordTimerRef = useRef(null);
  const themeSeqRef = useRef(0);

  useEffect(() => {
    rawImageSrcRef.current = rawImageSrc;
  }, [rawImageSrc]);

  useEffect(() => {
    return () => {
      if (rawImageSrcRef.current) {
        URL.revokeObjectURL(rawImageSrcRef.current);
      }
      if (passwordTimerRef.current) {
        clearTimeout(passwordTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (user) {
      setActiveTheme(user.theme_color);
    }
  }, [user]);

  // Password Change States
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswordSection, setShowPasswordSection] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [passwordSuccess, setPasswordSuccess] = useState('');

  const handleCloseModal = useCallback(() => {
    setShowProfileModal(false);
    setAvatarError('');
    if (rawImageSrcRef.current) {
      URL.revokeObjectURL(rawImageSrcRef.current);
      setRawImageSrc('');
    }
    if (passwordTimerRef.current) {
      clearTimeout(passwordTimerRef.current);
      passwordTimerRef.current = null;
    }
    setLoadedImage(null);
    setImageDimensions({ width: 0, height: 0 });
    setCropZoom(1);
    setCropX(0);
    setCropY(0);
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setPasswordError('');
    setPasswordSuccess('');
    setShowPasswordSection(false);
  }, []);

  useEscapeKey(showProfileModal, handleCloseModal);

  const handlePasswordChangeSubmit = async (e) => {
    e.preventDefault();
    setPasswordError('');
    setPasswordSuccess('');

    if (newPassword !== confirmPassword) {
      setPasswordError('New passwords do not match.');
      return;
    }

    if (newPassword.length < 6) {
      setPasswordError('New password must be at least 6 characters long.');
      return;
    }

    setChangingPassword(true);
    try {
      const res = await axios.put('/api/auth/change-password', {
        currentPassword,
        newPassword
      });
      if (res.data.success) {
        if (res.data.token) {
          refreshToken(res.data.token);
          if (socket.connected) {
            socket.disconnect();
          }
          socket.connect();
        }
        setPasswordSuccess('Password updated successfully!');
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
        if (passwordTimerRef.current) clearTimeout(passwordTimerRef.current);
        passwordTimerRef.current = setTimeout(() => {
          passwordTimerRef.current = null;
          setShowPasswordSection(false);
          setPasswordSuccess('');
        }, 2000);
      }
    } catch (err) {
      setPasswordError(err.response?.data?.message || 'Failed to update password.');
    } finally {
      setChangingPassword(false);
    }
  };

  const handleThemeChange = async (themeKey) => {
    const reqSeq = ++themeSeqRef.current;
    try {
      setActiveTheme(themeKey);
      
      if (themeKey) {
        applyThemeAccent(themeKey);
      } else {
        // Fetch and apply the current global default system theme
        const res = await axios.get('/api/system/theme');
        if (reqSeq !== themeSeqRef.current) return;
        const defaultColor = res.data.success ? res.data.theme_color : 'indigo';
        applyThemeAccent(defaultColor);
      }
      
      // Update account theme in database (saves null if inheriting system default)
      await axios.put('/api/auth/theme', { theme_color: themeKey });
      if (reqSeq !== themeSeqRef.current) return;
      
      // Sync update with Auth Context
      updateUserThemeColor(themeKey);
    } catch (err) {
      console.error('Failed to save account theme selection in backend:', err);
    }
  };

  useEffect(() => {
    const fetchSystemDefault = async () => {
      try {
        const res = await axios.get('/api/system/theme');
        if (res.data.success) {
          setSystemDefaultTheme(res.data.theme_color);
        }
      } catch (err) {
        console.error('Failed to load system default theme settings:', err);
      }
    };
    if (showProfileModal) {
      fetchSystemDefault();
    }
  }, [showProfileModal]);

  const handleSystemThemeChange = async (themeKey) => {
    try {
      setSystemDefaultTheme(themeKey);
      await axios.put('/api/system/theme', { theme_color: themeKey });
      // Broadcast system theme update event to the whole app
      window.dispatchEvent(new Event('systemThemeUpdated'));
    } catch (err) {
      console.error('Failed to save system default theme settings in database:', err);
    }
  };

  // Institution Branding Editor (SuperAdmin / PlatformAdmin in campus)
  const [instForm, setInstForm] = useState({ name: '', tagline: '', contact_email: '', contact_phone: '', address: '' });
  const [savingInst, setSavingInst] = useState(false);
  const [uploadingInstLogo, setUploadingInstLogo] = useState(false);
  const [instMsg, setInstMsg] = useState({ type: '', text: '' });

  useEffect(() => {
    if (showProfileModal && institution) {
      setInstForm({
        name: institution.name || '',
        tagline: institution.tagline || 'Institutional Intranet Portal',
        contact_email: institution.contact_email || '',
        contact_phone: institution.contact_phone || '',
        address: institution.address || ''
      });
    }
  }, [showProfileModal, institution]);

  useEffect(() => {
    setInstMsg({ type: '', text: '' });
  }, [showProfileModal, institution?.id]);

  const handleSaveInstitution = async (e) => {
    e.preventDefault();
    if (!isCampusAdmin) return;
    setSavingInst(true);
    setInstMsg({ type: '', text: '' });
    try {
      const res = await axios.put('/api/system/institution', {
        name: instForm.name.trim(),
        tagline: instForm.tagline.trim(),
        contact_email: instForm.contact_email.trim(),
        contact_phone: instForm.contact_phone.trim(),
        address: instForm.address.trim()
      });
      if (res.data?.success && res.data.institution) {
        updateInstitution(res.data.institution);
        setInstMsg({ type: 'success', text: 'Institution branding updated.' });
      }
    } catch (err) {
      setInstMsg({ type: 'error', text: err.response?.data?.message || 'Failed to update institution.' });
    } finally {
      setSavingInst(false);
    }
  };

  const handleUploadInstitutionLogo = async (e) => {
    const file = e.target.files?.[0];
    if (!file || !isCampusAdmin) return;
    setUploadingInstLogo(true);
    setInstMsg({ type: '', text: '' });
    try {
      const fd = new FormData();
      fd.append('logo', file);
      const res = await axios.post('/api/system/institution/logo', fd, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      if (res.data?.success && res.data.institution) {
        updateInstitution(res.data.institution);
        setInstMsg({ type: 'success', text: 'Institution logo updated.' });
      }
    } catch (err) {
      setInstMsg({ type: 'error', text: err.response?.data?.message || 'Logo upload failed.' });
    } finally {
      setUploadingInstLogo(false);
      e.target.value = '';
    }
  };

  useEffect(() => {
    const fetchClasses = async (force = false) => {
      if (user?.role === 'PlatformAdmin' && !activeInstitutionId) {
        setClassesList([]);
        return;
      }
      try {
        const res = await axios.get('/api/classes', force ? { skipDedup: true } : undefined);
        if (res.data.success) {
          setClassesList(res.data.data);
        }
      } catch (err) {
        console.error('Failed to load classes:', err);
      }
    };
    fetchClasses(true);

    const handleClassesUpdate = () => {
      fetchClasses(true);
    };

    window.addEventListener('classesUpdated', handleClassesUpdate);
    return () => {
      window.removeEventListener('classesUpdated', handleClassesUpdate);
    };
  }, [activeInstitutionId, user?.role]);

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const handleAvatarChange = (e) => {
    const file = e.target.files[0];
    if (!file) return;

    setAvatarError('');
    
    // Validate image format
    if (!file.type.startsWith('image/')) {
      setAvatarError('Please select a valid image file.');
      return;
    }

    if (rawImageSrc) {
      URL.revokeObjectURL(rawImageSrc);
    }

    const src = URL.createObjectURL(file);
    rawImageSrcRef.current = src;
    setRawImageSrc(src);

    const img = new Image();
    img.onload = () => {
      if (rawImageSrcRef.current !== src) return;
      setLoadedImage(img);
      const viewportSize = 192; // 48 * 4 = 192px
      let w = viewportSize;
      let h = viewportSize;
      if (img.width > img.height) {
        w = viewportSize * (img.width / img.height);
      } else {
        h = viewportSize * (img.height / img.width);
      }
      setImageDimensions({ width: w, height: h });
      setCropZoom(1);
      setCropX(0);
      setCropY(0);
    };
    img.onerror = () => {
      URL.revokeObjectURL(src);
      if (rawImageSrcRef.current === src) {
        rawImageSrcRef.current = '';
        setRawImageSrc('');
        setLoadedImage(null);
        setAvatarError('Failed to load image for position adjustments.');
      }
    };
    img.src = src;
  };

  // Drag and drop / reposition handlers
  const handleDragStart = (e) => {
    setIsDragging(true);
    setDragStart({
      x: e.clientX - cropX,
      y: e.clientY - cropY
    });
  };

  const handleDragMove = (e) => {
    if (!isDragging) return;
    setCropX(e.clientX - dragStart.x);
    setCropY(e.clientY - dragStart.y);
  };

  const handleDragEnd = () => {
    setIsDragging(false);
  };

  const handleTouchStart = (e) => {
    if (e.touches.length !== 1) return;
    setIsDragging(true);
    setDragStart({
      x: e.touches[0].clientX - cropX,
      y: e.touches[0].clientY - cropY
    });
  };

  const handleTouchMove = (e) => {
    if (!isDragging || e.touches.length !== 1) return;
    setCropX(e.touches[0].clientX - dragStart.x);
    setCropY(e.touches[0].clientY - dragStart.y);
  };

  // Render cropped 500x500 JPEG Blob once on submit instead of on every drag/zoom frame
  const renderCroppedAvatarFile = () =>
    new Promise((resolve, reject) => {
      if (!loadedImage) {
        reject(new Error('No image loaded'));
        return;
      }

      const canvas = document.createElement('canvas');
      const size = 500;
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      // Fill canvas background so transparent PNGs or dragged edges never export as harsh black
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, size, size);

      let w = size;
      let h = size;
      if (loadedImage.width > loadedImage.height) {
        w = size * (loadedImage.width / loadedImage.height);
      } else {
        h = size * (loadedImage.height / loadedImage.width);
      }

      const scaledW = w * cropZoom;
      const scaledH = h * cropZoom;
      const cx = (size - scaledW) / 2;
      const cy = (size - scaledH) / 2;

      const scaleRatio = size / 192;
      const px = cropX * scaleRatio;
      const py = cropY * scaleRatio;

      ctx.drawImage(loadedImage, cx + px, cy + py, scaledW, scaledH);

      canvas.toBlob(
        (blob) => {
          if (!blob) {
            reject(new Error('Failed to process cropped avatar image.'));
            return;
          }
          resolve(
            new File([blob], 'avatar.jpg', {
              type: 'image/jpeg',
              lastModified: Date.now()
            })
          );
        },
        'image/jpeg',
        0.95
      );
    });

  const handleAvatarUpload = async (e) => {
    e.preventDefault();
    if (!loadedImage) {
      setAvatarError('Please select an image file first.');
      return;
    }

    setUploadingAvatar(true);
    setAvatarError('');

    try {
      const processedFile = await renderCroppedAvatarFile();
      const formData = new FormData();
      formData.append('avatar', processedFile);

      const res = await axios.put('/api/auth/profile-pic', formData, {
        headers: {
          'Content-Type': 'multipart/form-data'
        }
      });
      if (res.data.success) {
        updateUserProfilePic(res.data.profile_pic);
        if (rawImageSrc) {
          URL.revokeObjectURL(rawImageSrc);
          setRawImageSrc('');
        }
        setLoadedImage(null);
        setImageDimensions({ width: 0, height: 0 });
        setCropZoom(1);
        setCropX(0);
        setCropY(0);
        const fileInput = document.getElementById('avatar-input-file');
        if (fileInput) fileInput.value = '';
      }
    } catch (err) {
      setAvatarError(err.response?.data?.message || err.message || 'Avatar upload failed.');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const navItems = useMemo(() => {
    const items = [
      {
        name: 'Dashboard',
        path: '/',
        icon: LayoutDashboard,
        roles: ['SuperAdmin', 'Teacher', 'Student']
      }
    ];

    // Add dynamic classes
    classesList.forEach(cls => {
      items.push({
        name: `Class ${cls}`,
        path: `/class/${cls}`,
        icon: Users,
        roles: ['SuperAdmin', 'Teacher']
      });
    });

    // Add student class route only when bound to a student profile class
    if (user?.studentProfile?.class_level) {
      items.push({
        name: 'My Class',
        path: `/class/${user.studentProfile.class_level}`,
        icon: Users,
        roles: ['Student']
      });
    }

    // Add the rest
    items.push(
      {
        name: 'Special Batches',
        path: '/special-batches',
        icon: Zap,
        roles: ['SuperAdmin', 'Teacher']
      },
      {
        name: 'Class Timetable',
        path: '/timetable',
        icon: Calendar,
        roles: ['SuperAdmin', 'Teacher']
      },
      {
        name: 'Tuition Fees',
        path: '/fees',
        icon: CreditCard,
        roles: ['SuperAdmin', 'Teacher', 'Student']
      },
      {
        name: 'LMS Center',
        path: '/lms',
        icon: BookOpen,
        roles: ['SuperAdmin', 'Teacher', 'Student']
      },
      {
        name: user?.role === 'Student' ? 'Gate Logs' : 'Gate Scanner',
        path: '/biometric-gate',
        icon: Fingerprint,
        roles: ['SuperAdmin', 'Teacher', 'Student']
      },
      {
        name: 'Class Chats',
        path: '/chats',
        icon: MessageSquare,
        roles: ['SuperAdmin', 'Teacher', 'Student']
      },
      {
        name: 'Provision Users',
        path: '/register',
        icon: UserPlus,
        roles: ['SuperAdmin', 'Teacher']
      },
      {
        name: 'Automations',
        path: '/automations',
        icon: Settings,
        roles: ['SuperAdmin']
      }
    );

    return items;
  }, [classesList, user]);

  const effectiveRole = isPlatformAdmin && activeInstitutionId ? 'SuperAdmin' : user?.role;
  const instLogoUrl = institution?.logo_url ? resolveAssetUrl(institution.logo_url) : null;
  const instName = institution?.name || 'EduStride';
  const instTagline = institution?.tagline || 'ERP & LMS Suite';

  const filteredItems = useMemo(() => {
    return navItems.filter(item => item.roles.includes(effectiveRole));
  }, [navItems, effectiveRole]);

  const toggleSidebar = () => setIsOpen(!isOpen);

  return (
    <>
      {/* Sidebar Container */}
      <aside className={`
        fixed inset-y-0 left-0 z-40 w-64 max-w-[85vw] lg:max-w-none lg:static lg:block
        glass-panel border-r border-dark-800 flex flex-col justify-between
        transform ${isOpen ? 'translate-x-0' : '-translate-x-full'} lg:transform-none
        transition-transform duration-300 ease-in-out
      `}>
        {/* Header */}
        <div className="flex flex-col flex-1 overflow-hidden min-h-0">
          <div className="h-20 flex items-center px-6 border-b border-dark-800/80 gap-3 shrink-0">
            {instLogoUrl ? (
              <img src={instLogoUrl} alt={instName} className="w-10 h-10 border border-primary-500/35 rounded-xl bg-dark-900/40 object-cover shrink-0 glow-indigo" />
            ) : (
              <Logo className="border border-primary-500/35 rounded-xl bg-dark-900/40 glow-indigo shrink-0" size={40} />
            )}
            <div className="min-w-0">
              <h1 className="text-base font-bold tracking-tight text-white font-outfit truncate">{instName}</h1>
              <span className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold font-outfit block truncate">{instTagline}</span>
            </div>
          </div>

          {isPlatformAdmin && (
            <div className="px-3.5 pt-3">
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  exitInstitution();
                  navigate('/platform');
                }}
                className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-primary-600/15 hover:bg-primary-600/25 border border-primary-500/30 text-primary-300 text-xs font-bold transition cursor-pointer"
              >
                <ShieldCheck size={14} />
                <span>Platform Console</span>
              </button>
            </div>
          )}

          {/* Navigation Links */}
          <nav className="p-3.5 space-y-1 overflow-y-auto flex-1 overscroll-contain">
            {filteredItems.map((item) => (
              <NavLink
                key={item.name}
                to={item.path}
                onClick={() => setIsOpen(false)}
                className={({ isActive }) => `
                  group relative flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all duration-200
                  ${isActive 
                    ? 'bg-gradient-to-r from-primary-600/15 to-indigo-600/5 text-white font-semibold shadow-sm shadow-primary-500/10 border-l-4 border-primary-500' 
                    : 'text-slate-400 hover:bg-dark-900/70 hover:text-slate-100 border-l-4 border-transparent hover:border-primary-500/45'}
                `}
              >
                {({ isActive }) => (
                  <>
                    <item.icon size={17} className={`transition-all duration-200 group-hover:scale-110 ${isActive ? 'text-primary-400' : 'text-slate-500 group-hover:text-primary-400'}`} />
                    <span>{item.name}</span>
                    {isActive && (
                      <span className="ml-auto w-1.5 h-1.5 rounded-full bg-primary-400 shadow-[0_0_8px_rgba(99,102,241,0.8)]"></span>
                    )}
                  </>
                )}
              </NavLink>
            ))}
          </nav>
        </div>

        {/* User profile footer */}
        <div className="p-3.5 border-t border-dark-800/80 bg-dark-950/40 shrink-0">
          <div className="mb-2.5">
            <ThemeToggle variant="pill" />
          </div>
          <div 
            onClick={() => setShowProfileModal(true)}
            className="flex items-center gap-3 mb-2.5 px-2 cursor-pointer hover:bg-dark-900/50 py-1.5 rounded-xl transition duration-150 group"
          >
            {user?.profile_pic ? (
              <img 
                src={resolveAssetUrl(user.profile_pic)} 
                alt="Avatar" 
                className="w-9 h-9 rounded-xl object-cover border border-primary-500/20 group-hover:border-primary-500/45 shadow transition duration-150"
              />
            ) : (
              <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-primary-600 to-indigo-400 flex items-center justify-center font-bold text-white shadow group-hover:from-primary-500 group-hover:to-indigo-350 transition duration-150">
                {(user?.email?.[0] || 'U').toUpperCase()}
              </div>
            )}
            <div className="overflow-hidden flex-1">
              <p className="text-sm font-semibold text-white truncate group-hover:text-primary-300 transition duration-150">{user?.email}</p>
              <span className="text-[10px] font-semibold text-primary-400 bg-primary-950/60 px-2 py-0.5 rounded-full border border-primary-800/30">
                {user?.role}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-sm font-medium text-rose-400 hover:bg-rose-500/10 hover:text-rose-300 transition duration-150 border border-transparent hover:border-rose-950/20"
          >
            <LogOut size={16} />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Overlay when sidebar open on mobile */}
      {isOpen && (
        <div 
          onClick={toggleSidebar}
          className="lg:hidden fixed inset-0 z-30 bg-black/60 backdrop-blur-sm"
        />
      )}

      {/* --- PROFILE SETTINGS MODAL --- */}
      {showProfileModal && (
        <div role="dialog" aria-modal="true" aria-label="My Profile Settings" className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm px-4">
          <div className="glass-panel w-full max-w-md max-h-[85dvh] flex flex-col overflow-hidden rounded-2xl border border-dark-800 shadow-2xl relative animate-scaleUp">
            <div className="p-4 sm:p-6 border-b border-dark-800 flex justify-between items-center shrink-0">
              <h3 className="text-base font-bold text-white font-outfit">My Profile Settings</h3>
              <button type="button" aria-label="Close modal" onClick={handleCloseModal} className="text-slate-500 hover:text-white transition">
                <X size={20} />
              </button>
            </div>

            <div className="p-4 sm:p-6 space-y-6 overflow-y-auto flex-1 overscroll-contain">
              {/* Profile Avatar Display */}
              <div className="flex flex-col items-center gap-4 text-center">
                <div className="relative group">
                  {user?.profile_pic ? (
                    <img 
                      src={resolveAssetUrl(user.profile_pic)} 
                      alt="Profile Large" 
                      className="w-24 h-24 rounded-2xl object-cover border-2 border-primary-500/30 shadow-lg"
                    />
                  ) : (
                    <div className="w-24 h-24 rounded-2xl bg-gradient-to-tr from-primary-600 to-indigo-400 flex items-center justify-center font-bold text-white text-4xl shadow-lg">
                      {(user?.email?.[0] || 'U').toUpperCase()}
                    </div>
                  )}
                </div>
                <div>
                  <h4 className="text-base font-bold text-white font-outfit">{getDisplayName(user) || user?.role || 'EduStride Member'}</h4>
                  <span className="text-xs text-primary-400 font-semibold">{user?.role || 'EduStride Member'} Account</span>
                </div>
              </div>

              {/* Upload Form */}
              <form onSubmit={handleAvatarUpload} className="space-y-4 pt-4 border-t border-dark-800/80">
                <h5 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Update Profile Picture</h5>
                {avatarError && (
                  <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs">
                    {avatarError}
                  </div>
                )}
                <div className="flex flex-col gap-4">
                  <input
                    id="avatar-input-file"
                    type="file"
                    accept="image/*"
                    onChange={handleAvatarChange}
                    className="w-full text-slate-500 text-xs file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:bg-dark-900 file:text-slate-350 file:hover:bg-dark-850 file:cursor-pointer outline-none transition"
                  />

                  {/* Interactive Position Offset repositioner */}
                  {rawImageSrc && (
                    <div className="flex flex-col items-center gap-3 py-3 bg-dark-950/40 rounded-2xl border border-dark-800/80 p-4">
                      <span className="text-[10px] text-slate-400 font-medium tracking-wide">Drag to adjust crop center, slider to zoom</span>
                      
                      <div 
                        className="w-48 h-48 rounded-full overflow-hidden border-2 border-primary-500/40 relative cursor-move bg-dark-950 shadow-inner select-none touch-none active:border-primary-500/80 transition-colors"
                        onMouseDown={handleDragStart}
                        onMouseMove={handleDragMove}
                        onMouseUp={handleDragEnd}
                        onMouseLeave={handleDragEnd}
                        onTouchStart={handleTouchStart}
                        onTouchMove={handleTouchMove}
                        onTouchEnd={handleDragEnd}
                      >
                        <img
                          src={rawImageSrc}
                          alt="Crop Preview"
                          draggable="false"
                          className="absolute max-w-none origin-center pointer-events-none select-none"
                          style={{
                            width: imageDimensions.width || '100%',
                            height: imageDimensions.height || '100%',
                            left: '50%',
                            top: '50%',
                            transform: `translate(calc(-50% + ${cropX}px), calc(-50% + ${cropY}px)) scale(${cropZoom})`,
                          }}
                        />
                        {/* Circular crop boundary overlay and dimming shadow */}
                        <div className="absolute inset-0 rounded-full border border-white/10 pointer-events-none shadow-[0_0_0_9999px_rgba(27,28,49,0.7)]" />
                      </div>
                      
                      {/* Zoom Slider Control */}
                      <div className="w-full flex items-center gap-3 px-1 mt-1">
                        <span className="text-[9px] text-slate-500 font-extrabold uppercase tracking-widest">Zoom</span>
                        <input 
                          type="range"
                          min="1"
                          max="3"
                          step="0.02"
                          value={cropZoom}
                          onChange={(e) => setCropZoom(parseFloat(e.target.value))}
                          className="flex-1 accent-primary-500 h-1 bg-dark-900 rounded-lg appearance-none cursor-pointer"
                        />
                        <span className="text-[10px] font-bold text-primary-400 w-9 text-right font-mono">{Math.round(cropZoom * 100)}%</span>
                      </div>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={uploadingAvatar || !loadedImage}
                    className="w-full py-2.5 rounded-xl bg-primary-600 hover:bg-primary-500 disabled:opacity-40 disabled:hover:bg-primary-600 text-white font-semibold text-xs transition duration-150 flex items-center justify-center gap-1.5 shadow-md shadow-primary-500/10 cursor-pointer"
                  >
                    {uploadingAvatar ? 'Uploading...' : 'Save New Avatar'}
                  </button>
                </div>
              </form>

              {/* Light / Dark Appearance Mode Switcher */}
              <div className="pt-4 border-t border-dark-800/80 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h5 className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">Display Appearance</h5>
                  <span className="text-[10px] text-slate-500 font-medium">Instant switch</span>
                </div>
                <ThemeToggle variant="pill" />
              </div>

              {/* Color Scheme Picker */}
              <div className="pt-4 border-t border-dark-800/80 space-y-3">
                <div className="flex items-center gap-2 text-slate-400">
                  <Palette size={14} className="text-primary-500" />
                  <h5 className="text-[10px] font-extrabold uppercase tracking-wider">Customize Theme Accent</h5>
                </div>
                <div className="grid grid-cols-3 gap-2 select-none">
                  {Object.keys(themes).map((themeKey) => {
                    const themeObj = themes[themeKey];
                    const isSelected = activeTheme === themeKey;
                    const colorCircleClass = themeKey === 'indigo'
                      ? 'bg-[#6366f1]'
                      : themeKey === 'emerald'
                        ? 'bg-[#10b981]'
                        : themeKey === 'amber'
                          ? 'bg-[#f59e0b]'
                          : themeKey === 'rose'
                            ? 'bg-[#f43f5e]'
                            : themeKey === 'violet'
                              ? 'bg-[#8b5cf6]'
                              : 'bg-[#06b6d4]'; // cyan
                    return (
                      <button
                        key={themeKey}
                        type="button"
                        onClick={() => handleThemeChange(themeKey)}
                        className={`flex items-center justify-between p-2 rounded-xl bg-dark-900/40 hover:bg-dark-900 border text-left transition ${
                          isSelected 
                            ? 'border-primary-500 shadow-md ring-1 ring-primary-500' 
                            : 'border-dark-850 hover:border-dark-800'
                        }`}
                      >
                        <span className="text-[10px] font-semibold text-white truncate pr-1">
                          {themeObj.name.split(' ')[1] || themeObj.name}
                        </span>
                        <span className={`w-3 h-3 rounded-full shrink-0 border border-white/10 ${colorCircleClass}`} />
                      </button>
                    );
                  })}
                </div>

                {/* Inherit Default System Theme button */}
                <button
                  type="button"
                  onClick={() => handleThemeChange(null)}
                  className={`w-full flex items-center justify-between p-2.5 rounded-xl bg-dark-900/40 hover:bg-dark-900 border text-left transition select-none ${
                    activeTheme === null || activeTheme === undefined
                      ? 'border-primary-500 shadow-md ring-1 ring-primary-500'
                      : 'border-dark-850 hover:border-dark-800'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <Settings size={14} className="text-slate-400" />
                    <span className="text-[10px] font-semibold text-white">Inherit System Default Accent</span>
                  </div>
                  <span className="text-[9px] font-bold text-primary-400 font-mono capitalize">
                    ({systemDefaultTheme})
                  </span>
                </button>
              </div>

              {/* Admin/Teacher System Default Accent Option */}
              {isCampusStaff && (
                <div className="pt-4 border-t border-dark-800/80 space-y-3">
                  <div className="flex items-center gap-2 text-slate-400">
                    <Palette size={14} className="text-amber-500" />
                    <h5 className="text-[10px] font-extrabold uppercase tracking-wider">Set System Default Accent</h5>
                  </div>
                  <p className="text-[10px] text-slate-500 leading-normal">
                    Set the global default color scheme for new accounts and visitors.
                  </p>
                  <div className="grid grid-cols-3 gap-2 select-none">
                    {Object.keys(themes).map((themeKey) => {
                      const themeObj = themes[themeKey];
                      const isSystemDefault = systemDefaultTheme === themeKey;
                      const colorCircleClass = themeKey === 'indigo'
                        ? 'bg-[#6366f1]'
                        : themeKey === 'emerald'
                          ? 'bg-[#10b981]'
                          : themeKey === 'amber'
                            ? 'bg-[#f59e0b]'
                            : themeKey === 'rose'
                              ? 'bg-[#f43f5e]'
                              : themeKey === 'violet'
                                ? 'bg-[#8b5cf6]'
                                : 'bg-[#06b6d4]'; // cyan
                      return (
                        <button
                          key={`sys-${themeKey}`}
                          type="button"
                          onClick={() => handleSystemThemeChange(themeKey)}
                          className={`flex items-center justify-between p-2 rounded-xl bg-dark-900/40 hover:bg-dark-900 border text-left transition ${
                            isSystemDefault 
                              ? 'border-amber-500 shadow-md ring-1 ring-amber-500' 
                              : 'border-dark-850 hover:border-dark-800'
                          }`}
                        >
                          <span className="text-[10px] font-semibold text-white truncate pr-1">
                            {themeObj.name.split(' ')[1] || themeObj.name}
                          </span>
                          <span className={`w-3 h-3 rounded-full shrink-0 border border-white/10 ${colorCircleClass}`} />
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Institution Branding & Profile (SuperAdmin / PlatformAdmin) */}
              {isCampusAdmin && institution && (
                <form onSubmit={handleSaveInstitution} className="pt-4 border-t border-dark-800/80 space-y-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-slate-400">
                      <Building2 size={14} className="text-primary-400" />
                      <h5 className="text-[10px] font-extrabold uppercase tracking-wider">Institution Branding</h5>
                    </div>
                    <span className="font-mono text-[10px] font-bold text-primary-400">{institution.code}</span>
                  </div>
                  {instMsg.text && (
                    <div className={`p-2 rounded-lg text-[11px] font-semibold border ${
                      instMsg.type === 'error'
                        ? 'bg-rose-500/10 border-rose-500/20 text-rose-300'
                        : 'bg-emerald-500/10 border-emerald-500/20 text-emerald-300'
                    }`}>
                      {instMsg.text}
                    </div>
                  )}
                  <div className="flex items-center gap-3 p-2.5 rounded-xl bg-dark-900/40 border border-dark-850">
                    {instLogoUrl ? (
                      <img src={instLogoUrl} alt={instName} className="w-10 h-10 rounded-lg object-cover border border-white/10" />
                    ) : (
                      <Logo size={36} className="rounded-lg" />
                    )}
                    <div className="flex-1 min-w-0">
                      <p className="text-[11px] font-semibold text-white truncate">{instName}</p>
                      <p className="text-[10px] text-slate-500">PNG / JPG / WebP (max 5 MB)</p>
                    </div>
                    <label className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-dark-950 border border-dark-700 hover:border-primary-500/40 text-[10px] font-bold text-white cursor-pointer">
                      <Upload size={11} />
                      <span>{uploadingInstLogo ? '...' : 'Logo'}</span>
                      <input type="file" accept="image/*" className="hidden" disabled={uploadingInstLogo} onChange={handleUploadInstitutionLogo} />
                    </label>
                  </div>
                  <div className="grid grid-cols-1 gap-2">
                    <input
                      value={instForm.name}
                      onChange={(e) => setInstForm({ ...instForm, name: e.target.value })}
                      placeholder="Institution Name"
                      required
                      className="w-full px-3 py-2 rounded-lg bg-dark-900 border border-dark-850 text-white outline-none focus:border-primary-500"
                    />
                    <input
                      value={instForm.tagline}
                      onChange={(e) => setInstForm({ ...instForm, tagline: e.target.value })}
                      placeholder="Portal Tagline"
                      className="w-full px-3 py-2 rounded-lg bg-dark-900 border border-dark-850 text-white outline-none focus:border-primary-500"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        value={instForm.contact_email}
                        onChange={(e) => setInstForm({ ...instForm, contact_email: e.target.value })}
                        placeholder="Contact Email"
                        className="w-full px-3 py-2 rounded-lg bg-dark-900 border border-dark-850 text-white outline-none focus:border-primary-500"
                      />
                      <input
                        value={instForm.contact_phone}
                        onChange={(e) => setInstForm({ ...instForm, contact_phone: e.target.value })}
                        placeholder="Contact Phone"
                        className="w-full px-3 py-2 rounded-lg bg-dark-900 border border-dark-850 text-white outline-none focus:border-primary-500"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={savingInst}
                    className="w-full py-2 rounded-xl bg-primary-600 hover:bg-primary-500 disabled:opacity-50 text-white font-bold text-[11px] transition cursor-pointer"
                  >
                    {savingInst ? 'Saving Branding...' : 'Save Institution Profile'}
                  </button>
                </form>
              )}

              {/* Details List */}
              <div className="pt-4 border-t border-dark-800/80 space-y-3 text-xs">
                <h5 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">Account Meta Details</h5>
                {institution && (
                  <div className="flex justify-between p-2.5 rounded-lg bg-dark-900/40 border border-dark-850">
                    <span className="text-slate-500">Institution</span>
                    <span className="text-white font-medium text-right">{institution.name} <span className="font-mono text-primary-400 text-[10px]">({institution.code})</span></span>
                  </div>
                )}
                <div className="flex justify-between p-2.5 rounded-lg bg-dark-900/40 border border-dark-850">
                  <span className="text-slate-500">Email Address</span>
                  <span className="text-white font-medium">{user?.email}</span>
                </div>
                {user?.role === 'Student' && user?.studentProfile && typeof user.studentProfile === 'object' && (
                  <>
                    <div className="flex justify-between p-2.5 rounded-lg bg-dark-900/40 border border-dark-850">
                      <span className="text-slate-500">Class Level</span>
                      <span className="text-white font-medium">Class {user.studentProfile.class_level || 'N/A'}</span>
                    </div>
                    <div className="flex justify-between p-2.5 rounded-lg bg-dark-900/40 border border-dark-850">
                      <span className="text-slate-500">Roll Number</span>
                      <span className="text-white font-medium font-mono">{user.studentProfile.roll_number || 'N/A'}</span>
                    </div>
                  </>
                )}
              </div>

              {/* Change Password Section */}
              <div className="pt-4 border-t border-dark-800/80 space-y-3">
                <button
                  type="button"
                  onClick={() => {
                    setShowPasswordSection(!showPasswordSection);
                    setPasswordError('');
                    setPasswordSuccess('');
                  }}
                  className="w-full flex justify-between items-center py-2.5 px-3 rounded-xl bg-dark-900/40 hover:bg-dark-900 border border-dark-850 hover:border-dark-800 text-xs font-semibold text-slate-300 transition duration-150 group cursor-pointer"
                >
                  <div className="flex items-center gap-2">
                    <span className="text-slate-500 group-hover:text-primary-400 transition">🔒</span>
                    <span>Change Account Password</span>
                  </div>
                  <span className="text-slate-500 text-[10px] transition-transform duration-200" style={{ transform: showPasswordSection ? 'rotate(90deg)' : 'none' }}>
                    ▶
                  </span>
                </button>

                {showPasswordSection && (
                  <form onSubmit={handlePasswordChangeSubmit} className="space-y-4 pt-2 px-1">
                    {passwordError && (
                      <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs font-medium">
                        {passwordError}
                      </div>
                    )}
                    {passwordSuccess && (
                      <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-xs font-medium">
                        {passwordSuccess}
                      </div>
                    )}

                    <div className="space-y-3 text-xs">
                      <div>
                        <label className="block text-slate-400 font-semibold mb-1.5 uppercase tracking-wider text-[10px]">Current Password</label>
                        <input
                          type="password"
                          required
                          value={currentPassword}
                          onChange={(e) => { setCurrentPassword(e.target.value); setPasswordError(''); }}
                          className="w-full px-3.5 py-2.5 rounded-lg bg-dark-900 border border-dark-850 text-white outline-none focus:border-primary-500 transition"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-400 font-semibold mb-1.5 uppercase tracking-wider text-[10px]">New Password (min 6 chars)</label>
                        <input
                          type="password"
                          required
                          value={newPassword}
                          onChange={(e) => { setNewPassword(e.target.value); setPasswordError(''); }}
                          className="w-full px-3.5 py-2.5 rounded-lg bg-dark-900 border border-dark-850 text-white outline-none focus:border-primary-500 transition"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-400 font-semibold mb-1.5 uppercase tracking-wider text-[10px]">Confirm New Password</label>
                        <input
                          type="password"
                          required
                          value={confirmPassword}
                          onChange={(e) => { setConfirmPassword(e.target.value); setPasswordError(''); }}
                          className="w-full px-3.5 py-2.5 rounded-lg bg-dark-900 border border-dark-850 text-white outline-none focus:border-primary-500 transition"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={changingPassword || !currentPassword || !newPassword || !confirmPassword}
                        className="w-full py-2.5 mt-2 rounded-xl bg-primary-600 hover:bg-primary-500 disabled:opacity-40 disabled:hover:bg-primary-600 text-white font-semibold text-xs transition duration-150 flex items-center justify-center gap-1.5 shadow-md shadow-primary-500/10 cursor-pointer"
                      >
                        {changingPassword ? 'Updating...' : 'Update Password'}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default Sidebar;
