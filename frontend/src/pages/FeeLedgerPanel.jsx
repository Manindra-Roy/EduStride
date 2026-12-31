import React, { useEffect, useState, useMemo, useRef } from 'react';
import axios from 'axios';
import { useAuth } from '../context/AuthContext';
import { useEscapeKey } from '../utils/useEscapeKey';
import { 
  CreditCard, 
  Search, 
  X, 
  AlertTriangle, 
  CheckCircle, 
  Sliders, 
  Activity, 
  FileText,
  DollarSign,
  Calendar,
  TrendingUp,
  Lock,
  HelpCircle,
  Check
} from 'lucide-react';
import { 
  PieChart, 
  Pie, 
  Cell, 
  ResponsiveContainer, 
  Legend, 
  Tooltip 
} from 'recharts';

const BILLING_MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

const getMonthDisplayState = (monthEntry, effectiveMode = 'prepaid', ledgerYear = null, student = null) => {
  if (monthEntry?.status === 'Paid') return 'Paid';
  if (monthEntry?.status === 'Partial/Pending') return 'Partial/Pending';

  const istNow = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  const currentYear = istNow.getUTCFullYear();
  const currentMonthIdx = istNow.getUTCMonth();
  const mIdx = BILLING_MONTHS.indexOf(monthEntry?.month_name);
  if (mIdx < 0) return 'Unpaid';

  const rawYear = Number(ledgerYear) > 0 ? Number(ledgerYear) : currentYear;
  const mYear = (rawYear < currentYear && mIdx <= 2) ? rawYear + 1 : rawYear;
  const isCurrent = mYear === currentYear && mIdx === currentMonthIdx;
  const isFuture = mYear > currentYear || (mYear === currentYear && mIdx > currentMonthIdx);

  if (effectiveMode === 'postpaid') {
    if (isCurrent) return 'Running';
    if (isFuture) return 'Upcoming';
    const rawStart = student?.current_session_start || student?.joining_date;
    if (rawStart) {
      const startDate = new Date(rawStart);
      if (!Number.isNaN(startDate.getTime())) {
        const istStart = new Date(startDate.getTime() + 5.5 * 60 * 60 * 1000);
        const startYear = istStart.getUTCFullYear();
        const startMonth = istStart.getUTCMonth();
        if (mYear < startYear || (mYear === startYear && mIdx < startMonth)) {
          return 'Not Applicable';
        }
      }
    }
    return 'Unpaid';
  }
  if (isFuture) return 'Upcoming';
  return 'Unpaid';
};

const CustomFeeTooltip = ({ active, payload, chartTab }) => {
  if (active && payload && payload.length) {
    const data = payload[0].payload;
    return (
      <div className="glass-panel p-2.5 rounded-xl border border-primary-500/20 bg-dark-950/95 shadow-2xl relative z-50">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: data.color }}></span>
          <p className="text-[10px] font-bold text-white uppercase tracking-wide">
            {data.name}: <span className="font-black text-xs">{chartTab === 'revenue' ? `₹${(data.value || 0).toLocaleString()}` : `${data.value || 0} Months`}</span>
          </p>
        </div>
      </div>
    );
  }
  return null;
};

