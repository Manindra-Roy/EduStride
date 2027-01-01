import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import { useAuth } from '../context/AuthContext';
import Logo from '../components/Logo';
import ThemeToggle from '../components/ThemeToggle';
import Footer from '../components/Footer';
import { resolveAssetUrl } from '../utils/url';
import { useEscapeKey } from '../utils/useEscapeKey';
import {
  Building2,
  Plus,
  Search,
  LogOut,
  Users,
  GraduationCap,
  Fingerprint,
  Zap,
  ShieldCheck,
  ExternalLink,
  Pencil,
  KeyRound,
  Trash2,
  PauseCircle,
  PlayCircle,
  X,
  Upload
} from 'lucide-react';

const THEME_OPTIONS = ['indigo', 'emerald', 'amber', 'rose', 'violet', 'cyan'];
const PLAN_OPTIONS = ['Free', 'Pro', 'Enterprise'];

const EMPTY_CREATE_FORM = {
  code: '',
  name: '',
  tagline: 'Institutional Intranet Portal',
  theme_color: 'indigo',
  plan: 'Pro',
  fee_billing_mode: 'prepaid',
  student_calls_enabled: true,
  contact_email: '',
  contact_phone: '',
  address: '',
  max_students: 500,
  max_teachers: 50,
  max_devices: 5,
  max_batches: 20,
  admin_email: '',
  admin_password: '',
  starter_classes: 'IX, X, XI, XII'
};

const parseLimit = (val, fallback, min = 0) => {
  if (val === '' || val === null || val === undefined) return fallback;
  const n = Number(val);
  return Number.isFinite(n) ? Math.max(min, Math.floor(n)) : fallback;
};