const FeeLedgerPanel = () => {
  const { user } = useAuth();
  
  const [ledgers, setLedgers] = useState([]);
  const [stats, setStats] = useState({
    totalExpectedRevenue: 0,
    actualCollectedRevenue: 0,
    outstandingBalance: 0,
    breakdown: { paid_months: 0, unpaid_months: 0, partial_months: 0 }
  });
  
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedClassFilter, setSelectedClassFilter] = useState('All');
  const [rosterScope, setRosterScope] = useState('active'); // 'active' | 'alumni'
  const [settlingArrears, setSettlingArrears] = useState(false);
  const [campusBillingMode, setCampusBillingMode] = useState('prepaid');
  const [studentBillingMeta, setStudentBillingMeta] = useState(null);
  const [updatingBillingMode, setUpdatingBillingMode] = useState(false);
  
  const [selectedLedger, setSelectedLedger] = useState(null);
  const [chartTab, setChartTab] = useState('revenue'); // 'revenue' or 'breakdown'

  const detailPanelRef = useRef(null);

  useEffect(() => {
    if (selectedLedger && window.innerWidth < 1024 && detailPanelRef.current) {
      detailPanelRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [selectedLedger]);
  
  // Modals
  const [showPayModal, setShowPayModal] = useState(false);
  const [showManualModal, setShowManualModal] = useState(false);
  useEscapeKey(Boolean(showPayModal || showManualModal), () => {
    if (showPayModal) setShowPayModal(false);
    if (showManualModal) setShowManualModal(false);
  });
  const [payingMonth, setPayingMonth] = useState('');
  const [paymentType, setPaymentType] = useState('online'); // 'online' or 'cash'
  
  // Forms
  const [manualForm, setManualForm] = useState({
    status: 'Paid',
    amount_paid: '0',
    transaction_method: 'Cash Payment',
    receipt_id: ''
  });

  const [submitting, setSubmitting] = useState(false);

  // Compute stats for single selected student ledger
  const selectedLedgerStats = useMemo(() => {
    if (!selectedLedger) return null;
    const effMode = selectedLedger.student_id?.effective_billing_mode || campusBillingMode;
    let paid = 0;
    let unpaid = 0;
    let pending = 0;
    let notDue = 0;
    selectedLedger.months.forEach(m => {
      const mState = getMonthDisplayState(m, effMode, selectedLedger.year, selectedLedger.student_id);
      if (mState === 'Paid') paid++;
      else if (mState === 'Partial/Pending') pending++;
      else if (mState === 'Running' || mState === 'Upcoming' || mState === 'Not Applicable') notDue++;
      else unpaid++;
    });
    const monthlyFee = selectedLedger.student_id?.is_free_tier ? 0 : (selectedLedger.student_id?.monthly_fee || 0);
    return { paid, unpaid, pending, notDue, monthlyFee };
  }, [selectedLedger, campusBillingMode]);

  // Fetch data (sequence-guarded against rapid rosterScope toggles)
  const fetchSeqRef = React.useRef(0);
  const fetchData = async () => {
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    try {
      if (user?.role === 'Student') {
        // Fetch personal ledger safely
        const studentId = user.studentProfile?._id || (typeof user.studentProfile === 'string' ? user.studentProfile : null);
        if (!studentId) {
          setSelectedLedger(null);
          return;
        }
        const [res, modeRes] = await Promise.all([
          axios.get(`/api/fees/ledger/${studentId}`),
          axios.get('/api/system/billing-mode').catch(() => null)
        ]);
        if (modeRes?.data?.billing_mode) {
          if (seq !== fetchSeqRef.current) return;
          setCampusBillingMode(modeRes.data.billing_mode);
        } else if (res.data.billing_meta?.campus_billing_mode) {
          if (seq !== fetchSeqRef.current) return;
          setCampusBillingMode(res.data.billing_meta.campus_billing_mode);
        }
        if (seq !== fetchSeqRef.current) return;
        if (res.data.success) {
          setSelectedLedger(res.data.data);
          setStudentBillingMeta(res.data.billing_meta || null);
        }
      } else {
        // Admin/Teacher fetches all ledgers, billing mode, and global stats in parallel
        const studentParams = rosterScope === 'alumni'
          ? 'limit=2000&status=Inactive&include_graduated=true'
          : 'limit=2000&status=Active';
        const [studentsRes, statsRes, modeRes] = await Promise.all([
          axios.get(`/api/students?${studentParams}`),
          user?.role === 'SuperAdmin' ? axios.get('/api/fees/stats') : Promise.resolve(null),
          axios.get('/api/system/billing-mode').catch(() => null)
        ]);

        if (seq !== fetchSeqRef.current) return;
        const resolvedMode = modeRes?.data?.billing_mode || studentsRes.data?.campus_billing_mode || 'prepaid';
        setCampusBillingMode(resolvedMode);

        const studentList = studentsRes.data.data || [];
        // Map ledgers from student profiles (synthesize placeholder for Free Tier so they remain visible!)
        const mappedLedgers = studentList.map(s => {
          const studentMeta = {
            _id: s._id,
            name: s.name,
            roll_number: s.roll_number,
            class_level: s.class_level,
            monthly_fee: s.monthly_fee,
            is_free_tier: s.is_free_tier,
            fee_billing_mode: s.fee_billing_mode || 'inherit',
            effective_billing_mode: s.effective_billing_mode || (s.fee_billing_mode && s.fee_billing_mode !== 'inherit' ? s.fee_billing_mode : resolvedMode),
            active_billing_month: s.active_billing_month || null,
            fee_status: s.fee_status || null,
            joining_date: s.joining_date || null,
            current_session_start: s.current_session_start || null
          };
          if (s.ledger) {
            return { ...s.ledger, student_id: studentMeta };
          }
          if (s.is_free_tier) {
            return {
              _id: `free-${s._id}`,
              year: new Date().getFullYear(),
              months: [],
              arrears_status: 'None',
              arrears_balance: 0,
              arrears_paid: 0,
              student_id: studentMeta
            };
          }
          return null;
        }).filter(Boolean);
        setLedgers(mappedLedgers);
        setSelectedLedger(prev => {
          if (!prev) return null;
          const sid = prev.student_id?._id || prev.student_id;
          return mappedLedgers.find(l => (l.student_id?._id || l.student_id) === sid) || prev;
        });

        if (statsRes?.data?.success) {
          setStats(statsRes.data.data);
        } else {
          // Compute simple client-side fallback stats if not SuperAdmin
          let collected = 0;
          let paid = 0;
          let unpaid = 0;
          let partial = 0;

          mappedLedgers.forEach(l => {
            l.months.forEach(m => {
              collected += m.amount_paid || 0;
              if (m.status === 'Paid') paid++;
              else if (m.status === 'Unpaid') unpaid++;
              else if (m.status === 'Partial/Pending') partial++;
            });
          });

          const totalExpected = studentList
            .filter(s => s.status === 'Active')
            .reduce((sum, s) => sum + ((s.is_free_tier ? 0 : (s.monthly_fee || 0)) * 12), 0);
          setStats({
            totalExpectedRevenue: totalExpected,
            actualCollectedRevenue: collected,
            outstandingBalance: Math.max(0, totalExpected - collected),
            breakdown: { paid_months: paid, unpaid_months: unpaid, partial_months: partial }
          });
        }
      }
    } catch (err) {
      console.error('Failed to load ledger information:', err);
    } finally {
      if (seq === fetchSeqRef.current) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    fetchData();
  }, [user?.id, user?.role, user?.studentProfile, rosterScope]);

  const handleUpdateCampusBillingMode = async (mode) => {
    if (updatingBillingMode || mode === campusBillingMode) return;
    setUpdatingBillingMode(true);
    try {
      const res = await axios.put('/api/system/billing-mode', { billing_mode: mode });
      if (res.data?.success) {
        setCampusBillingMode(res.data.billing_mode);
        await fetchData();
      }
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to update campus billing mode');
    } finally {
      setUpdatingBillingMode(false);
    }
  };

  const handleUpdateStudentBillingMode = async (studentId, nextMode) => {
    if (!studentId || updatingBillingMode) return;
    setUpdatingBillingMode(true);
    try {
      const res = await axios.put(`/api/students/${studentId}`, { fee_billing_mode: nextMode });
      if (res.data?.success) {
        await fetchData();
      }
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to update student billing mode');
    } finally {
      setUpdatingBillingMode(false);
    }
  };

  const handleArrearsAction = async (action, amountOverride = null) => {
    if (!selectedLedger) return;
    const studentId = selectedLedger.student_id?._id || selectedLedger.student_id;
    setSettlingArrears(true);
    try {
      const res = await axios.put('/api/fees/arrears', {
        student_id: studentId,
        action,
        amount: amountOverride
      });
      if (res.data.success && res.data.data) {
        const updatedLedger = res.data.data;
        const mergedStudent = {
          ...(selectedLedger?.student_id && typeof selectedLedger.student_id === 'object' ? selectedLedger.student_id : {}),
          ...(typeof updatedLedger.student_id === 'object' && updatedLedger.student_id ? updatedLedger.student_id : {})
        };
        setSelectedLedger({
          ...updatedLedger,
          student_id: Object.keys(mergedStudent).length > 0 ? mergedStudent : updatedLedger.student_id
        });
        fetchData();
      }
    } catch (err) {
      alert(err.response?.data?.message || 'Failed to update prior-session arrears');
    } finally {
      setSettlingArrears(false);
    }
  };

  // Dynamic class list extraction
  const classLevelsList = useMemo(() => {
    const classes = new Set();
    ledgers.forEach(l => {
      if (l.student_id?.class_level) {
        classes.add(l.student_id.class_level);
      }
    });
    return ['All', ...Array.from(classes).sort()];
  }, [ledgers]);

  // Frontend search & class filter
  const filteredLedgers = useMemo(() => {
    const q = (searchQuery || '').toLowerCase();
    return ledgers.filter(ledger => {
      const studentName = ledger.student_id?.name || '';
      const roll = ledger.student_id?.roll_number || '';
      const matchesSearch = studentName.toLowerCase().includes(q) || String(roll).toLowerCase().includes(q);
      
      const matchesClass = selectedClassFilter === 'All' || 
        ledger.student_id?.class_level === selectedClassFilter;
        
      return matchesSearch && matchesClass;
    });
  }, [ledgers, searchQuery, selectedClassFilter]);

  // Submit Manual override
  const handleManualOverride = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const payload = {
        student_id: selectedLedger.student_id?._id || selectedLedger.student_id,
        month_name: payingMonth,
        status: manualForm.status,
        amount_paid: manualForm.amount_paid,
        transaction_method: manualForm.transaction_method,
        receipt_id: manualForm.receipt_id
      };

      const res = await axios.put('/api/fees/manual', payload);
      if (res.data.success) {
        setShowManualModal(false);
        fetchData();
        // Refresh selected details while preserving computed billing_mode metadata
        const updatedLedger = res.data.data;
        if (updatedLedger) {
          const mergedStudent = {
            ...(selectedLedger?.student_id && typeof selectedLedger.student_id === 'object' ? selectedLedger.student_id : {}),
            ...(typeof updatedLedger.student_id === 'object' && updatedLedger.student_id ? updatedLedger.student_id : {})
          };
          setSelectedLedger({
            ...updatedLedger,
            student_id: Object.keys(mergedStudent).length > 0 ? mergedStudent : updatedLedger.student_id
          });
        }
      }
    } catch (err) {
      alert(err.response?.data?.message || 'Manual recording failed.');
    } finally {
      setSubmitting(false);
    }
  };

  // Pie chart configurations
  const revenueChartData = [
    { name: 'Collected', value: stats.actualCollectedRevenue, color: '#10b981' },
    { name: 'Outstanding', value: stats.outstandingBalance, color: '#f43f5e' }
  ];

  const breakdownChartData = [
    { name: 'Paid Months', value: stats.breakdown?.paid_months || 0, color: '#10b981' },
    { name: 'Partial/Pending', value: stats.breakdown?.partial_months || 0, color: '#f59e0b' },
    { name: 'Unpaid/Defaulter', value: stats.breakdown?.unpaid_months || 0, color: '#ef4444' }
  ];

  return (
    <div className="space-y-6">
      {/* Page Title - Redesigned to be a gorgeous premium header card */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-primary-900/40 via-dark-900/30 to-indigo-900/20 border border-dark-800/80 p-6 sm:p-8 shadow-xl">
        <div className="absolute top-0 right-0 p-8 opacity-10 pointer-events-none">
          <DollarSign size={160} className="text-primary-500" />
        </div>
        <div className="relative z-10 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="space-y-2">
            <span className="px-2.5 py-1 rounded-md text-[10px] font-extrabold uppercase tracking-widest bg-primary-500/10 text-primary-400 border border-primary-500/20">
              Accounting Panel
            </span>
            <h1 className="text-3xl font-extrabold tracking-tight text-white font-outfit mt-1">Tuition Fees Ledger Suite</h1>
            <p className="text-slate-400 text-xs sm:text-sm max-w-2xl">
              Audit school transactions, switch Prepaid or Postpaid billing cycles, and manage student fee ledgers.
            </p>
          </div>
          <div className="glass-panel px-4 py-3 rounded-xl border border-dark-800/90 bg-dark-950/60 flex flex-col gap-2 shrink-0">
            <div className="flex items-center justify-between gap-3">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Campus Billing Cycle</span>
              <span className={`px-2 py-0.5 rounded text-[9px] font-extrabold uppercase border ${
                campusBillingMode === 'postpaid'
                  ? 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                  : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
              }`}>
                {campusBillingMode}
              </span>
            </div>
            {user.role === 'SuperAdmin' ? (
              <div className="flex gap-1.5 bg-dark-900 p-1 rounded-lg border border-dark-800">
                {['prepaid', 'postpaid'].map((m) => (
                  <button
                    key={m}
                    type="button"
                    disabled={updatingBillingMode}
                    onClick={() => handleUpdateCampusBillingMode(m)}
                    className={`flex-1 px-3 py-1.5 rounded-md text-[10px] font-extrabold uppercase tracking-wider transition ${
                      campusBillingMode === m
                        ? 'bg-primary-600 text-white shadow-sm'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-[10px] text-slate-400">
                {campusBillingMode === 'postpaid' ? 'Billed after month completion' : 'Billed in advance each month'}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* --- ADMIN VIEW LAYOUT --- */}
      {user.role !== 'Student' && (
        <div className="space-y-6">
          {/* SuperAdmin analytics panel */}
          {user.role === 'SuperAdmin' && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-stretch">
              {/* Financial stats widgets */}
              <div className="lg:col-span-2 grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="glass-panel p-4 sm:p-6 rounded-2xl border border-dark-800 flex flex-col justify-between hover:border-dark-700 transition">
                  <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Total Expected Revenue</span>
                  <div className="mt-4">
                    <p className="text-3xl font-extrabold text-white font-outfit font-mono">₹{stats.totalExpectedRevenue.toLocaleString()}</p>
                    <span className="text-[10px] text-slate-500 block mt-1">Yearly target calculation</span>
                  </div>
                </div>

                <div className="glass-panel p-4 sm:p-6 rounded-2xl border border-dark-800 flex flex-col justify-between hover:border-dark-700 transition">
                  <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Actual Collected Revenue</span>
                  <div className="mt-4">
                    <p className="text-3xl font-extrabold text-emerald-400 font-outfit font-mono">₹{stats.actualCollectedRevenue.toLocaleString()}</p>
                    <span className="text-[10px] text-emerald-500 font-semibold block mt-1 font-mono">
                      {stats.totalExpectedRevenue > 0 
                        ? `${Math.round((stats.actualCollectedRevenue / stats.totalExpectedRevenue) * 100)}% of Goal` 
                        : '0% of Goal'}
                    </span>
                  </div>
                </div>

                <div className="glass-panel p-4 sm:p-6 rounded-2xl border border-dark-800 flex flex-col justify-between hover:border-dark-700 transition">
                  <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Outstanding Balance</span>
                  <div className="mt-4">
                    <p className="text-3xl font-extrabold text-rose-400 font-outfit font-mono">₹{stats.outstandingBalance.toLocaleString()}</p>
                    <span className="text-[10px] text-rose-500 font-semibold block mt-1">
                      {stats.dueNowCount !== undefined
                        ? `${stats.dueNowCount} student${stats.dueNowCount === 1 ? '' : 's'} due now${stats.notDueYetCount > 0 ? ` • ${stats.notDueYetCount} not due yet` : ''}`
                        : 'Defaulter notification list'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Visual chart */}
              <div className="glass-panel p-5 rounded-2xl border border-dark-800 flex flex-col justify-between h-56 lg:h-auto min-h-[14rem]">
                <div className="flex justify-between items-center mb-2 shrink-0 select-none">
                  <span className="text-[11px] font-bold text-slate-450 uppercase tracking-wider">Metrics Breakdown</span>
                  <div className="flex gap-1 bg-dark-950 p-0.5 rounded border border-dark-850">
                    <button
                      type="button"
                      onClick={() => setChartTab('revenue')}
                      className={`px-2 py-0.5 rounded text-[9px] font-extrabold tracking-wide uppercase transition ${
                        chartTab === 'revenue' ? 'bg-primary-600 text-white' : 'text-slate-500 hover:text-slate-350'
                      }`}
                    >
                      Revenue
                    </button>
                    <button
                      type="button"
                      onClick={() => setChartTab('breakdown')}
                      className={`px-2 py-0.5 rounded text-[9px] font-extrabold tracking-wide uppercase transition ${
                        chartTab === 'breakdown' ? 'bg-primary-600 text-white' : 'text-slate-500 hover:text-slate-300'
                      }`}
                    >
                      Status
                    </button>
                  </div>
                </div>

                <div className="flex-1 min-h-[7rem] flex items-center justify-center relative">
                  {(chartTab === 'revenue'
                    ? stats.totalExpectedRevenue > 0
                    : (stats.breakdown?.paid_months + stats.breakdown?.partial_months + stats.breakdown?.unpaid_months) > 0) ? (
                    <>
                      {/* Central Donut Hole label displaying collection/paid percentage */}
                      <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none z-0">
                        <span className="text-sm font-black text-white font-outfit leading-none">
                          {chartTab === 'revenue' 
                            ? `${stats.totalExpectedRevenue > 0 ? Math.round((stats.actualCollectedRevenue / stats.totalExpectedRevenue) * 100) : 0}%`
                            : `${(stats.breakdown?.paid_months + stats.breakdown?.partial_months + stats.breakdown?.unpaid_months) > 0 
                                ? Math.round((stats.breakdown?.paid_months / (stats.breakdown?.paid_months + stats.breakdown?.partial_months + stats.breakdown?.unpaid_months)) * 100) 
                                : 0}%`
                          }
                        </span>
                        <span className="text-[7px] font-extrabold uppercase tracking-widest text-slate-400 mt-0.5">
                          {chartTab === 'revenue' ? 'Collected' : 'Paid'}
                        </span>
                      </div>
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={chartTab === 'revenue' ? revenueChartData : breakdownChartData}
                            cx="50%"
                            cy="50%"
                            innerRadius={38}
                            outerRadius={50}
                            dataKey="value"
                            paddingAngle={3}
                          >
                            {(chartTab === 'revenue' ? revenueChartData : breakdownChartData).map((entry, index) => (
                              <Cell key={`cell-${index}`} fill={entry.color} style={{ outline: 'none' }} />
                            ))}
                          </Pie>
                          <Tooltip content={<CustomFeeTooltip chartTab={chartTab} />} />
                        </PieChart>
                      </ResponsiveContainer>
                    </>
                  ) : (
                    <span className="text-slate-500 text-xs">Waiting for financial records...</span>
                  )}
                </div>

                <div className="flex justify-center gap-x-3 gap-y-1 mt-2 text-[9px] text-slate-400 font-bold tracking-wide uppercase select-none shrink-0 flex-wrap">
                  {(chartTab === 'revenue' ? revenueChartData : breakdownChartData).map((entry) => (
                    <div key={entry.name} className="flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: entry.color }} />
                      <span>{entry.name}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Roster Ledger Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
            {/* Left Column (Search & Table) */}
            <div className="lg:col-span-2 space-y-4">
              <div className="flex flex-col gap-3">
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center text-slate-500 pointer-events-none">
                    <Search size={16} />
                  </span>
                  <input
                    type="text"
                    placeholder="Search..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full pl-11 pr-10 py-3 rounded-xl bg-dark-900/50 border border-dark-800 focus:border-primary-500 focus:ring-1 focus:ring-primary-500 text-xs text-white placeholder-slate-500 outline-none transition duration-150 shadow-inner"
                  />
                  {searchQuery && (
                    <button 
                      onClick={() => setSearchQuery('')}
                      className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-500 hover:text-white transition cursor-pointer"
                      title="Clear search"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>

                {/* Class-Wise Student List filter tabs + Active/Alumni Toggle */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {classLevelsList.length > 1 ? (
                    <div className="flex gap-1.5 overflow-x-auto pb-1 select-none scrollbar-none shrink-0">
                      {classLevelsList.map((cls) => (
                        <button
                          key={cls}
                          type="button"
                          onClick={() => setSelectedClassFilter(cls)}
                          className={`px-3 py-1.5 rounded-xl text-[10px] font-bold uppercase tracking-wider transition shrink-0 cursor-pointer ${
                            selectedClassFilter === cls
                              ? 'bg-primary-600 text-white shadow-md shadow-primary-500/15 border border-primary-500/30'
                              : 'bg-dark-900/40 hover:bg-dark-900 text-slate-400 border border-dark-800'
                          }`}
                        >
                          {cls === 'All' ? 'All Classes' : `Class ${cls}`}
                        </button>
                      ))}
                    </div>
                  ) : <div />}

                  <div className="flex gap-1 bg-dark-900 p-1 rounded-xl border border-dark-850 shrink-0">
                    <button
                      type="button"
                      onClick={() => { setRosterScope('active'); setSelectedClassFilter('All'); setSelectedLedger(null); }}
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase ${rosterScope === 'active' ? 'bg-primary-600 text-white' : 'text-slate-400 hover:text-white'}`}
                    >
                      Active Campus
                    </button>
                    <button
                      type="button"
                      onClick={() => { setRosterScope('alumni'); setSelectedClassFilter('All'); setSelectedLedger(null); }}
                      className={`px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase ${rosterScope === 'alumni' ? 'bg-amber-600 text-white' : 'text-slate-400 hover:text-white'}`}
                    >
                      Graduated / Alumni
                    </button>
                  </div>
                </div>
              </div>

              {loading ? (
                <div className="glass-panel py-20 px-6 rounded-2xl border border-dark-800 text-center shadow-2xl">
                  <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-primary-500 mx-auto"></div>
                </div>
              ) : filteredLedgers.length === 0 ? (
                <div className="glass-panel py-20 px-6 rounded-2xl border border-dark-800 text-center text-slate-500 text-sm shadow-2xl">
                  No ledgers matching queries.
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Desktop Table View */}
                  <div className="hidden md:block glass-panel p-4 sm:p-6 rounded-2xl border border-dark-800 overflow-hidden shadow-2xl">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs select-none">
                        <thead>
                          <tr className="border-b border-dark-800 bg-dark-950/60 text-slate-455 uppercase tracking-wider font-bold font-mono">
                            <th className="py-3.5 px-4 rounded-tl-xl">Roll</th>
                            <th className="py-3.5 px-4">Student</th>
                            <th className="py-3.5 px-4">Class</th>
                            <th className="py-3.5 px-4 text-right rounded-tr-xl">12-Month Matrix</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-dark-800/50">
                          {filteredLedgers.map((ledger) => (
                            <tr 
                              key={ledger._id}
                              onClick={() => setSelectedLedger(ledger)}
                              className={`group cursor-pointer transition-all duration-150 hover:bg-dark-900/40 ${selectedLedger?._id === ledger._id ? 'bg-primary-600/5 border-l-2 border-l-primary-500' : ''}`}
                            >
                              <td className="py-4 px-4 font-mono font-bold text-slate-400 group-hover:text-white transition">
                                {ledger.student_id?.roll_number}
                              </td>
                              <td className="py-4 px-4">
                                <div className="flex items-center gap-3">
                                  <div className="w-7 h-7 rounded-lg bg-gradient-to-tr from-primary-600/35 to-indigo-500/20 border border-primary-500/10 flex items-center justify-center font-bold text-white text-[10px] font-outfit uppercase">
                                    {(ledger.student_id?.name || '?')[0]}
                                  </div>
                                  <div>
                                    <div className="font-semibold text-white group-hover:text-primary-400 transition flex items-center gap-1.5 flex-wrap">
                                      <span>{ledger.student_id?.name || 'Unknown Student'}</span>
                                      {ledger.student_id?.is_free_tier ? (
                                        <span className="px-1.5 py-0.5 rounded text-[8px] font-extrabold bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">Free Tier</span>
                                      ) : (
                                        <span className={`px-1.5 py-0.5 rounded text-[8px] font-extrabold uppercase border ${
                                          (ledger.student_id?.effective_billing_mode || campusBillingMode) === 'postpaid'
                                            ? 'bg-sky-500/15 text-sky-300 border-sky-500/25'
                                            : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/25'
                                        }`}>
                                          {ledger.student_id?.effective_billing_mode || campusBillingMode}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              </td>
                              <td className="py-4 px-4">
                                <span className="px-2.5 py-0.5 rounded-lg bg-dark-900/80 border border-dark-800 text-[10px] text-slate-455 font-bold tracking-wider font-mono">
                                  Class {ledger.student_id?.class_level || 'N/A'}
                                </span>
                              </td>
                              <td className="py-4 px-4 text-right">
                                <div className="flex gap-1.5 justify-end flex-wrap">
                                  {ledger.months.map((m) => {
                                    const mState = getMonthDisplayState(
                                      m,
                                      ledger.student_id?.effective_billing_mode || campusBillingMode,
                                      ledger.year,
                                      ledger.student_id
                                    );
                                    return (
                                    <span 
                                      key={m.month_name} 
                                      title={`${m.month_name}: ${mState}`}
                                      className={`w-3.5 h-3.5 rounded-full flex items-center justify-center text-[7px] font-bold transition duration-150 hover:scale-110 ${
                                        mState === 'Paid' 
                                          ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' 
                                          : mState === 'Partial/Pending'
                                            ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                                            : mState === 'Running'
                                              ? 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
                                              : mState === 'Upcoming' || mState === 'Not Applicable'
                                                ? 'bg-dark-900/80 text-slate-500 border border-dark-800'
                                                : 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                                      }`}
                                    >
                                      {m.month_name[0]}
                                    </span>
                                    );
                                  })}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Mobile Roster Cards View */}
                  <div className="grid grid-cols-1 gap-3 md:hidden">
                    {filteredLedgers.map((ledger) => {
                      const isSelected = selectedLedger?._id === ledger._id;
                      const effMode = ledger.student_id?.effective_billing_mode || campusBillingMode;
                      let paidCount = 0;
                      let unpaidCount = 0;
                      let pendingCount = 0;
                      ledger.months.forEach(m => {
                        const mState = getMonthDisplayState(m, effMode, ledger.year, ledger.student_id);
                        if (mState === 'Paid') paidCount++;
                        else if (mState === 'Partial/Pending') pendingCount++;
                        else if (mState === 'Unpaid') unpaidCount++;
                      });

                      return (
                        <div
                          key={ledger._id}
                          onClick={() => setSelectedLedger(ledger)}
                          className={`glass-panel p-4 rounded-2xl border border-dark-800/80 hover:border-dark-750 flex flex-col gap-3.5 transition cursor-pointer ${
                            isSelected ? 'bg-primary-600/5 border-l-2 border-l-primary-500' : 'bg-dark-900/10'
                          }`}
                        >
                          {/* Student details top header */}
                          <div className="flex justify-between items-start">
                            <div className="flex items-center gap-2.5">
                              <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-primary-600/35 to-indigo-500/20 border border-primary-500/10 flex items-center justify-center font-bold text-white text-[11px] font-outfit uppercase">
                                {(ledger.student_id?.name || '?')[0]}
                              </div>
                              <div>
                                <h4 className="font-bold text-white text-xs">{ledger.student_id?.name || 'Unknown Student'}</h4>
                                <p className="text-[9px] text-slate-450 font-mono mt-0.5">Roll: {ledger.student_id?.roll_number || 'N/A'}</p>
                              </div>
                            </div>
                            <span className="px-2 py-0.5 rounded-lg bg-dark-950/60 border border-dark-800 text-[9px] text-slate-400 font-bold tracking-wider font-mono">
                              Class {ledger.student_id?.class_level || 'N/A'}
                            </span>
                          </div>

                          {/* Quick summary numbers bar (or Free Tier badge) */}
                          {ledger.student_id?.is_free_tier ? (
                            <div className="py-2 px-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-center text-[10px] font-bold uppercase tracking-wider text-emerald-400">
                              Free Tier / Tuition Exempt
                            </div>
                          ) : (
                          <>
                          <div className="grid grid-cols-3 gap-2 py-2 px-2.5 rounded-xl bg-dark-950/40 border border-dark-850/80 text-center text-[9px] font-bold uppercase tracking-wider select-none font-mono">
                            <div>
                              <span className="text-slate-500 block mb-0.5">Paid</span>
                              <span className="text-emerald-400 text-[10px]">{paidCount}m</span>
                            </div>
                            <div className="border-x border-dark-850/60">
                              <span className="text-slate-500 block mb-0.5">Pending</span>
                              <span className="text-amber-400 text-[10px]">{pendingCount}m</span>
                            </div>
                            <div>
                              <span className="text-slate-500 block mb-0.5">Unpaid</span>
                              <span className="text-rose-400 text-[10px]">{unpaidCount}m</span>
                            </div>
                          </div>

                          {/* 12-Month Matrix status indicators grid */}
                          <div className="space-y-1.5">
                            <span className="text-[8px] font-black uppercase tracking-widest text-slate-500 font-mono">12-Month Matrix</span>
                            <div className="grid grid-cols-6 gap-1">
                              {ledger.months.map((m) => {
                                const mState = getMonthDisplayState(
                                  m,
                                  ledger.student_id?.effective_billing_mode || campusBillingMode,
                                  ledger.year,
                                  ledger.student_id
                                );
                                return (
                                <span
                                  key={m.month_name}
                                  title={`${m.month_name}: ${mState}`}
                                  className={`h-5 rounded flex items-center justify-center text-[7.5px] font-extrabold transition duration-150 ${
                                    mState === 'Paid'
                                      ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                                      : mState === 'Partial/Pending'
                                        ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                                        : mState === 'Running'
                                          ? 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
                                          : mState === 'Upcoming' || mState === 'Not Applicable'
                                            ? 'bg-dark-900/80 text-slate-500 border border-dark-800'
                                            : 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                                  }`}
                                >
                                  {m.month_name.substring(0, 3)}
                                </span>
                                );
                              })}
                            </div>
                          </div>
                          </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Right Column (Single Ledger Detail & Actions) */}
            <div className="space-y-6" ref={detailPanelRef}>
              {selectedLedger ? (
                <div className="glass-panel p-4 sm:p-6 rounded-2xl border border-dark-800 space-y-6 relative overflow-hidden">
                  <div className="absolute -top-20 -right-20 w-40 h-40 rounded-full bg-primary-600/5 blur-[50px]" />
                  <div className="flex justify-between items-start border-b border-dark-800 pb-4">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-primary-600 to-indigo-400 flex items-center justify-center font-bold text-white text-sm font-outfit shadow-md">
                        {((selectedLedger.student_id?.name || '?')[0]).toUpperCase()}
                      </div>
                      <div>
                        <h3 className="text-base font-extrabold text-white font-outfit">{selectedLedger.student_id?.name || 'Unknown Student'}</h3>
                        <p className="text-slate-455 text-[10px] mt-0.5 font-mono flex items-center gap-1.5">
                          <span>Roll: {selectedLedger.student_id?.roll_number || 'N/A'} • Class {selectedLedger.student_id?.class_level || 'N/A'}</span>
                          {selectedLedger.student_id?.is_free_tier && (
                            <span className="px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 font-sans font-bold text-[9px]">Free Tier</span>
                          )}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedLedger(null)}
                      className="p-2 rounded-lg bg-dark-900 border border-dark-850 hover:bg-dark-800 text-slate-500 hover:text-white transition lg:hidden"
                      title="Close panel"
                    >
                      <X size={16} />
                    </button>
                  </div>

                  {/* Student Stats Summary Strip & Billing Mode Selector */}
                  {!selectedLedger.student_id?.is_free_tier && (
                    <div className="p-3 rounded-xl bg-dark-900/60 border border-dark-800 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Student Billing Mode</span>
                        <span className="text-[10px] font-mono text-sky-300">
                          Effective: {(selectedLedger.student_id?.effective_billing_mode || campusBillingMode).toUpperCase()}
                          {selectedLedger.student_id?.active_billing_month ? ` (${selectedLedger.student_id.active_billing_month})` : ''}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-1.5 bg-dark-950/80 p-1 rounded-lg border border-dark-850">
                        {[
                          { val: 'inherit', label: 'Campus Default' },
                          { val: 'prepaid', label: 'Prepaid' },
                          { val: 'postpaid', label: 'Postpaid' }
                        ].map(opt => (
                          <button
                            key={opt.val}
                            type="button"
                            disabled={updatingBillingMode}
                            onClick={() => handleUpdateStudentBillingMode(selectedLedger.student_id?._id, opt.val)}
                            className={`flex items-center justify-center whitespace-nowrap py-1.5 px-2 rounded text-[9px] font-extrabold uppercase tracking-wide transition ${
                              (selectedLedger.student_id?.fee_billing_mode || 'inherit') === opt.val
                                ? 'bg-primary-600 text-white shadow-sm'
                                : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {selectedLedger.student_id?.is_free_tier ? (
                    <div className="p-3.5 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-center select-none font-outfit shrink-0">
                      <span className="text-[10px] text-indigo-300 block uppercase font-bold tracking-wider">Fee Exemption Status</span>
                      <span className="text-xs font-extrabold text-indigo-200 mt-0.5 block">Free Tier Student — Exempt from monthly tuition fee</span>
                    </div>
                  ) : selectedLedgerStats && (
                    <div className={`grid ${selectedLedgerStats.notDue > 0 ? 'grid-cols-4' : 'grid-cols-3'} gap-2 p-3 rounded-xl bg-dark-900/50 border border-dark-800 text-center select-none font-outfit shrink-0`}>
                      <div className="border-r border-dark-800/80">
                        <span className="text-[10px] text-slate-500 block uppercase font-bold tracking-wider">Paid</span>
                        <span className="text-sm font-extrabold text-emerald-400 mt-0.5 block">{selectedLedgerStats.paid} / 12</span>
                      </div>
                      <div className="border-r border-dark-800/80">
                        <span className="text-[10px] text-slate-500 block uppercase font-bold tracking-wider">Pending</span>
                        <span className="text-sm font-extrabold text-amber-400 mt-0.5 block">{selectedLedgerStats.pending} / 12</span>
                      </div>
                      <div className={selectedLedgerStats.notDue > 0 ? 'border-r border-dark-800/80' : ''}>
                        <span className="text-[10px] text-slate-500 block uppercase font-bold tracking-wider">{selectedLedgerStats.notDue > 0 ? 'Due' : 'Unpaid'}</span>
                        <span className="text-sm font-extrabold text-rose-400 mt-0.5 block">{selectedLedgerStats.unpaid} / 12</span>
                      </div>
                      {selectedLedgerStats.notDue > 0 && (
                        <div>
                          <span className="text-[10px] text-slate-500 block uppercase font-bold tracking-wider">Not Due</span>
                          <span className="text-sm font-extrabold text-sky-400 mt-0.5 block">{selectedLedgerStats.notDue} / 12</span>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Prior Session Arrears Card (Staff) */}
                  {(selectedLedger.arrears_balance > 0 || selectedLedger.arrears_status === 'Pending' || selectedLedger.arrears_status === 'Cleared') && (
                    <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/25 space-y-2.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-amber-300 uppercase tracking-wider text-[10px]">Prior Session Arrears</span>
                        <span className={`px-2 py-0.5 rounded text-[9px] font-extrabold uppercase ${
                          selectedLedger.arrears_status === 'Cleared'
                            ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                            : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                        }`}>
                          {selectedLedger.arrears_status}
                        </span>
                      </div>
                      <div className="flex justify-between font-mono text-[11px]">
                        <span className="text-slate-300">Total: ₹{(selectedLedger.arrears_balance || 0).toLocaleString()}</span>
                        <span className="text-emerald-400">Paid: ₹{(selectedLedger.arrears_paid || 0).toLocaleString()}</span>
                        <span className="text-rose-400 font-bold">
                          Due: ₹{Math.max(0, (selectedLedger.arrears_balance || 0) - (selectedLedger.arrears_paid || 0)).toLocaleString()}
                        </span>
                      </div>
                      {selectedLedger.arrears_status === 'Pending' && (
                        <div className="flex gap-2 pt-1">
                          <button
                            type="button"
                            disabled={settlingArrears}
                            onClick={() => handleArrearsAction('pay')}
                            className="flex-1 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[10px] uppercase disabled:opacity-50"
                          >
                            Settle Full Due
                          </button>
                          <button
                            type="button"
                            disabled={settlingArrears}
                            onClick={() => handleArrearsAction('waive')}
                            className="px-3 py-1.5 rounded-lg bg-dark-900 border border-dark-700 hover:text-white text-slate-300 font-bold text-[10px] uppercase disabled:opacity-50"
                          >
                            Waive
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Monthly List with status indicator borders */}
                  <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
                    {selectedLedger.student_id?.is_free_tier ? (
                      <div className="p-6 rounded-2xl bg-dark-900/40 border border-dark-850 text-center text-slate-400 text-xs space-y-1">
                        <CheckCircle size={24} className="mx-auto text-indigo-400 mb-2" />
                        <p className="font-semibold text-white">Student in Free Tier</p>
                        <p className="text-slate-500 text-[11px]">Monthly fee ledger tracking and payment collection are bypassed.</p>
                      </div>
                    ) : (
                      selectedLedger.months.map((m) => {
                        const effMode = selectedLedger.student_id?.effective_billing_mode || campusBillingMode;
                        const mState = getMonthDisplayState(m, effMode, selectedLedger.year, selectedLedger.student_id);
                        const indicatorBorder = mState === 'Paid'
                          ? 'border-l-2 border-l-emerald-500/60'
                          : mState === 'Partial/Pending'
                            ? 'border-l-2 border-l-amber-500/60'
                            : mState === 'Running'
                              ? 'border-l-2 border-l-sky-500/60'
                              : mState === 'Upcoming' || mState === 'Not Applicable'
                                ? 'border-l-2 border-l-slate-700/60'
                                : 'border-l-2 border-l-rose-500/60';
                        return (
                          <div key={m.month_name} className={`flex justify-between items-center p-3 rounded-xl bg-dark-900/50 border border-dark-900/80 transition hover:border-dark-750 ${indicatorBorder}`}>
                            <div>
                              <span className="text-xs text-white font-semibold">{m.month_name}</span>
                              {m.status === 'Paid' && (
                                <span className="text-[9px] text-slate-500 block mt-0.5 font-mono">Receipt: {m.receipt_id}</span>
                              )}
                            </div>
                            <div className="flex items-center gap-2.5">
                              <span className={`px-2 py-0.5 rounded text-[9px] font-extrabold tracking-wide uppercase ${
                                mState === 'Paid' 
                                  ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' 
                                  : mState === 'Partial/Pending'
                                    ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                                    : mState === 'Running'
                                      ? 'bg-sky-500/10 text-sky-300 border border-sky-500/25'
                                      : mState === 'Upcoming' || mState === 'Not Applicable'
                                        ? 'bg-dark-900/80 text-slate-500 border border-dark-800'
                                        : 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                              }`}>
                                {mState === 'Running' ? 'Running (Postpaid)' : mState}
                              </span>
                              <button
                                onClick={() => {
                                  setPayingMonth(m.month_name);
                                  setManualForm({
                                    status: m.status,
                                    amount_paid: m.amount_paid || (selectedLedger.student_id?.is_free_tier ? 0 : (selectedLedger.student_id?.monthly_fee || 0)),
                                    transaction_method: m.transaction_method || 'Cash Payment',
                                    receipt_id: m.receipt_id || `REC-${Date.now().toString().substring(6)}`
                                  });
                                  setShowManualModal(true);
                                }}
                                className="p-1 rounded bg-dark-900 hover:bg-dark-850 border border-dark-800 text-slate-400 hover:text-white transition"
                                title="Manual Adjust"
                              >
                                <Sliders size={12} />
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              ) : (
                <div className="glass-panel p-8 rounded-2xl border border-dark-800 text-center py-24 text-slate-500 text-sm">
                  <Activity className="mx-auto text-dark-800 mb-3" size={36} />
                  <span>Select a student to inspect their 12-month accounting matrix</span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* --- STUDENT PORTAL LAYOUT --- */}
      {user.role === 'Student' && !loading && !selectedLedger && (
        <div className="glass-panel p-8 sm:p-12 rounded-3xl border border-dark-800 text-center max-w-2xl mx-auto space-y-3 shadow-2xl my-6">
          <AlertTriangle size={28} className="text-amber-400 mx-auto" />
          <h2 className="text-lg font-bold text-white font-outfit">Fee Ledger Unavailable</h2>
          <p className="text-slate-400 text-xs leading-relaxed max-w-md mx-auto">
            Your student profile is not linked to a tuition ledger yet. Please contact your institution administrator to bind your account.
          </p>
        </div>
      )}

      {user.role === 'Student' && selectedLedger && (
        (selectedLedger.student_id?.is_free_tier || user.studentProfile?.is_free_tier) ? (
          <div className="glass-panel p-8 sm:p-12 rounded-3xl border border-indigo-500/20 text-center max-w-2xl mx-auto space-y-4 shadow-2xl bg-gradient-to-b from-indigo-950/20 to-dark-950 my-6">
            <div className="w-14 h-14 rounded-2xl bg-indigo-500/20 border border-indigo-500/30 text-indigo-400 flex items-center justify-center mx-auto text-2xl font-bold">
              <CheckCircle size={28} className="text-indigo-400" />
            </div>
            <h2 className="text-xl font-bold text-white font-outfit">Free Tier Student Account</h2>
            <p className="text-slate-400 text-xs leading-relaxed max-w-md mx-auto">
              You are registered under the <span className="text-indigo-400 font-semibold">Free Tier</span>. Payment status tracking and tuition fee payments are disabled for your account.
            </p>
            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-300 text-xs font-semibold">
              <CheckCircle size={16} />
              <span>Full Tuition Fee Exempted</span>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          {/* Left Column (12 Month Grid Cards) */}
          <div className="lg:col-span-2 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2">
              <h2 className="text-white text-base font-bold font-outfit">Rolling Tuition Calendar Ledger</h2>
              {studentBillingMeta && (
                <span className={`px-2.5 py-1 rounded-lg text-[10px] font-extrabold uppercase tracking-wider border w-fit ${
                  studentBillingMeta.effective_billing_mode === 'postpaid'
                    ? 'bg-sky-500/15 text-sky-300 border-sky-500/25'
                    : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/25'
                }`}>
                  {studentBillingMeta.effective_billing_mode === 'postpaid'
                    ? `Postpaid Cycle • Active Bill: ${studentBillingMeta.active_billing_month}`
                    : `Prepaid Cycle • Active Bill: ${studentBillingMeta.active_billing_month}`}
                </span>
              )}
            </div>

            {(selectedLedger.arrears_balance > 0 || selectedLedger.arrears_status === 'Pending' || selectedLedger.arrears_status === 'Cleared') && (
              <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/25 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-amber-300 block">Prior Session Arrears Carry-Forward</span>
                  <span className="font-mono text-white font-bold">
                    Remaining Due: ₹{Math.max(0, (selectedLedger.arrears_balance || 0) - (selectedLedger.arrears_paid || 0)).toLocaleString()}
                  </span>
                  <span className="text-[10px] text-slate-400 ml-2 font-mono">
                    (Total ₹{(selectedLedger.arrears_balance || 0).toLocaleString()} • Paid ₹{(selectedLedger.arrears_paid || 0).toLocaleString()})
                  </span>
                </div>
                <span className={`px-2.5 py-1 rounded-lg text-[10px] font-extrabold uppercase w-fit ${
                  selectedLedger.arrears_status === 'Cleared'
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                    : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                }`}>
                  {selectedLedger.arrears_status}
                </span>
              </div>
            )}
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {selectedLedger.months.map((m) => {
                const effMode = studentBillingMeta?.effective_billing_mode || campusBillingMode;
                const mState = getMonthDisplayState(m, effMode, selectedLedger.year, selectedLedger.student_id);
                const statusBorder = mState === 'Paid'
                  ? 'border-l-4 border-l-emerald-500 shadow-emerald-950/5'
                  : mState === 'Partial/Pending'
                    ? 'border-l-4 border-l-amber-500 shadow-amber-950/5'
                    : mState === 'Running'
                      ? 'border-l-4 border-l-sky-500 shadow-sky-950/5'
                      : mState === 'Upcoming' || mState === 'Not Applicable'
                        ? 'border-l-4 border-l-slate-700 shadow-slate-950/5'
                        : 'border-l-4 border-l-rose-500 shadow-rose-950/5';
                return (
                  <div key={m.month_name} className={`glass-panel p-5 rounded-2xl border border-dark-800 flex justify-between items-center relative overflow-hidden transition-all duration-300 hover:border-dark-700 hover:scale-[1.01] hover:shadow-xl ${statusBorder}`}>
                    <div className="space-y-2">
                      <h4 className="text-sm font-extrabold text-white font-outfit">{m.month_name}</h4>
                      <div>
                        <span className="text-[9px] text-slate-450 block uppercase tracking-wider font-bold">Payment Status</span>
                        <span className={`px-2 py-0.5 rounded text-[9px] font-extrabold tracking-wide uppercase inline-block mt-1 ${
                          mState === 'Paid' 
                            ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' 
                            : mState === 'Partial/Pending'
                              ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                              : mState === 'Running'
                                ? 'bg-sky-500/15 text-sky-300 border border-sky-500/25'
                                : mState === 'Upcoming' || mState === 'Not Applicable'
                                  ? 'bg-dark-900/80 text-slate-500 border border-dark-800'
                                  : 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                        }`}>
                          {mState === 'Running' ? 'Running (Postpaid)' : mState}
                        </span>
                      </div>
                    </div>
                    
                    <div className="text-right flex flex-col items-end gap-3 select-none">
                      <span className="text-base font-extrabold text-white font-outfit font-mono">₹{(m.amount_paid || (selectedLedger.student_id?.is_free_tier ? 0 : (selectedLedger.student_id?.monthly_fee || 0))).toLocaleString()}</span>
                      {mState === 'Not Applicable' ? (
                        <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider">Not Enrolled</span>
                      ) : m.status !== 'Paid' ? (
                        <button
                          onClick={() => {
                            setPayingMonth(m.month_name);
                            setShowPayModal(true);
                          }}
                          className="px-3.5 py-1.5 rounded-lg bg-primary-600 hover:bg-primary-500 active:bg-primary-700 text-white font-bold text-[10px] uppercase tracking-wide transition duration-150 flex items-center gap-1.5 shadow-md hover:shadow-primary-500/10"
                        >
                          <CreditCard size={12} />
                          <span>Pay Fee</span>
                        </button>
                      ) : (
                        <span className="text-[10px] text-emerald-400 flex items-center gap-1 font-bold uppercase tracking-wider">
                          <CheckCircle size={12} className="text-emerald-400" />
                          <span>Cleared</span>
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right Column (Personal Invoice logs) */}
          <div className="glass-panel p-4 sm:p-6 rounded-2xl border border-dark-800 space-y-6">
            <h3 className="text-white text-base font-bold font-outfit mb-3 flex items-center gap-2">
              <FileText className="text-primary-500" size={18} />
              <span>Receipt Logs</span>
            </h3>
            
            <div className="space-y-3 max-h-[30rem] overflow-y-auto pr-1">
              {selectedLedger.months.filter(m => m.status === 'Paid').length > 0 ? (
                selectedLedger.months.filter(m => m.status === 'Paid').map((m) => (
                  <div key={m.month_name} className="p-4 rounded-xl bg-dark-900/50 border border-dark-850 space-y-3">
                    <div className="flex justify-between items-center pb-2 border-b border-dark-800">
                      <span className="text-xs font-bold text-white">{m.month_name} Invoice</span>
                      <span className="text-[10px] text-slate-500 font-mono">{m.receipt_id}</span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-[10px]">
                      <div>
                        <span className="text-slate-500 block">Amount Paid</span>
                        <span className="font-bold text-white font-mono">₹{(m.amount_paid || 0).toLocaleString()}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Method</span>
                        <span className="text-slate-350">{m.transaction_method || 'N/A'}</span>
                      </div>
                      <div className="col-span-2">
                        <span className="text-slate-500 block">Settlement Date</span>
                        <span className="text-slate-350">{m.payment_date ? new Date(m.payment_date).toLocaleString() : 'N/A'}</span>
                      </div>
                    </div>
                  </div>
                ))
              ) : (
                <div className="text-center py-12 text-slate-500 text-xs">
                  No payment receipts recorded yet.
                </div>
              )}
            </div>
          </div>
        </div>
      ))}

      {/* --- MOCK ONLINE PAYMENT OR CASH INSTRUCTIONS MODAL (For Student portal fee payments) --- */}
      {showPayModal && selectedLedger && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm px-4">
          <div className="glass-panel w-full max-w-md max-h-[85dvh] flex flex-col rounded-2xl border border-dark-800 overflow-hidden shadow-2xl relative animate-scaleUp">
            <div className="p-4 sm:p-5 border-b border-dark-800 flex justify-between items-center shrink-0">
              <h3 className="text-base font-bold text-white font-outfit flex items-center gap-2">
                <CreditCard className="text-primary-500" size={18} />
                <span>Settle Tuition Fee - {payingMonth}</span>
              </h3>
              <button onClick={() => { setShowPayModal(false); setPaymentType('online'); }} className="text-slate-500 hover:text-white transition">
                <X size={20} />
              </button>
            </div>
            
            <div className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1 overscroll-contain">
              <div className="flex justify-between items-center p-3.5 rounded-xl bg-dark-900 border border-dark-850">
                <div>
                  <span className="text-slate-400 text-[10px] block uppercase font-bold tracking-wider">Fee Description</span>
                  <span className="font-bold text-white text-xs mt-0.5 block">{payingMonth} Tuition Fee</span>
                </div>
                <span className="text-base font-bold text-white font-outfit font-mono">₹{(selectedLedger.student_id?.is_free_tier ? 0 : (selectedLedger.student_id?.monthly_fee || 0)).toLocaleString()}</span>
              </div>

              {/* Tab Selector */}
              <div className="flex gap-2 bg-dark-950 p-1 rounded-lg border border-dark-850">
                <button
                  type="button"
                  onClick={() => setPaymentType('online')}
                  className={`flex-1 py-1.5 rounded-md text-xs font-bold transition flex items-center justify-center gap-1.5 ${
                    paymentType === 'online'
                      ? 'bg-primary-600 text-white'
                      : 'text-slate-500 hover:text-slate-350'
                  }`}
                >
                  <Activity size={12} />
                  <span>Stripe Checkout</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentType('cash')}
                  className={`flex-1 py-1.5 rounded-md text-xs font-bold transition flex items-center justify-center gap-1.5 ${
                    paymentType === 'cash'
                      ? 'bg-primary-600 text-white'
                      : 'text-slate-500 hover:text-slate-350'
                  }`}
                >
                  <AlertTriangle size={12} />
                  <span>Cash Payment</span>
                </button>
              </div>

              {/* Online payment instructions view */}
              {paymentType === 'online' ? (
                <div className="space-y-4 animate-fadeIn">
                  <div className="p-5 rounded-2xl bg-rose-500/5 border border-rose-500/20 text-center space-y-3.5 shadow-md relative overflow-hidden">
                    <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_120%,rgba(244,63,94,0.05),transparent)] pointer-events-none" />
                    <div className="w-12 h-12 rounded-full bg-rose-500/10 text-rose-450 border border-rose-500/20 flex items-center justify-center text-xl mx-auto shadow-sm">
                      ⚠️
                    </div>
                    <div className="space-y-1 relative z-10">
                      <h4 className="text-xs font-bold text-white uppercase tracking-wider font-outfit">Online Transactions Restricted</h4>
                      <p className="text-[10.5px] text-slate-400 font-medium font-sans leading-relaxed px-1">
                        Online checkouts are currently locked for this portal account. Please visit the institution's main desk during operating hours to settle fees in cash or request direct billing support.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled
                    className="w-full py-2.5 rounded-xl bg-dark-950 border border-dark-850/80 text-slate-500 font-bold text-xs text-center cursor-not-allowed select-none border-dashed"
                  >
                    Gateway Payments Offline
                  </button>
                </div>
              ) : (
                /* Cash offline instructions view */
                <div className="space-y-4 animate-fadeIn">
                  <div className="p-4 rounded-xl bg-amber-500/5 border border-amber-500/20 space-y-2">
                    <p className="text-xs text-amber-400 font-bold flex items-center gap-1.5 font-outfit">
                      <span>Office Hours Operating Desk</span>
                    </p>
                    <p className="text-[11px] text-slate-300 leading-relaxed">
                      Please settle the tuition fees directly at the cash register counters. Receipts are generated dynamically by accounting admin staff upon settlement.
                    </p>
                  </div>
                  <div className="text-[10px] text-slate-400 space-y-1 font-mono">
                    <p>• Desk Hours: Mon - Fri (09:00 AM - 04:00 PM)</p>
                    <p>• Accepted Methods: Cash, Cheques, Bank Transfers</p>
                  </div>
                  <button 
                    type="button"
                    onClick={() => { setShowPayModal(false); setPaymentType('online'); }}
                    className="w-full py-2.5 rounded-lg bg-dark-900 border border-dark-850 hover:bg-dark-800 text-slate-400 hover:text-white transition font-semibold text-xs text-center"
                  >
                    Understood & Dismiss
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* --- MANUAL PAYMENT EDIT DIALOG (For SuperAdmin / Teacher overrides) --- */}
      {showManualModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm px-4">
          <div className="glass-panel w-full max-w-md max-h-[85dvh] flex flex-col rounded-2xl border border-dark-800 overflow-hidden shadow-2xl relative animate-scaleUp">
            <div className="p-4 sm:p-6 border-b border-dark-800 flex justify-between items-center shrink-0">
              <h3 className="text-base font-bold text-white font-outfit">Adjust Month Standing - {payingMonth}</h3>
              <button onClick={() => setShowManualModal(false)} className="text-slate-500 hover:text-white transition">
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleManualOverride} className="p-4 sm:p-6 space-y-4 overflow-y-auto flex-1 overscroll-contain">
              <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1.5">Accounting Flag</label>
                <select
                  value={manualForm.status}
                  onChange={(e) => setManualForm({ ...manualForm, status: e.target.value })}
                  className="w-full px-3 py-2.5 rounded-lg bg-dark-900 border border-dark-850 text-white text-xs outline-none focus:border-primary-500"
                >
                  <option value="Paid">Paid (Completed)</option>
                  <option value="Unpaid">Unpaid (Defaulter)</option>
                  <option value="Partial/Pending">Partial/Pending Payment</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1.5">Transaction Amount (₹)</label>
                <input
                  type="number"
                  required
                  value={manualForm.amount_paid}
                  onChange={(e) => setManualForm({ ...manualForm, amount_paid: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-lg bg-dark-900 border border-dark-850 text-white text-xs outline-none focus:border-primary-500 font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1.5">Receipt ID</label>
                <input
                  type="text"
                  value={manualForm.receipt_id}
                  onChange={(e) => setManualForm({ ...manualForm, receipt_id: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-lg bg-dark-900 border border-dark-850 text-white text-xs outline-none focus:border-primary-500 font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1.5">Method Description</label>
                <input
                  type="text"
                  value={manualForm.transaction_method}
                  onChange={(e) => setManualForm({ ...manualForm, transaction_method: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-lg bg-dark-900 border border-dark-850 text-white text-xs outline-none focus:border-primary-500"
                />
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-dark-800">
                <button 
                  type="button" 
                  onClick={() => setShowManualModal(false)}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-dark-900 border border-dark-850 text-slate-400 hover:text-white transition"
                >
                  Cancel
                </button>
                <button 
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-primary-600 hover:bg-primary-500 text-white transition"
                >
                  {submitting ? 'Updating...' : 'Apply Overrides'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default FeeLedgerPanel;