const PlatformAdmin = () => {
  const { user, logout, enterInstitution, activeInstitutionId, exitInstitution } = useAuth();
  const navigate = useNavigate();

  const enteringCampusRef = useRef(false);
  const initialActiveInstRef = useRef(activeInstitutionId);

  useEffect(() => {
    if (initialActiveInstRef.current && !enteringCampusRef.current) {
      initialActiveInstRef.current = null;
      exitInstitution();
    }
  }, [exitInstitution]);

  const [overview, setOverview] = useState(null);
  const [institutions, setInstitutions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [banner, setBanner] = useState({ type: '', text: '' });

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createForm, setCreateForm] = useState(EMPTY_CREATE_FORM);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');

  const [editingInst, setEditingInst] = useState(null);
  const [editForm, setEditForm] = useState(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState('');
  const [uploadingLogo, setUploadingLogo] = useState(false);

  const [resetTarget, setResetTarget] = useState(null);
  const [newAdminPassword, setNewAdminPassword] = useState('');
  const [resettingPwd, setResettingPwd] = useState(false);
  const [resetError, setResetError] = useState('');

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteConfirmCode, setDeleteConfirmCode] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  const closeAllModals = useCallback(() => {
    setShowCreateModal(false);
    setEditingInst(null);
    setResetTarget(null);
    setDeleteTarget(null);
  }, []);

  useEscapeKey(showCreateModal || Boolean(editingInst) || Boolean(resetTarget) || Boolean(deleteTarget), closeAllModals);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [ovRes, instRes] = await Promise.all([
        axios.get('/api/platform/overview', { skipDedup: true }),
        axios.get('/api/platform/institutions', { skipDedup: true })
      ]);
      if (ovRes.data?.success) setOverview(ovRes.data.data);
      if (instRes.data?.success) setInstitutions(instRes.data.data || []);
    } catch (err) {
      setBanner({ type: 'error', text: err.response?.data?.message || 'Failed to load platform data.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const filteredInstitutions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return institutions.filter((inst) => {
      if (statusFilter !== 'ALL' && inst.status !== statusFilter) return false;
      if (!q) return true;
      return (
        inst.name?.toLowerCase().includes(q) ||
        inst.code?.toLowerCase().includes(q) ||
        inst.superAdminEmail?.toLowerCase().includes(q) ||
        inst.plan?.toLowerCase().includes(q)
      );
    });
  }, [institutions, search, statusFilter]);

  const handleEnterCampus = (inst) => {
    enteringCampusRef.current = true;
    enterInstitution(inst);
    navigate('/');
  };

  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    setCreateError('');
    setCreating(true);
    try {
      const starterClasses = createForm.starter_classes
        .split(',')
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean);

      const res = await axios.post('/api/platform/institutions', {
        code: createForm.code.trim().toUpperCase(),
        name: createForm.name.trim(),
        tagline: createForm.tagline.trim(),
        theme_color: createForm.theme_color,
        plan: createForm.plan,
        contact_email: createForm.contact_email.trim(),
        contact_phone: createForm.contact_phone.trim(),
        address: createForm.address.trim(),
        limits: {
          max_students: parseLimit(createForm.max_students, 500, 1),
          max_teachers: parseLimit(createForm.max_teachers, 50, 1),
          max_devices: parseLimit(createForm.max_devices, 5, 0),
          max_batches: parseLimit(createForm.max_batches, 20, 0)
        },
        settings: {
          fee_billing_mode: createForm.fee_billing_mode,
          student_calls_enabled: Boolean(createForm.student_calls_enabled)
        },
        admin_email: createForm.admin_email.trim(),
        admin_password: createForm.admin_password,
        starter_classes: starterClasses
      });

      if (res.data?.success) {
        setShowCreateModal(false);
        setCreateForm(EMPTY_CREATE_FORM);
        setBanner({ type: 'success', text: res.data.message || 'Institution provisioned successfully.' });
        fetchData();
      }
    } catch (err) {
      setCreateError(err.response?.data?.message || 'Failed to provision institution.');
    } finally {
      setCreating(false);
    }
  };

  const openEditModal = (inst) => {
    setEditingInst(inst);
    setEditError('');
    setEditForm({
      name: inst.name || '',
      tagline: inst.tagline || 'Institutional Intranet Portal',
      theme_color: inst.theme_color || 'indigo',
      contact_email: inst.contact_email || '',
      contact_phone: inst.contact_phone || '',
      address: inst.address || '',
      plan: inst.plan || 'Pro',
      status: inst.status || 'Active',
      max_students: inst.limits?.max_students ?? 500,
      max_teachers: inst.limits?.max_teachers ?? 50,
      max_devices: inst.limits?.max_devices ?? 5,
      max_batches: inst.limits?.max_batches ?? 20,
      fee_billing_mode: inst.settings?.fee_billing_mode || 'prepaid',
      student_calls_enabled: inst.settings?.student_calls_enabled !== false
    });
  };

  const handleEditSubmit = async (e) => {
    e.preventDefault();
    if (!editingInst || !editForm) return;
    setEditError('');
    setSavingEdit(true);
    try {
      const res = await axios.put(`/api/platform/institutions/${editingInst.id}`, {
        name: editForm.name.trim(),
        tagline: editForm.tagline.trim(),
        theme_color: editForm.theme_color,
        contact_email: editForm.contact_email.trim(),
        contact_phone: editForm.contact_phone.trim(),
        address: editForm.address.trim(),
        plan: editForm.plan,
        status: editForm.status,
        limits: {
          max_students: parseLimit(editForm.max_students, editingInst.limits?.max_students ?? 500, 1),
          max_teachers: parseLimit(editForm.max_teachers, editingInst.limits?.max_teachers ?? 50, 1),
          max_devices: parseLimit(editForm.max_devices, editingInst.limits?.max_devices ?? 5, 0),
          max_batches: parseLimit(editForm.max_batches, editingInst.limits?.max_batches ?? 20, 0)
        },
        settings: {
          fee_billing_mode: editForm.fee_billing_mode,
          student_calls_enabled: Boolean(editForm.student_calls_enabled)
        }
      });
      if (res.data?.success) {
        setEditingInst(null);
        setBanner({ type: 'success', text: `Updated ${editForm.name}.` });
        fetchData();
      }
    } catch (err) {
      setEditError(err.response?.data?.message || 'Failed to update institution.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleLogoUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file || !editingInst) return;
    setUploadingLogo(true);
    setEditError('');
    try {
      const fd = new FormData();
      fd.append('logo', file);
      const res = await axios.post(`/api/platform/institutions/${editingInst.id}/logo`, fd, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      if (res.data?.success) {
        setEditingInst(prev => (prev ? { ...prev, logo_url: res.data.logo_url } : prev));
        setBanner({ type: 'success', text: 'Institution logo updated.' });
        fetchData();
      }
    } catch (err) {
      setEditError(err.response?.data?.message || 'Logo upload failed.');
    } finally {
      setUploadingLogo(false);
      e.target.value = '';
    }
  };

  const handleToggleStatus = async (inst) => {
    const nextStatus = inst.status === 'Active' ? 'Suspended' : 'Active';
    try {
      const res = await axios.put(`/api/platform/institutions/${inst.id}`, { status: nextStatus });
      if (res.data?.success) {
        setBanner({
          type: 'success',
          text: `${inst.name} is now ${nextStatus}.`
        });
        fetchData();
      }
    } catch (err) {
      setBanner({ type: 'error', text: err.response?.data?.message || 'Failed to change status.' });
    }
  };

  const handleResetPasswordSubmit = async (e) => {
    e.preventDefault();
    if (!resetTarget) return;
    setResetError('');
    setResettingPwd(true);
    try {
      const res = await axios.post(`/api/platform/institutions/${resetTarget.id}/reset-admin-password`, {
        new_password: newAdminPassword
      });
      if (res.data?.success) {
        setResetTarget(null);
        setNewAdminPassword('');
        setBanner({ type: 'success', text: res.data.message || 'SuperAdmin password reset.' });
      }
    } catch (err) {
      setResetError(err.response?.data?.message || 'Password reset failed.');
    } finally {
      setResettingPwd(false);
    }
  };

  const handleDeleteSubmit = async (e) => {
    e.preventDefault();
    if (!deleteTarget) return;
    setDeleteError('');
    setDeleting(true);
    try {
      const res = await axios.delete(`/api/platform/institutions/${deleteTarget.id}`, {
        data: { confirm_code: deleteConfirmCode.trim().toUpperCase() }
      });
      if (res.data?.success) {
        if (String(activeInstitutionId) === String(deleteTarget.id)) {
          exitInstitution();
        }
        setDeleteTarget(null);
        setDeleteConfirmCode('');
        setBanner({ type: 'success', text: res.data.message || 'Institution deleted.' });
        fetchData();
      }
    } catch (err) {
      setDeleteError(err.response?.data?.message || 'Deletion failed.');
    } finally {
      setDeleting(false);
    }
  };

  const statCards = [
    { label: 'Institutions', value: overview?.totalInstitutions ?? 0, sub: `${overview?.activeInstitutions ?? 0} active • ${overview?.suspendedInstitutions ?? 0} suspended`, icon: Building2, color: 'text-primary-400 bg-primary-500/10 border-primary-500/20' },
    { label: 'Active Students', value: overview?.totalStudents ?? 0, sub: 'Across all campuses', icon: GraduationCap, color: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20' },
    { label: 'Teachers', value: overview?.totalTeachers ?? 0, sub: 'Provisioned faculty', icon: Users, color: 'text-amber-400 bg-amber-500/10 border-amber-500/20' },
    { label: 'Gate Devices', value: overview?.totalDevices ?? 0, sub: `${overview?.totalBatches ?? 0} special batches`, icon: Fingerprint, color: 'text-cyan-400 bg-cyan-500/10 border-cyan-500/20' }
  ];

  return (
    <div className="min-h-[100dvh] bg-dark-950 text-slate-100 bg-grid-pattern flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-dark-800/80 bg-dark-900/80 backdrop-blur-xl">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Logo size={36} className="border border-primary-500/30 rounded-xl bg-dark-950/60 shrink-0" />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-base sm:text-lg font-black text-white font-outfit truncate">EduStride Platform</h1>
                <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-primary-500/15 border border-primary-500/30 text-[10px] font-bold uppercase tracking-wider text-primary-300">
                  <ShieldCheck size={11} /> Owner Console
                </span>
              </div>
              <p className="text-[10px] text-slate-400 truncate">{user?.email}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <ThemeToggle variant="icon" />
            <button
              type="button"
              onClick={() => {
                setCreateError('');
                setShowCreateModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-primary-600 hover:bg-primary-500 text-white text-xs font-bold transition shadow-md shadow-primary-500/20 cursor-pointer"
            >
              <Plus size={15} />
              <span className="hidden sm:inline">New Institution</span>
            </button>
            <button
              type="button"
              onClick={() => {
                logout();
                navigate('/login');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-dark-950 border border-dark-800 hover:border-rose-500/40 text-slate-300 hover:text-rose-400 text-xs font-semibold transition cursor-pointer"
              title="Sign Out"
            >
              <LogOut size={15} />
              <span className="hidden md:inline">Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {banner.text && (
          <div className={`p-3.5 rounded-2xl border text-xs font-semibold flex items-center justify-between gap-3 ${
            banner.type === 'error'
              ? 'bg-rose-500/10 border-rose-500/25 text-rose-300'
              : 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
          }`}>
            <span>{banner.text}</span>
            <button type="button" onClick={() => setBanner({ type: '', text: '' })} className="opacity-70 hover:opacity-100 cursor-pointer">
              <X size={14} />
            </button>
          </div>
        )}

        {/* KPI Cards */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {statCards.map((card) => (
            <div key={card.label} className="glass-panel rounded-2xl p-5 border border-dark-800/80 flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{card.label}</p>
                <p className="text-3xl font-black text-white font-outfit mt-1.5">{card.value}</p>
                <p className="text-[11px] text-slate-500 mt-1">{card.sub}</p>
              </div>
              <div className={`p-2.5 rounded-xl border ${card.color}`}>
                <card.icon size={20} />
              </div>
            </div>
          ))}
        </section>

        {/* Search & Filter */}
        <section className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
          <div className="relative flex-1 max-w-md">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by name, code, plan, or admin email..."
              className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-dark-900/70 border border-dark-800 focus:border-primary-500 outline-none text-xs text-white"
            />
          </div>
          <div className="flex items-center gap-1.5 bg-dark-900/70 border border-dark-800 rounded-xl p-1 self-start sm:self-auto">
            {['ALL', 'Active', 'Suspended'].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                  statusFilter === st ? 'bg-primary-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </section>

        {/* Institution Grid */}
        {loading ? (
          <div className="flex items-center justify-center py-20">
            <div className="w-8 h-8 rounded-full border-2 border-primary-500/30 border-t-primary-500 animate-spin" />
          </div>
        ) : filteredInstitutions.length === 0 ? (
          <div className="glass-panel rounded-3xl border border-dark-800/80 p-12 text-center space-y-3">
            <Building2 size={36} className="mx-auto text-slate-600" />
            <h3 className="text-base font-bold text-white font-outfit">No institutions match</h3>
            <p className="text-xs text-slate-400">Provision a new campus to start onboarding students and staff.</p>
          </div>
        ) : (
          <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {filteredInstitutions.map((inst) => {
              const logoUrl = inst.logo_url ? resolveAssetUrl(inst.logo_url) : null;
              const isActive = inst.status === 'Active';
              return (
                <article
                  key={inst.id}
                  className="glass-panel rounded-2xl border border-dark-800/80 hover:border-primary-500/30 transition p-5 flex flex-col gap-4"
                >
                  <div className="flex items-start gap-3">
                    {logoUrl ? (
                      <img src={logoUrl} alt={inst.name} className="w-12 h-12 rounded-xl object-cover border border-white/10 shrink-0" />
                    ) : (
                      <div className="w-12 h-12 rounded-xl bg-primary-600/15 border border-primary-500/30 flex items-center justify-center text-primary-300 font-black text-base shrink-0">
                        {inst.name?.slice(0, 2).toUpperCase() || inst.code.slice(0, 2)}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-bold text-white truncate">{inst.name}</h3>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border ${
                          isActive
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                            : 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                        }`}>
                          {inst.status}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 mt-1 text-[11px]">
                        <span className="font-mono font-bold text-primary-400">{inst.code}</span>
                        <span className="text-slate-500" aria-hidden="true">•</span>
                        <span className="text-slate-400 font-semibold">{inst.plan} Plan</span>
                        <span className="text-slate-500" aria-hidden="true">•</span>
                        <span className="text-slate-500 capitalize">{inst.settings?.fee_billing_mode || 'prepaid'}</span>
                      </div>
                    </div>
                  </div>

                  {/* Usage Meters */}
                  <div className="grid grid-cols-2 gap-2.5 text-[11px]">
                    {[
                      { label: 'Students', val: inst.stats?.studentCount ?? 0, max: inst.limits?.max_students ?? 500 },
                      { label: 'Teachers', val: inst.stats?.teacherCount ?? 0, max: inst.limits?.max_teachers ?? 50 },
                      { label: 'Devices', val: inst.stats?.deviceCount ?? 0, max: inst.limits?.max_devices ?? 5 },
                      { label: 'Batches', val: inst.stats?.batchCount ?? 0, max: inst.limits?.max_batches ?? 20 }
                    ].map((m) => (
                      <div key={m.label} className="rounded-xl bg-dark-950/60 border border-dark-850 px-3 py-2 flex items-center justify-between">
                        <span className="text-slate-400">{m.label}</span>
                        <span className="font-mono font-bold text-white">
                          {m.val}<span className="text-slate-500">/{m.max}</span>
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="text-[11px] text-slate-400 truncate">
                    Admin: <span className="text-slate-200 font-medium">{inst.superAdminEmail || '—'}</span>
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-2 pt-2 border-t border-dark-800/70">
                    <button
                      type="button"
                      onClick={() => handleEnterCampus(inst)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-primary-600 hover:bg-primary-500 text-white text-xs font-bold transition cursor-pointer"
                    >
                      <ExternalLink size={13} /> Enter Campus
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditModal(inst)}
                      className="p-2 rounded-xl bg-dark-950 border border-dark-800 hover:border-primary-500/40 text-slate-300 hover:text-white transition cursor-pointer"
                      title="Edit institution"
                    >
                      <Pencil size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleStatus(inst)}
                      className={`p-2 rounded-xl bg-dark-950 border border-dark-800 transition cursor-pointer ${
                        isActive
                          ? 'text-amber-400 hover:border-amber-500/40'
                          : 'text-emerald-400 hover:border-emerald-500/40'
                      }`}
                      title={isActive ? 'Suspend institution' : 'Activate institution'}
                    >
                      {isActive ? <PauseCircle size={14} /> : <PlayCircle size={14} />}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setResetTarget(inst);
                        setNewAdminPassword('');
                        setResetError('');
                      }}
                      className="p-2 rounded-xl bg-dark-950 border border-dark-800 hover:border-cyan-500/40 text-slate-300 hover:text-cyan-300 transition cursor-pointer"
                      title="Reset SuperAdmin password"
                    >
                      <KeyRound size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDeleteTarget(inst);
                        setDeleteConfirmCode('');
                        setDeleteError('');
                      }}
                      className="p-2 rounded-xl bg-dark-950 border border-dark-800 hover:border-rose-500/40 text-slate-400 hover:text-rose-400 transition cursor-pointer"
                      title="Delete institution"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </article>
              );
            })}
          </section>
        )}

        <Footer />
      </main>

      {/* Provision New Institution Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="glass-panel rounded-3xl border border-dark-700 w-full max-w-2xl max-h-[90dvh] overflow-y-auto p-6 space-y-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-black text-white font-outfit flex items-center gap-2">
                <Zap size={18} className="text-primary-400" /> Provision New Institution
              </h2>
              <button type="button" onClick={() => setShowCreateModal(false)} className="text-slate-400 hover:text-white cursor-pointer">
                <X size={18} />
              </button>
            </div>
            {createError && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-300 text-xs font-semibold">{createError}</div>
            )}
            <form onSubmit={handleCreateSubmit} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">Institution Code *</label>
                  <input
                    required
                    value={createForm.code}
                    onChange={(e) => setCreateForm({ ...createForm, code: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '') })}
                    placeholder="e.g. ALPHA_ACAD"
                    maxLength={24}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-dark-950 border border-dark-800 text-white font-mono outline-none focus:border-primary-500"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">Institution Name *</label>
                  <input
                    required
                    value={createForm.name}
                    onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
                    placeholder="Alpha Academy"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-dark-950 border border-dark-800 text-white outline-none focus:border-primary-500"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">Tagline</label>
                  <input
                    value={createForm.tagline}
                    onChange={(e) => setCreateForm({ ...createForm, tagline: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-dark-950 border border-dark-800 text-white outline-none focus:border-primary-500"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">Plan</label>
                  <select
                    value={createForm.plan}
                    onChange={(e) => setCreateForm({ ...createForm, plan: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-dark-950 border border-dark-800 text-white outline-none focus:border-primary-500"
                  >
                    {PLAN_OPTIONS.map((p) => <option key={p} value={p}>{p}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">Accent Theme</label>
                  <select
                    value={createForm.theme_color}
                    onChange={(e) => setCreateForm({ ...createForm, theme_color: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-dark-950 border border-dark-800 text-white outline-none focus:border-primary-500 capitalize"
                  >
                    {THEME_OPTIONS.map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">Billing Mode</label>
                  <select
                    value={createForm.fee_billing_mode}
                    onChange={(e) => setCreateForm({ ...createForm, fee_billing_mode: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-dark-950 border border-dark-800 text-white outline-none focus:border-primary-500"
                  >
                    <option value="prepaid">Prepaid</option>
                    <option value="postpaid">Postpaid</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">Starter Classes (comma-separated)</label>
                  <input
                    value={createForm.starter_classes}
                    onChange={(e) => setCreateForm({ ...createForm, starter_classes: e.target.value })}
                    placeholder="IX, X, XI, XII"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-dark-950 border border-dark-800 text-white outline-none focus:border-primary-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  { key: 'max_students', label: 'Max Students', min: 1 },
                  { key: 'max_teachers', label: 'Max Teachers', min: 1 },
                  { key: 'max_devices', label: 'Max Devices', min: 0 },
                  { key: 'max_batches', label: 'Max Batches', min: 0 }
                ].map((lim) => (
                  <div key={lim.key}>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">{lim.label}</label>
                    <input
                      type="number"
                      min={lim.min}
                      value={createForm[lim.key]}
                      onChange={(e) => setCreateForm({ ...createForm, [lim.key]: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl bg-dark-950 border border-dark-800 text-white font-mono outline-none focus:border-primary-500"
                    />
                  </div>
                ))}
              </div>

              <div className="pt-3 border-t border-dark-800 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">Initial SuperAdmin Email *</label>
                  <input
                    type="email"
                    required
                    value={createForm.admin_email}
                    onChange={(e) => setCreateForm({ ...createForm, admin_email: e.target.value })}
                    placeholder="admin@alpha.edu"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-dark-950 border border-dark-800 text-white outline-none focus:border-primary-500"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">Initial SuperAdmin Password *</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={createForm.admin_password}
                    onChange={(e) => setCreateForm({ ...createForm, admin_password: e.target.value })}
                    placeholder="Min 6 characters"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-dark-950 border border-dark-800 text-white outline-none focus:border-primary-500"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowCreateModal(false)} className="px-4 py-2.5 rounded-xl bg-dark-950 border border-dark-800 text-slate-300 font-semibold cursor-pointer">
                  Cancel
                </button>
                <button type="submit" disabled={creating} className="px-5 py-2.5 rounded-xl bg-primary-600 hover:bg-primary-500 text-white font-bold cursor-pointer disabled:opacity-50">
                  {creating ? 'Provisioning...' : 'Provision Institution'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Institution Modal */}
      {editingInst && editForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="glass-panel rounded-3xl border border-dark-700 w-full max-w-2xl max-h-[90dvh] overflow-y-auto p-6 space-y-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-black text-white font-outfit">Edit {editingInst.name} <span className="text-xs font-mono text-primary-400">({editingInst.code})</span></h2>
              <button type="button" onClick={() => setEditingInst(null)} className="text-slate-400 hover:text-white cursor-pointer">
                <X size={18} />
              </button>
            </div>
            {editError && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-300 text-xs font-semibold">{editError}</div>
            )}

            <div className="flex items-center gap-4 p-3 rounded-2xl bg-dark-950/60 border border-dark-850">
              {editingInst.logo_url ? (
                <img src={resolveAssetUrl(editingInst.logo_url)} alt={editingInst.name} className="w-12 h-12 rounded-xl object-cover border border-white/10" />
              ) : (
                <div className="w-12 h-12 rounded-xl bg-primary-600/20 flex items-center justify-center text-primary-300 font-black">
                  {editingInst.code.slice(0, 2)}
                </div>
              )}
              <div className="flex-1 min-w-0">
                <p className="text-xs font-bold text-white">Institution Logo</p>
                <p className="text-[11px] text-slate-500">PNG, JPG, WebP, or GIF (max 5 MB)</p>
              </div>
              <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-dark-900 border border-dark-700 hover:border-primary-500/40 text-xs font-semibold text-white cursor-pointer">
                <Upload size={13} />
                <span>{uploadingLogo ? 'Uploading...' : 'Upload'}</span>
                <input type="file" accept="image/*" className="hidden" disabled={uploadingLogo} onChange={handleLogoUpload} />
              </label>
            </div>

            <form onSubmit={handleEditSubmit} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">Name</label>
                  <input required value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} className="w-full px-3.5 py-2.5 rounded-xl bg-dark-950 border border-dark-800 text-white outline-none focus:border-primary-500" />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">Tagline</label>
                  <input value={editForm.tagline} onChange={(e) => setEditForm({ ...editForm, tagline: e.target.value })} className="w-full px-3.5 py-2.5 rounded-xl bg-dark-950 border border-dark-800 text-white outline-none focus:border-primary-500" />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">Status</label>
                  <select value={editForm.status} onChange={(e) => setEditForm({ ...editForm, status: e.target.value })} className="w-full px-3.5 py-2.5 rounded-xl bg-dark-950 border border-dark-800 text-white outline-none focus:border-primary-500">
                    <option value="Active">Active</option>
                    <option value="Suspended">Suspended</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">Plan</label>
                  <select value={editForm.plan} onChange={(e) => setEditForm({ ...editForm, plan: e.target.value })} className="w-full px-3.5 py-2.5 rounded-xl bg-dark-950 border border-dark-800 text-white outline-none focus:border-primary-500">
                    {PLAN_OPTIONS.map((p) => <option key={p} value={p}>{p}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">Theme Color</label>
                  <select value={editForm.theme_color} onChange={(e) => setEditForm({ ...editForm, theme_color: e.target.value })} className="w-full px-3.5 py-2.5 rounded-xl bg-dark-950 border border-dark-800 text-white outline-none focus:border-primary-500 capitalize">
                    {THEME_OPTIONS.map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">Billing Mode</label>
                  <select value={editForm.fee_billing_mode} onChange={(e) => setEditForm({ ...editForm, fee_billing_mode: e.target.value })} className="w-full px-3.5 py-2.5 rounded-xl bg-dark-950 border border-dark-800 text-white outline-none focus:border-primary-500">
                    <option value="prepaid">Prepaid</option>
                    <option value="postpaid">Postpaid</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">Contact Email</label>
                  <input value={editForm.contact_email} onChange={(e) => setEditForm({ ...editForm, contact_email: e.target.value })} className="w-full px-3.5 py-2.5 rounded-xl bg-dark-950 border border-dark-800 text-white outline-none focus:border-primary-500" />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">Contact Phone</label>
                  <input value={editForm.contact_phone} onChange={(e) => setEditForm({ ...editForm, contact_phone: e.target.value })} className="w-full px-3.5 py-2.5 rounded-xl bg-dark-950 border border-dark-800 text-white outline-none focus:border-primary-500" />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  { key: 'max_students', label: 'Max Students', min: 1 },
                  { key: 'max_teachers', label: 'Max Teachers', min: 1 },
                  { key: 'max_devices', label: 'Max Devices', min: 0 },
                  { key: 'max_batches', label: 'Max Batches', min: 0 }
                ].map((lim) => (
                  <div key={lim.key}>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">{lim.label}</label>
                    <input type="number" min={lim.min} value={editForm[lim.key]} onChange={(e) => setEditForm({ ...editForm, [lim.key]: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-dark-950 border border-dark-800 text-white font-mono outline-none focus:border-primary-500" />
                  </div>
                ))}
              </div>

              <label className="flex items-center gap-2.5 cursor-pointer select-none">
                <input type="checkbox" checked={editForm.student_calls_enabled} onChange={(e) => setEditForm({ ...editForm, student_calls_enabled: e.target.checked })} className="rounded" />
                <span className="text-slate-300 font-semibold">Allow student-initiated voice calls</span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setEditingInst(null)} className="px-4 py-2.5 rounded-xl bg-dark-950 border border-dark-800 text-slate-300 font-semibold cursor-pointer">
                  Cancel
                </button>
                <button type="submit" disabled={savingEdit} className="px-5 py-2.5 rounded-xl bg-primary-600 hover:bg-primary-500 text-white font-bold cursor-pointer disabled:opacity-50">
                  {savingEdit ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reset Admin Password Modal */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <form onSubmit={handleResetPasswordSubmit} className="glass-panel rounded-3xl border border-dark-700 w-full max-w-md p-6 space-y-4 shadow-2xl text-xs">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-black text-white font-outfit">Reset SuperAdmin Password</h2>
              <button type="button" onClick={() => setResetTarget(null)} className="text-slate-400 hover:text-white cursor-pointer"><X size={16} /></button>
            </div>
            <p className="text-slate-400">
              Reset password for <strong className="text-white">{resetTarget.superAdminEmail || resetTarget.code}</strong> ({resetTarget.name}). Existing sessions will be signed out immediately.
            </p>
            {resetError && <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-300 font-semibold">{resetError}</div>}
            <input
              type="password"
              required
              minLength={6}
              value={newAdminPassword}
              onChange={(e) => setNewAdminPassword(e.target.value)}
              placeholder="New password (min 6 chars)"
              className="w-full px-3.5 py-2.5 rounded-xl bg-dark-950 border border-dark-800 text-white outline-none focus:border-primary-500"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setResetTarget(null)} className="px-4 py-2 rounded-xl bg-dark-950 border border-dark-800 text-slate-300 cursor-pointer">Cancel</button>
              <button type="submit" disabled={resettingPwd} className="px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold cursor-pointer disabled:opacity-50">
                {resettingPwd ? 'Resetting...' : 'Reset Password'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <form onSubmit={handleDeleteSubmit} className="glass-panel rounded-3xl border border-rose-500/30 w-full max-w-md p-6 space-y-4 shadow-2xl text-xs">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-black text-rose-300 font-outfit">Delete Institution Permanently</h2>
              <button type="button" onClick={() => setDeleteTarget(null)} className="text-slate-400 hover:text-white cursor-pointer"><X size={16} /></button>
            </div>
            <p className="text-slate-300 leading-relaxed">
              This will permanently remove <strong className="text-white">{deleteTarget.name}</strong> and ALL associated students, teachers, attendance, fee ledgers, devices, chats, and settings.
            </p>
            <p className="text-slate-400">
              Type <span className="font-mono font-bold text-rose-300">{deleteTarget.code}</span> to confirm:
            </p>
            {deleteError && <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-300 font-semibold">{deleteError}</div>}
            <input
              required
              value={deleteConfirmCode}
              onChange={(e) => setDeleteConfirmCode(e.target.value.toUpperCase())}
              placeholder={deleteTarget.code}
              className="w-full px-3.5 py-2.5 rounded-xl bg-dark-950 border border-rose-500/30 text-white font-mono outline-none focus:border-rose-400"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDeleteTarget(null)} className="px-4 py-2 rounded-xl bg-dark-950 border border-dark-800 text-slate-300 cursor-pointer">Cancel</button>
              <button
                type="submit"
                disabled={deleting || deleteConfirmCode.trim().toUpperCase() !== deleteTarget.code}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold cursor-pointer disabled:opacity-40"
              >
                {deleting ? 'Deleting...' : 'Delete Forever'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default PlatformAdmin;
