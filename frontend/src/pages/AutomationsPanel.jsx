import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { isSafeExternalUrl } from '../utils/url';
import { getTodayIST } from '../utils/istDate';
import { 
  Settings, 
  CheckCircle, 
  AlertTriangle, 
  Activity, 
  TrendingUp,
  Mail,
  GraduationCap,
  Trash2,
  Eye,
  RotateCcw
} from 'lucide-react';

const normalizeChapterName = (name) => {
  if (!name) return 'GENERAL';
  let str = name.trim();

  // Split by common delimiters like ':', '-', '|' and take the first part
  const separators = /[:\-|]/;
  const parts = str.split(separators);
  if (parts.length > 1) {
    str = parts[0].trim();
  }

  // Standardize "Ch-1", "Ch. 1", "Chap 1", "Chapter 01" to "CHAPTER 1"
  const chapterRegex = /^(chapter|ch|chap|unit|lesson|module)[.\s-]*0*(\d+)/i;
  const match = str.match(chapterRegex);
  if (match) {
    const type = match[1].toUpperCase();
    const num = match[2];
    const standardType = ['CH', 'CHAP', 'CHAPTER'].includes(type) ? 'CHAPTER' : type;
    return `${standardType} ${num}`;
  }

  return str.toUpperCase();
};

const AutomationsPanel = () => {
  const [loading, setLoading] = useState(true);
  const [progressData, setProgressData] = useState([]);

  // Selected class for syllabus tracking
  const [syllabusClass, setSyllabusClass] = useState('');
  const [classes, setClasses] = useState([]);

  // Class Management State
  const [newClassName, setNewClassName] = useState('');
  const [classError, setClassError] = useState('');
  const [classSuccess, setClassSuccess] = useState('');
  const [addingClass, setAddingClass] = useState(false);

  // Core System State
  const [systemMetrics, setSystemMetrics] = useState(null);
  const [loadingMetrics, setLoadingMetrics] = useState(false);
  const [triggeringNag, setTriggeringNag] = useState(false);
  const [triggeringAttendance, setTriggeringAttendance] = useState(false);
  const [triggeringProgress, setTriggeringProgress] = useState(false);
  const [progressReportsLog, setProgressReportsLog] = useState([]);
  const [systemMessage, setSystemMessage] = useState('');
  const [systemError, setSystemError] = useState('');

  // Custom Email Dispatcher States
  const [studentsList, setStudentsList] = useState([]);
  const [loadingStudentsList, setLoadingStudentsList] = useState(false);
  const [emailTarget, setEmailTarget] = useState('class'); // 'class' or 'student'
  const [emailClassLevel, setEmailClassLevel] = useState('');
  const [emailStudentId, setEmailStudentId] = useState('');
  const [emailSubject, setEmailSubject] = useState('');
  const [emailBody, setEmailBody] = useState('');
  const [dispatchingEmail, setDispatchingEmail] = useState(false);
  const [emailSuccess, setEmailSuccess] = useState('');
  const [emailError, setEmailError] = useState('');

  // Monthly Progress Report Target States
  const [reportTarget, setReportTarget] = useState('all'); // 'all' | 'class' | 'student'
  const [reportClassLevel, setReportClassLevel] = useState('');
  const [reportStudentId, setReportStudentId] = useState('');

  // Student Promotion States (2.0)
  const istToday = getTodayIST();
  const istYearNum = Number(istToday.slice(0, 4));
  const istMonthNum = Number(istToday.slice(5, 7));
  const defaultPromoYear = istMonthNum >= 4 ? istYearNum + 1 : istYearNum;

  const [promoMode, setPromoMode] = useState('campus'); // 'campus' | 'class' | 'student'
  const [promoSourceClass, setPromoSourceClass] = useState('');
  const [promoStudentId, setPromoStudentId] = useState('');
  const [promoTargetClass, setPromoTargetClass] = useState('');
  const [promoStatus, setPromoStatus] = useState('Promoted');
  const [promoNewYear, setPromoNewYear] = useState(defaultPromoYear);
  const [promoNewMonthlyFee, setPromoNewMonthlyFee] = useState('');
  const [campusMappings, setCampusMappings] = useState([]);
  const [perStudentDecisions, setPerStudentDecisions] = useState({});
  const [carryForwardArrears, setCarryForwardArrears] = useState(true);
  const [clearGraduatedBiometrics, setClearGraduatedBiometrics] = useState(true);
  const [removeGraduatedFromBatches, setRemoveGraduatedFromBatches] = useState(true);
  const [promoPreview, setPromoPreview] = useState(null);
  const [previewingPromo, setPreviewingPromo] = useState(false);
  const [executingPromo, setExecutingPromo] = useState(false);
  const [promoSuccess, setPromoSuccess] = useState('');
  const [promoError, setPromoError] = useState('');
  const [promoBatches, setPromoBatches] = useState([]);
  const [rollingBackBatchId, setRollingBackBatchId] = useState(null);

  const fetchStudentsList = async () => {
    setLoadingStudentsList(true);
    try {
      const res = await axios.get('/api/students?limit=2000&status=Active');
      if (res.data.success) {
        setStudentsList(res.data.data || []);
      }
    } catch (err) {
      console.error('Failed to fetch students list:', err);
    } finally {
      setLoadingStudentsList(false);
    }
  };

  const fetchPromotionBatches = async () => {
    try {
      const res = await axios.get('/api/students/promote/batches');
      if (res.data.success) {
        setPromoBatches(res.data.data || []);
      }
    } catch (err) {
      console.error('Failed to fetch promotion batches:', err);
    }
  };

  useEffect(() => {
    if (classes.length > 0) {
      setEmailClassLevel(prev => (prev && classes.includes(prev) ? prev : classes[0]));
      setReportClassLevel(prev => (prev && classes.includes(prev) ? prev : classes[0]));
      setPromoSourceClass(prev => (prev && classes.includes(prev) ? prev : classes[0]));
      setPromoTargetClass(prev => (prev && (prev === 'GRADUATED' || classes.includes(prev)) ? prev : (classes[1] || 'GRADUATED')));

      // Auto-build top-down campus mappings (highest class -> GRADUATED, each lower -> next higher)
      const topDown = [...classes].reverse().map((cls) => {
        const idx = classes.indexOf(cls);
        const nextCls = idx >= 0 && idx < classes.length - 1 ? classes[idx + 1] : 'GRADUATED';
        return {
          sourceClass: cls,
          targetClass: nextCls,
          newMonthlyFee: ''
        };
      });
      setCampusMappings(topDown);
    }
  }, [classes]);

  useEffect(() => {
    setPerStudentDecisions({});
    setPromoPreview(null);
  }, [promoSourceClass, promoTargetClass, promoStatus, promoMode]);

  useEffect(() => {
    if (studentsList.length > 0) {
      setEmailStudentId(prev => (prev && studentsList.some(s => s._id === prev) ? prev : studentsList[0]._id));
      setReportStudentId(prev => (prev && studentsList.some(s => s._id === prev) ? prev : studentsList[0]._id));
      setPromoStudentId(prev => (prev && studentsList.some(s => s._id === prev) ? prev : studentsList[0]._id));
    }
  }, [studentsList]);

  const handleSendCustomEmail = async (e) => {
    e.preventDefault();
    setEmailError('');
    setEmailSuccess('');
    
    if (!emailSubject.trim() || !emailBody.trim()) {
      setEmailError('Please enter both subject and body.');
      return;
    }
    
    if (emailTarget === 'class' && !emailClassLevel) {
      setEmailError('Please select a target class.');
      return;
    }
    
    if (emailTarget === 'student' && !emailStudentId) {
      setEmailError('Please select a target student.');
      return;
    }
    
    setDispatchingEmail(true);
    try {
      const payload = {
        target: emailTarget,
        subject: emailSubject.trim(),
        body: emailBody.trim(),
        class_level: emailTarget === 'class' ? emailClassLevel : undefined,
        student_id: emailTarget === 'student' ? emailStudentId : undefined
      };
      
      const res = await axios.post('/api/automations/send-custom-email', payload);
      if (res.data.success) {
        setEmailSuccess(res.data.message || 'Announcement email sent successfully!');
        setEmailSubject('');
        setEmailBody('');
      }
    } catch (err) {
      setEmailError(err.response?.data?.message || 'Failed to dispatch custom email.');
    } finally {
      setDispatchingEmail(false);
    }
  };

  const buildPromotionPayload = () => {
    if (!promoNewYear) {
      throw new Error('Please specify the new academic year.');
    }

    if (promoMode === 'campus') {
      if (campusMappings.length === 0) {
        throw new Error('No class mappings configured.');
      }
      return {
        classMappings: campusMappings.map(m => ({
          sourceClass: m.sourceClass,
          targetClass: m.targetClass,
          promotionStatus: m.targetClass === 'GRADUATED' ? 'Graduated' : 'Promoted',
          newMonthlyFee: m.newMonthlyFee !== '' ? Number(m.newMonthlyFee) : undefined
        })),
        newAcademicYear: Number(promoNewYear),
        carryForwardArrears,
        clearGraduatedBiometrics,
        removeGraduatedFromBatches
      };
    }

    if (promoMode === 'class') {
      if (!promoSourceClass) throw new Error('Please select the source class.');
      if (!promoTargetClass) throw new Error('Please select the target class.');
      if (promoStatus === 'Promoted' && promoSourceClass === promoTargetClass) {
        const hasOverrides = Object.values(perStudentDecisions).some(d => d && d !== 'Promoted');
        if (!hasOverrides) {
          throw new Error('Target class must differ from source class when status is "Promoted". Choose "Retained" to keep students in the same class.');
        }
      }
      return {
        sourceClass: promoSourceClass,
        targetClass: promoTargetClass,
        promotionStatus: promoStatus,
        perStudentDecisions: Object.keys(perStudentDecisions).length > 0 ? perStudentDecisions : undefined,
        newMonthlyFee: promoNewMonthlyFee !== '' ? Number(promoNewMonthlyFee) : undefined,
        newAcademicYear: Number(promoNewYear),
        carryForwardArrears,
        clearGraduatedBiometrics,
        removeGraduatedFromBatches
      };
    }

    if (!promoStudentId) throw new Error('Please select the target student.');
    if (!promoTargetClass) throw new Error('Please select the target class.');
    const selectedStudent = studentsList.find(s => s._id === promoStudentId);
    if (promoStatus === 'Promoted' && selectedStudent && selectedStudent.class_level === promoTargetClass) {
      throw new Error(`Target class must differ from ${selectedStudent.name}'s current class (${selectedStudent.class_level}) when status is "Promoted".`);
    }
    return {
      studentIds: [promoStudentId],
      targetClass: promoTargetClass,
      promotionStatus: promoStatus,
      newMonthlyFee: promoNewMonthlyFee !== '' ? Number(promoNewMonthlyFee) : undefined,
      newAcademicYear: Number(promoNewYear),
      carryForwardArrears,
      clearGraduatedBiometrics,
      removeGraduatedFromBatches
    };
  };

  const handlePreviewPromotion = async () => {
    setPromoError('');
    setPromoSuccess('');
    setPromoPreview(null);
    let payload;
    try {
      payload = buildPromotionPayload();
    } catch (validationErr) {
      setPromoError(validationErr.message);
      return;
    }

    setPreviewingPromo(true);
    try {
      const res = await axios.post('/api/students/promote/preview', payload);
      if (res.data.success) {
        setPromoPreview(res.data.data);
      }
    } catch (err) {
      setPromoError(err.response?.data?.message || 'Failed to preview promotion impact.');
    } finally {
      setPreviewingPromo(false);
    }
  };

  const handleExecutePromotion = async (e) => {
    e.preventDefault();
    setPromoError('');
    setPromoSuccess('');

    let payload;
    try {
      payload = buildPromotionPayload();
    } catch (validationErr) {
      setPromoError(validationErr.message);
      return;
    }

    const confirmMessage = promoMode === 'campus'
      ? `Execute full-campus top-down session promotion across ${campusMappings.length} class(es) for Academic Year ${promoNewYear}? Current grades & attendance will be archived.`
      : promoMode === 'class'
        ? `Promote active students in Class ${promoSourceClass} to ${promoTargetClass} for Academic Year ${promoNewYear}? This will archive their current grades and attendance history.`
        : `Promote the selected student to ${promoTargetClass} for Academic Year ${promoNewYear}? This will archive their current grades and attendance history.`;

    if (!window.confirm(confirmMessage)) {
      return;
    }

    setExecutingPromo(true);
    try {
      const res = await axios.post('/api/students/promote', payload);
      if (res.data.success) {
        setPromoSuccess(res.data.message || 'Promotion processed successfully!');
        setPromoPreview(null);
        setPerStudentDecisions({});
        await Promise.all([
          fetchSystemMetrics(),
          fetchStudentsList(),
          fetchPromotionBatches()
        ]);
      }
    } catch (err) {
      setPromoError(err.response?.data?.message || 'Failed to execute promotion.');
    } finally {
      setExecutingPromo(false);
    }
  };

  const handleRollbackBatch = async (batchId) => {
    if (!window.confirm('Rollback this promotion batch? Students will be restored to their prior class, scores, and fee ledgers (blocked if new-session scores were already logged).')) {
      return;
    }
    setPromoError('');
    setPromoSuccess('');
    setRollingBackBatchId(batchId);
    try {
      const res = await axios.post('/api/students/promote/rollback', { promotionBatchId: batchId });
      if (res.data.success) {
        const notice = res.data.biometricNotice ? ` Note: ${res.data.biometricNotice}` : '';
        setPromoSuccess(`${res.data.message}${notice}`);
        setPromoPreview(null);
        await Promise.all([
          fetchSystemMetrics(),
          fetchStudentsList(),
          fetchPromotionBatches()
        ]);
      }
    } catch (err) {
      setPromoError(err.response?.data?.message || 'Rollback failed.');
    } finally {
      setRollingBackBatchId(null);
    }
  };

  // All state declarations consolidated at the top of the component

  const fetchSystemMetrics = async () => {
    setLoadingMetrics(true);
    setSystemError('');
    try {
      const res = await axios.get('/api/automations/status');
      if (res.data.success) {
        setSystemMetrics(res.data.data);
      }
    } catch (err) {
      setSystemError('Failed to retrieve core system status metrics.');
      console.error(err);
    } finally {
      setLoadingMetrics(false);
    }
  };

  const handleTriggerFeeNag = async () => {
    setTriggeringNag(true);
    setSystemMessage('');
    setSystemError('');
    try {
      const res = await axios.post('/api/automations/trigger-fee-nag');
      if (res.data.success) {
        setSystemMessage(res.data.message);
        await fetchSystemMetrics();
      }
    } catch (err) {
      setSystemError(err.response?.data?.message || 'Manual execution of Fee Reminder Mailer failed.');
    } finally {
      setTriggeringNag(false);
    }
  };

  const handleTriggerAttendanceAlert = async () => {
    setTriggeringAttendance(true);
    setSystemMessage('');
    setSystemError('');
    try {
      const res = await axios.post('/api/automations/trigger-attendance-alert');
      if (res.data.success) {
        setSystemMessage(res.data.message);
        await fetchSystemMetrics();
      }
    } catch (err) {
      setSystemError(err.response?.data?.message || 'Manual execution of Low Attendance Scanner failed.');
    } finally {
      setTriggeringAttendance(false);
    }
  };

  const handleTriggerProgressReport = async () => {
    setSystemMessage('');
    setSystemError('');

    if (reportTarget === 'class' && !reportClassLevel) {
      setSystemError('Please select a target class.');
      return;
    }

    if (reportTarget === 'student' && !reportStudentId) {
      setSystemError('Please select a target student.');
      return;
    }

    setTriggeringProgress(true);
    setProgressReportsLog([]);
    try {
      const payload = {
        target: reportTarget,
        class_level: reportTarget === 'class' ? reportClassLevel : undefined,
        student_id: reportTarget === 'student' ? reportStudentId : undefined
      };
      const res = await axios.post('/api/automations/trigger-progress-report', payload);
      if (res.data.success) {
        setSystemMessage(res.data.message);
        setProgressReportsLog(res.data.data || []);
        await fetchSystemMetrics();
      }
    } catch (err) {
      setSystemError(err.response?.data?.message || 'Manual execution of Progress Reports dispatch failed.');
    } finally {
      setTriggeringProgress(false);
    }
  };

  // Fetch classes on mount & fetch system status
  useEffect(() => {
    const fetchClasses = async () => {
      try {
        const res = await axios.get('/api/classes');
        if (res.data.success && Array.isArray(res.data.data)) {
          setClasses(res.data.data);
          if (res.data.data.length > 0 && !res.data.data.includes(syllabusClass)) {
            setSyllabusClass(res.data.data[0]);
          }
        }
      } catch (err) {
        console.error('Failed to fetch classes for syllabus tracker:', err);
      }
    };
    fetchClasses();
    fetchSystemMetrics();
    fetchStudentsList();
    fetchPromotionBatches();
  }, []);

  const handleAddClass = async (e) => {
    e.preventDefault();
    setClassError('');
    setClassSuccess('');
    if (!newClassName.trim()) return;

    setAddingClass(true);
    try {
      const res = await axios.post('/api/classes', { name: newClassName });
      if (res.data.success) {
        setClassSuccess(`Class ${newClassName.toUpperCase().trim()} added successfully!`);
        setNewClassName('');
        // Re-fetch classes
        const classesRes = await axios.get('/api/classes');
        if (classesRes.data.success) {
          setClasses(classesRes.data.data);
        }
        window.dispatchEvent(new Event('classesUpdated'));
      }
    } catch (err) {
      setClassError(err.response?.data?.message || 'Failed to add class level');
    } finally {
      setAddingClass(false);
    }
  };

  const handleDeleteClass = async (className) => {
    setClassError('');
    setClassSuccess('');
    if (!window.confirm(`Are you sure you want to delete Class ${className}?`)) {
      return;
    }

    try {
      const res = await axios.delete(`/api/classes/${encodeURIComponent(className)}`);
      if (res.data.success) {
        setClassSuccess(res.data.message || `Class ${className} deleted successfully!`);
        // Re-fetch classes
        const classesRes = await axios.get('/api/classes');
        if (classesRes.data.success) {
          setClasses(classesRes.data.data);
          if (classesRes.data.data.length > 0 && !classesRes.data.data.includes(syllabusClass)) {
            setSyllabusClass(classesRes.data.data[0]);
          }
        }
        window.dispatchEvent(new Event('classesUpdated'));
      }
    } catch (err) {
      setClassError(err.response?.data?.message || 'Failed to delete class level');
    }
  };

  // Fetch study materials to calculate curriculum progress
  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    const calculateProgress = async () => {
      setLoading(true);
      try {
        if (!syllabusClass) {
          setProgressData([]);
          return;
        }
        // Fetch subjects and study materials scoped to the selected class
        const [subjectsRes, res] = await Promise.all([
          axios.get('/api/subjects', { params: { class_level: syllabusClass }, signal: controller.signal }),
          axios.get('/api/study-materials', { params: { class_level: syllabusClass }, signal: controller.signal })
        ]);
        if (cancelled) return;
        const subjectsData = subjectsRes.data.success && Array.isArray(subjectsRes.data.data)
          ? subjectsRes.data.data
          : [];

        if (res.data.success) {
          const list = res.data.data || [];
          const formatted = [];

          subjectsData.forEach(subjectObj => {
            const subjectName = subjectObj.name;
            
            // Filter materials belonging to this subject and class
            const subjectMaterials = list.filter(m => 
              m.class_level?.trim().toUpperCase() === syllabusClass?.trim().toUpperCase() &&
              m.subject?.trim().toUpperCase() === subjectName.trim().toUpperCase()
            );

            // Group by chapter name (case-insensitive)
            const chaptersMap = {};
            subjectMaterials.forEach(m => {
              const chapterKey = normalizeChapterName(m.chapter_name);
              if (!chaptersMap[chapterKey]) {
                chaptersMap[chapterKey] = [];
              }
              chaptersMap[chapterKey].push(m);
            });

            // Calculate unique chapters count and completed chapters count
            const uniqueChaptersUploaded = Object.keys(chaptersMap);
            const completedCount = uniqueChaptersUploaded.filter(chapKey => {
              const materials = chaptersMap[chapKey];
              return materials.some(m => m.status === 'Notes Distributed' || m.status === 'Revised');
            }).length;

            // The total chapters count is the maximum of the defined total_chapters or the unique chapters uploaded
            const totalChapters = Math.max(subjectObj.total_chapters || 4, uniqueChaptersUploaded.length);
            const percentage = totalChapters > 0 ? Math.round((completedCount / totalChapters) * 100) : 0;

            formatted.push({
              subject: subjectName,
              completed: completedCount,
              total: totalChapters,
              percentage
            });
          });

          if (!cancelled) setProgressData(formatted);
        }
      } catch (err) {
        if (err?.name !== 'CanceledError' && err?.code !== 'ERR_CANCELED') {
          console.error('Failed to load syllabus analytics:', err);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    calculateProgress();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [syllabusClass]);

  return (
    <div className="space-y-6">
      {/* Title - Redesigned to match premium page header standard */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-primary-900/40 via-dark-900/30 to-indigo-900/20 border border-dark-800/80 p-6 sm:p-8 shadow-xl">
        <div className="absolute top-0 right-0 p-8 opacity-10 pointer-events-none">
          <Settings size={160} className="text-primary-500" />
        </div>
        <div className="relative z-10 space-y-2">
          <span className="px-2.5 py-1 rounded-md text-[10px] font-extrabold uppercase tracking-widest bg-primary-500/10 text-primary-400 border border-primary-500/20">
            System Administration
          </span>
          <h1 className="text-3xl font-extrabold tracking-tight text-white font-outfit mt-1">Background Systems & Planners</h1>
          <p className="text-slate-400 text-xs sm:text-sm max-w-2xl">
            Audit background cron managers, inspect active syllabus progression matrices, and configure system calendars.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        {/* Left Column: Cron managers & Syllabus */}
        <div className="lg:col-span-2 space-y-6">
          {/* Cron Daemons Status */}
          <div className="glass-panel p-6 rounded-2xl border border-dark-800 space-y-4">
            <h2 className="text-base font-bold text-white font-outfit flex items-center gap-2">
              <Activity className="text-primary-500" size={18} />
              <span>Cron Background Services</span>
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Cron 1 */}
              <div className="p-4 rounded-xl bg-dark-900 border border-dark-850 flex flex-col justify-between space-y-3">
                <div className="flex justify-between items-center">
                  <span className="px-2.5 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-[10px] font-bold">
                    Running daemon
                  </span>
                  <span className="text-[10px] text-slate-500 font-mono">0 8 5 * *</span>
                </div>
                <div>
                  <h4 className="text-sm font-bold text-white flex items-center gap-1.5">
                    <Mail size={14} className="text-indigo-400" />
                    <span>Tuition Fee Nagging</span>
                  </h4>
                  <p className="text-xs text-slate-400 mt-1">
                    Scans payment ledgers on the 5th of each month (evaluating the current month for Prepaid and previous completed month for Postpaid students).
                  </p>
                </div>
              </div>

              {/* Cron 2 */}
              <div className="p-4 rounded-xl bg-dark-900 border border-dark-850 flex flex-col justify-between space-y-3">
                <div className="flex justify-between items-center">
                  <span className="px-2.5 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-[10px] font-bold">
                    Running daemon
                  </span>
                  <span className="text-[10px] text-slate-500 font-mono">0 9 * * 0</span>
                </div>
                <div>
                  <h4 className="text-sm font-bold text-white flex items-center gap-1.5">
                    <AlertTriangle size={14} className="text-amber-400" />
                    <span>Low Attendance Scanner</span>
                  </h4>
                  <p className="text-xs text-slate-400 mt-1">
                    Fires weekly warning logs when student attendance levels fall below the 75% institutional compliance requirement.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Syllabus progression tracker */}
          <div className="glass-panel p-6 rounded-2xl border border-dark-800 space-y-4">
            <div className="flex justify-between items-center border-b border-dark-800 pb-3">
              <h2 className="text-base font-bold text-white font-outfit flex items-center gap-2">
                <TrendingUp className="text-primary-500" size={18} />
                <span>Syllabus Completion Analyzer</span>
              </h2>
              
              <select
                value={syllabusClass}
                onChange={(e) => setSyllabusClass(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg bg-dark-900 border border-dark-850 text-white text-xs outline-none"
              >
                {classes.map(c => <option key={c} value={c}>Class {c}</option>)}
              </select>
            </div>

            {loading ? (
              <div className="text-center py-8">
                <div className="animate-spin rounded-full h-6 w-6 border-t-2 border-primary-500 mx-auto"></div>
              </div>
            ) : (
              <div className="space-y-4">
                {progressData.map((item) => (
                  <div key={item.subject} className="p-3.5 rounded-xl bg-dark-900/40 border border-dark-900">
                    <div className="flex justify-between items-center text-xs font-semibold mb-2">
                      <span className="text-white">{item.subject}</span>
                      <span className="text-slate-400">
                        {item.percentage}% ({item.completed}/{item.total} chapters distributed)
                      </span>
                    </div>
                    <div className="w-full bg-dark-900 rounded-full h-2">
                      <div 
                        className={`h-2 rounded-full transition-all duration-500 ${
                          item.percentage >= 75 
                            ? 'bg-emerald-500' 
                            : item.percentage >= 50 
                              ? 'bg-indigo-500' 
                              : 'bg-rose-500'
                        }`} 
                        style={{ width: `${item.percentage}%` }}
                      ></div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Class Level Management Panel */}
          <div className="glass-panel p-6 rounded-2xl border border-dark-800 space-y-4">
            <h2 className="text-base font-bold text-white font-outfit flex items-center gap-2">
              <GraduationCap className="text-primary-500" size={18} />
              <span>Class Level Management</span>
            </h2>
            <p className="text-xs text-slate-400">Add or remove academic classes within the system.</p>

            {classError && (
              <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-450 text-xs font-medium">
                {classError}
              </div>
            )}
            {classSuccess && (
              <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-450 text-xs font-medium">
                {classSuccess}
              </div>
            )}

            <form onSubmit={handleAddClass} className="flex gap-2">
              <input
                type="text"
                required
                value={newClassName}
                onChange={(e) => setNewClassName(e.target.value)}
                className="flex-1 px-3.5 py-2.5 rounded-xl bg-dark-900 border border-dark-850 focus:border-primary-500 text-white text-xs outline-none transition"
              />
              <button
                type="submit"
                disabled={addingClass}
                className="px-4 py-2 bg-primary-600 hover:bg-primary-500 disabled:opacity-50 text-white text-xs font-semibold rounded-xl transition duration-150 flex items-center gap-1 shrink-0"
              >
                {addingClass ? 'Adding...' : 'Add Class'}
              </button>
            </form>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 pt-2">
              {classes.map((c) => (
                <div key={c} className="flex justify-between items-center p-3 rounded-xl bg-dark-900 border border-dark-850 hover:border-dark-750 transition">
                  <span className="text-xs font-bold text-white">Class {c}</span>
                  <button
                    onClick={() => handleDeleteClass(c)}
                    className="p-1 rounded text-rose-450 hover:bg-rose-500/10 hover:text-rose-300 transition"
                    title={`Delete Class ${c}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Custom Email Broadcaster Panel */}
          <div className="glass-panel p-6 rounded-2xl border border-dark-800 space-y-4">
            <h2 className="text-base font-bold text-white font-outfit flex items-center gap-2">
              <Mail className="text-primary-500" size={18} />
              <span>Direct Mail Communicator</span>
            </h2>
            <p className="text-xs text-slate-400">Broadcast customized administrative announcements and emails directly to parent portals.</p>

            {emailError && (
              <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs font-medium animate-fadeIn">
                {emailError}
              </div>
            )}
            {emailSuccess && (
              <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-xs font-medium animate-fadeIn">
                {emailSuccess}
              </div>
            )}

            <form onSubmit={handleSendCustomEmail} className="space-y-4">
              {/* Target Selection toggles */}
              <div>
                <label className="block text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-2">Send Broadcast Target</label>
                <div className="flex gap-2 p-1 bg-dark-900 border border-dark-850 rounded-xl max-w-md">
                  <button
                    type="button"
                    onClick={() => { setEmailTarget('all'); setEmailError(''); setEmailSuccess(''); }}
                    className={`flex-1 py-2 text-xs font-bold rounded-lg transition-all duration-200 ${
                      emailTarget === 'all'
                        ? 'bg-primary-600 text-white shadow-md'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    All Campus
                  </button>
                  <button
                    type="button"
                    onClick={() => { setEmailTarget('class'); setEmailError(''); setEmailSuccess(''); }}
                    className={`flex-1 py-2 text-xs font-bold rounded-lg transition-all duration-200 ${
                      emailTarget === 'class'
                        ? 'bg-primary-600 text-white shadow-md'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Class-wise
                  </button>
                  <button
                    type="button"
                    onClick={() => { setEmailTarget('student'); setEmailError(''); setEmailSuccess(''); }}
                    className={`flex-1 py-2 text-xs font-bold rounded-lg transition-all duration-200 ${
                      emailTarget === 'student'
                        ? 'bg-primary-600 text-white shadow-md'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Student-wise
                  </button>
                </div>
              </div>

              {/* Conditional dropdown selects */}
              {emailTarget === 'all' ? (
                <div className="p-3 rounded-xl bg-primary-500/10 border border-primary-500/20 text-xs text-primary-300 max-w-md">
                  Broadcasts email and live push notice to all active students across campus ({studentsList.length} active profiles).
                </div>
              ) : emailTarget === 'class' ? (
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-1.5">Select Class Level</label>
                  <select
                    value={emailClassLevel}
                    onChange={(e) => setEmailClassLevel(e.target.value)}
                    className="w-full max-w-md px-3.5 py-2.5 rounded-xl bg-dark-900 border border-dark-850 focus:border-primary-500 text-white text-xs outline-none transition cursor-pointer"
                  >
                    <option value="" disabled>-- Select Class --</option>
                    {classes.map(c => (
                      <option key={c} value={c}>Class {c}</option>
                    ))}
                  </select>
                </div>
              ) : (
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-1.5">Select Student</label>
                  {loadingStudentsList ? (
                    <div className="text-slate-500 text-xs">Loading students...</div>
                  ) : (
                    <select
                      value={emailStudentId}
                      onChange={(e) => setEmailStudentId(e.target.value)}
                      className="w-full max-w-md px-3.5 py-2.5 rounded-xl bg-dark-900 border border-dark-850 focus:border-primary-500 text-white text-xs outline-none transition cursor-pointer"
                    >
                      <option value="" disabled>-- Select Student --</option>
                      {studentsList.map(s => (
                        <option key={s._id} value={s._id}>
                          {s.name} (Class {s.class_level}, Roll {s.roll_number})
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}

              {/* Subject */}
              <div>
                <label className="block text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-1.5">Email Subject</label>
                <input
                  type="text"
                  required
                  value={emailSubject}
                  onChange={(e) => setEmailSubject(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-dark-900 border border-dark-850 focus:border-primary-500 text-white text-xs outline-none transition"
                />
              </div>

              {/* Body */}
              <div>
                <label className="block text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-1.5">Email Message Body</label>
                <textarea
                  required
                  rows={5}
                  value={emailBody}
                  onChange={(e) => setEmailBody(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-dark-900 border border-dark-850 focus:border-primary-500 text-white text-xs outline-none transition font-sans resize-y"
                />
              </div>

              <button
                type="submit"
                disabled={dispatchingEmail}
                className="px-5 py-2.5 bg-gradient-to-r from-primary-600 to-indigo-600 hover:from-primary-500 hover:to-indigo-500 disabled:opacity-50 text-white text-xs font-semibold rounded-xl transition duration-150 flex items-center justify-center gap-1.5 shadow-md shadow-primary-500/10 cursor-pointer"
              >
                {dispatchingEmail ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    <span>Sending Broadcast...</span>
                  </>
                ) : (
                  <>
                    <Mail size={14} />
                    <span>Send Announcement Email</span>
                  </>
                )}
              </button>
            </form>
          </div>

          {/* Student Session Promotion Manager 2.0 */}
          <div className="glass-panel p-6 rounded-2xl border border-dark-800 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-white font-outfit flex items-center gap-2">
                  <GraduationCap className="text-primary-500" size={18} />
                  <span>Student Session Promotion Manager 2.0</span>
                </h2>
                <p className="text-xs text-slate-400 mt-1">
                  Run safe top-down campus promotions, per-student retention checklists, fee arrears carry-forward, graduation cleanup, dry-run previews, and batch rollbacks.
                </p>
              </div>
            </div>

            {promoError && (
              <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs font-medium animate-fadeIn">
                {promoError}
              </div>
            )}
            {promoSuccess && (
              <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-450 text-xs font-medium animate-fadeIn">
                {promoSuccess}
              </div>
            )}

            <form onSubmit={handleExecutePromotion} className="space-y-4">
              {/* Mode Selection */}
              <div>
                <label className="block text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-2">Promotion Selection Mode</label>
                <div className="flex flex-wrap gap-1.5 p-1 bg-dark-900 border border-dark-850 rounded-xl max-w-lg">
                  <button
                    type="button"
                    onClick={() => { setPromoMode('campus'); setPromoError(''); setPromoSuccess(''); }}
                    className={`flex-1 py-2 px-3 text-xs font-bold rounded-lg transition-all duration-200 ${
                      promoMode === 'campus'
                        ? 'bg-primary-600 text-white shadow-md'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Full Campus (Top-Down)
                  </button>
                  <button
                    type="button"
                    onClick={() => { setPromoMode('class'); setPromoError(''); setPromoSuccess(''); }}
                    className={`flex-1 py-2 px-3 text-xs font-bold rounded-lg transition-all duration-200 ${
                      promoMode === 'class'
                        ? 'bg-primary-600 text-white shadow-md'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Class + Exceptions
                  </button>
                  <button
                    type="button"
                    onClick={() => { setPromoMode('student'); setPromoError(''); setPromoSuccess(''); }}
                    className={`flex-1 py-2 px-3 text-xs font-bold rounded-lg transition-all duration-200 ${
                      promoMode === 'student'
                        ? 'bg-primary-600 text-white shadow-md'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Single Student
                  </button>
                </div>
              </div>

              {promoMode === 'campus' ? (
                <div className="space-y-2.5">
                  <label className="block text-[10px] font-semibold text-slate-500 uppercase tracking-wider">
                    Top-Down Class Progression Matrix (Highest Class Executes First)
                  </label>
                  <div className="space-y-2">
                    {campusMappings.map((m, idx) => {
                      const classCount = studentsList.filter(s => s.class_level === m.sourceClass).length;
                      return (
                        <div key={m.sourceClass} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center p-3 rounded-xl bg-dark-900/70 border border-dark-850 text-xs">
                          <div className="sm:col-span-4 font-bold text-white flex items-center justify-between sm:justify-start gap-2">
                            <span>Class {m.sourceClass}</span>
                            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-dark-950 border border-dark-800 text-slate-400">
                              {classCount} active
                            </span>
                          </div>
                          <div className="sm:col-span-4">
                            <select
                              value={m.targetClass}
                              onChange={(e) => {
                                const val = e.target.value;
                                setCampusMappings(prev => prev.map((item, i) => i === idx ? { ...item, targetClass: val } : item));
                                setPromoPreview(null);
                              }}
                              className="w-full px-2.5 py-2 rounded-lg bg-dark-950 border border-dark-800 text-white text-xs outline-none focus:border-primary-500"
                            >
                              {classes.filter(c => c !== m.sourceClass).map(c => (
                                <option key={c} value={c}>→ Class {c}</option>
                              ))}
                              <option value="GRADUATED">→ GRADUATED (Alumni)</option>
                            </select>
                          </div>
                          <div className="sm:col-span-4">
                            <input
                              type="number"
                              min="0"
                              disabled={m.targetClass === 'GRADUATED'}
                              placeholder={m.targetClass === 'GRADUATED' ? 'Graduating' : 'New Fee ₹ (optional)'}
                              value={m.targetClass === 'GRADUATED' ? '' : m.newMonthlyFee}
                              onChange={(e) => {
                                const val = e.target.value;
                                setCampusMappings(prev => prev.map((item, i) => i === idx ? { ...item, newMonthlyFee: val } : item));
                              }}
                              className="w-full px-2.5 py-2 rounded-lg bg-dark-950 border border-dark-800 text-white text-xs outline-none focus:border-primary-500 font-mono disabled:opacity-40"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <>
                  {promoMode === 'class' ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-w-xl">
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-1.5">Source Class (Current Class)</label>
                        <select
                          value={promoSourceClass}
                          onChange={(e) => setPromoSourceClass(e.target.value)}
                          className="w-full px-3.5 py-2.5 rounded-xl bg-dark-900 border border-dark-850 focus:border-primary-500 text-white text-xs outline-none transition cursor-pointer"
                        >
                          <option value="" disabled>-- Select Class --</option>
                          {classes.map(c => (
                            <option key={c} value={c}>Class {c}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-1.5">Target Class (Next Class)</label>
                        <select
                          value={promoTargetClass}
                          onChange={(e) => {
                            const val = e.target.value;
                            setPromoTargetClass(val);
                            if (val === 'GRADUATED') setPromoStatus('Graduated');
                            else if (promoStatus === 'Graduated') setPromoStatus('Promoted');
                          }}
                          className="w-full px-3.5 py-2.5 rounded-xl bg-dark-900 border border-dark-850 focus:border-primary-500 text-white text-xs outline-none transition cursor-pointer"
                        >
                          <option value="" disabled>-- Select Target Class --</option>
                          {classes.map(c => (
                            <option key={c} value={c}>Class {c}</option>
                          ))}
                          <option value="GRADUATED">GRADUATED (Mark Student as Inactive)</option>
                        </select>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-w-xl">
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-1.5">Select Student to Promote</label>
                        {loadingStudentsList ? (
                          <div className="text-slate-500 text-xs">Loading students...</div>
                        ) : (
                          <select
                            value={promoStudentId}
                            onChange={(e) => setPromoStudentId(e.target.value)}
                            className="w-full px-3.5 py-2.5 rounded-xl bg-dark-900 border border-dark-850 focus:border-primary-500 text-white text-xs outline-none transition cursor-pointer"
                          >
                            <option value="" disabled>-- Select Student --</option>
                            {studentsList.map(s => (
                              <option key={s._id} value={s._id}>
                                {s.name} (Class {s.class_level}, Roll {s.roll_number})
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-1.5">Target Class (Next Class)</label>
                        <select
                          value={promoTargetClass}
                          onChange={(e) => {
                            const val = e.target.value;
                            setPromoTargetClass(val);
                            if (val === 'GRADUATED') setPromoStatus('Graduated');
                            else if (promoStatus === 'Graduated') setPromoStatus('Promoted');
                          }}
                          className="w-full px-3.5 py-2.5 rounded-xl bg-dark-900 border border-dark-850 focus:border-primary-500 text-white text-xs outline-none transition cursor-pointer"
                        >
                          <option value="" disabled>-- Select Target Class --</option>
                          {classes.map(c => (
                            <option key={c} value={c}>Class {c}</option>
                          ))}
                          <option value="GRADUATED">GRADUATED (Mark Student as Inactive)</option>
                        </select>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-w-xl">
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-1.5">Default Decision</label>
                      <select
                        value={promoStatus}
                        onChange={(e) => {
                          const val = e.target.value;
                          setPromoStatus(val);
                          if (val === 'Graduated') setPromoTargetClass('GRADUATED');
                          else if (promoTargetClass === 'GRADUATED') setPromoTargetClass(classes[1] || classes[0] || '');
                        }}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-dark-900 border border-dark-850 focus:border-primary-500 text-white text-xs outline-none transition cursor-pointer"
                      >
                        <option value="Promoted">Promoted (Advances to Next Class)</option>
                        <option value="Retained">Retained (Repeats Class - Archives scores)</option>
                        <option value="Graduated">Graduated (Completed studies)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-1.5">Revised Monthly Fee ₹ (Optional)</label>
                      <input
                        type="number"
                        min="0"
                        disabled={promoTargetClass === 'GRADUATED' || promoStatus === 'Graduated'}
                        placeholder="Keep current fee"
                        value={promoNewMonthlyFee}
                        onChange={(e) => setPromoNewMonthlyFee(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-dark-900 border border-dark-850 focus:border-primary-500 text-white text-xs outline-none transition font-mono disabled:opacity-40"
                      />
                    </div>
                  </div>

                  {/* Per-Student Exceptions Checklist in Class Mode */}
                  {promoMode === 'class' && promoSourceClass && (
                    <div className="p-3.5 rounded-xl bg-dark-950/50 border border-dark-850 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          Class {promoSourceClass} Roster Exceptions ({studentsList.filter(s => s.class_level === promoSourceClass).length} students)
                        </span>
                        {Object.keys(perStudentDecisions).length > 0 && (
                          <button
                            type="button"
                            onClick={() => setPerStudentDecisions({})}
                            className="text-[10px] text-primary-400 hover:underline font-semibold"
                          >
                            Reset Overrides
                          </button>
                        )}
                      </div>
                      <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1">
                        {studentsList.filter(s => s.class_level === promoSourceClass).map(s => {
                          const decision = perStudentDecisions[s._id] || promoStatus;
                          const validScores = (s.test_scores || []).filter(t => Number(t.total_marks) > 0);
                          const examAvg = validScores.length > 0
                            ? Math.round(validScores.reduce((acc, t) => acc + (t.marks_obtained / t.total_marks) * 100, 0) / validScores.length)
                            : null;
                          const totalCls = (s.attendance_history || []).reduce((acc, a) => acc + (a.total_classes || 0), 0);
                          const attendedCls = (s.attendance_history || []).reduce((acc, a) => acc + (a.attended || 0), 0);
                          const attPct = totalCls > 0 ? Math.round((attendedCls / totalCls) * 100) : null;
                          return (
                            <div key={s._id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-lg bg-dark-900 border border-dark-850 text-xs">
                              <div className="min-w-0">
                                <span className="font-semibold text-white">#{s.roll_number} {s.name}</span>
                                <span className="text-[10px] text-slate-400 block font-mono">
                                  Exam: {examAvg !== null ? `${examAvg}%` : 'N/A'} • Att: {attPct !== null ? `${attPct}%` : 'N/A'} • Fee: {s.is_free_tier ? 'Free' : (s.fee_status || 'Unpaid')}
                                </span>
                              </div>
                              <div className="flex gap-1 shrink-0">
                                {['Promoted', 'Retained', 'Graduated'].map(opt => (
                                  <button
                                    key={opt}
                                    type="button"
                                    onClick={() => setPerStudentDecisions(prev => ({ ...prev, [s._id]: opt }))}
                                    className={`px-2 py-1 rounded text-[10px] font-bold transition ${
                                      decision === opt
                                        ? (opt === 'Retained' ? 'bg-amber-600 text-white' : opt === 'Graduated' ? 'bg-rose-600 text-white' : 'bg-emerald-600 text-white')
                                        : 'bg-dark-950 text-slate-400 border border-dark-800 hover:text-white'
                                    }`}
                                  >
                                    {opt}
                                  </button>
                                ))}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </>
              )}

              {/* Academic Year & Lifecycle Checkboxes */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start pt-1">
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-1.5">New Session Year</label>
                  <input
                    type="number"
                    required
                    min={2020}
                    max={2100}
                    value={promoNewYear}
                    onChange={(e) => setPromoNewYear(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-dark-900 border border-dark-850 focus:border-primary-500 text-white text-xs outline-none transition font-mono"
                  />
                </div>
                <div className="space-y-2 text-xs text-slate-300 pt-1">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={carryForwardArrears}
                      onChange={(e) => { setCarryForwardArrears(e.target.checked); setPromoPreview(null); }}
                      className="w-3.5 h-3.5 rounded bg-dark-900 border-dark-800 text-primary-600"
                    />
                    <span>Carry forward unpaid dues to Arrears Balance</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={clearGraduatedBiometrics}
                      onChange={(e) => setClearGraduatedBiometrics(e.target.checked)}
                      className="w-3.5 h-3.5 rounded bg-dark-900 border-dark-800 text-primary-600"
                    />
                    <span>Erase R307S fingerprint slots on Graduation</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={removeGraduatedFromBatches}
                      onChange={(e) => setRemoveGraduatedFromBatches(e.target.checked)}
                      className="w-3.5 h-3.5 rounded bg-dark-900 border-dark-800 text-primary-600"
                    />
                    <span>Unenroll Graduated students from Special Batches</span>
                  </label>
                </div>
              </div>

              {/* Dry-Run Impact Preview */}
              {promoPreview && (
                <div className="p-4 rounded-xl bg-primary-950/20 border border-primary-500/30 space-y-3 animate-fadeIn">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-primary-300 uppercase tracking-wider">Dry-Run Impact Summary ({promoPreview.summary.newAcademicYear})</span>
                    <button type="button" onClick={() => setPromoPreview(null)} className="text-[10px] text-slate-400 hover:text-white">Dismiss</button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-xs">
                    <div className="p-2 rounded-lg bg-dark-900 border border-dark-850">
                      <span className="text-[10px] text-slate-400 block">Promoted</span>
                      <span className="font-bold text-emerald-400">{promoPreview.summary.promotedCount}</span>
                    </div>
                    <div className="p-2 rounded-lg bg-dark-900 border border-dark-850">
                      <span className="text-[10px] text-slate-400 block">Retained</span>
                      <span className="font-bold text-amber-400">{promoPreview.summary.retainedCount}</span>
                    </div>
                    <div className="p-2 rounded-lg bg-dark-900 border border-dark-850">
                      <span className="text-[10px] text-slate-400 block">Graduated</span>
                      <span className="font-bold text-rose-400">{promoPreview.summary.graduatedCount}</span>
                    </div>
                    <div className="p-2 rounded-lg bg-dark-900 border border-dark-850">
                      <span className="text-[10px] text-slate-400 block">Skipped (Done)</span>
                      <span className="font-bold text-slate-300">{promoPreview.summary.skippedCount}</span>
                    </div>
                  </div>
                  <div className="text-[11px] text-slate-300 flex flex-wrap gap-x-4 gap-y-1 font-mono">
                    <span>Arrears to Carry: ₹{(promoPreview.summary.totalArrearsToCarry || 0).toLocaleString()}</span>
                    <span>Defaulters: {promoPreview.summary.defaultersCount}</span>
                    <span>R307S Slots to Free: {promoPreview.summary.biometricSlotsToFree}</span>
                    <span>Batch Removals: {promoPreview.summary.specialBatchRemovals}</span>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={handlePreviewPromotion}
                  disabled={previewingPromo || executingPromo}
                  className="px-4 py-2.5 bg-dark-900 hover:bg-dark-850 border border-dark-700 disabled:opacity-50 text-slate-200 text-xs font-semibold rounded-xl transition flex items-center gap-1.5 cursor-pointer"
                >
                  <Eye size={14} />
                  <span>{previewingPromo ? 'Analyzing...' : 'Preview Impact'}</span>
                </button>
                <button
                  type="submit"
                  disabled={executingPromo}
                  className="px-5 py-2.5 bg-gradient-to-r from-indigo-600 to-primary-600 hover:from-indigo-500 hover:to-primary-500 disabled:opacity-50 text-white text-xs font-semibold rounded-xl transition duration-150 flex items-center justify-center gap-1.5 shadow-md shadow-primary-500/10 cursor-pointer"
                >
                  {executingPromo ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      <span>Executing Promotion...</span>
                    </>
                  ) : (
                    <>
                      <GraduationCap size={14} />
                      <span>Execute Session Promotion</span>
                    </>
                  )}
                </button>
              </div>
            </form>

            {/* Recent Promotion Batches (Undo / Rollback) */}
            {promoBatches.length > 0 && (
              <div className="pt-4 border-t border-dark-800 space-y-2.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">Recent Promotion Batches (Rollback)</h3>
                <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                  {promoBatches.map((batch) => (
                    <div key={batch.promotionBatchId} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl bg-dark-900/60 border border-dark-850 text-xs">
                      <div className="space-y-0.5">
                        <div className="font-bold text-white">
                          Session {batch.academicYear} → {batch.promotedToYear || (batch.academicYear + 1)} • {batch.totalStudents} student(s)
                        </div>
                        <div className="text-[10px] text-slate-400 font-mono">
                          Classes: {(batch.sourceClasses || []).join(', ')} • Promoted {batch.promotedCount} / Retained {batch.retainedCount} / Graduated {batch.graduatedCount}
                          {batch.totalArrearsCarried > 0 ? ` • Arrears ₹${batch.totalArrearsCarried}` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={rollingBackBatchId === batch.promotionBatchId}
                        onClick={() => handleRollbackBatch(batch.promotionBatchId)}
                        className="px-3 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-300 text-[11px] font-bold flex items-center gap-1.5 shrink-0 disabled:opacity-50"
                      >
                        <RotateCcw size={12} />
                        <span>{rollingBackBatchId === batch.promotionBatchId ? 'Rolling back...' : 'Rollback'}</span>
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Column: System settings & Timetable */}
        <div className="space-y-6">
          {/* Manage Core System Panel */}
          <div className="glass-panel p-6 rounded-2xl border border-dark-800 space-y-4 animate-fadeIn">
            <h2 className="text-base font-bold text-white font-outfit flex items-center gap-2">
              <Settings className="text-primary-500" size={18} />
              <span>Manage Core System</span>
            </h2>
            <p className="text-xs text-slate-400">Control system microservices, query runtime metrics, and test active email relays.</p>

            {systemError && (
              <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs font-medium">
                {systemError}
              </div>
            )}
            {systemMessage && (
              <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-xs font-medium font-outfit">
                {systemMessage}
              </div>
            )}

            {loadingMetrics ? (
              <div className="text-center py-4">
                <div className="animate-spin rounded-full h-5 w-5 border-t-2 border-primary-500 mx-auto"></div>
              </div>
            ) : systemMetrics ? (
              <div className="space-y-2 text-xs">
                <div className="flex justify-between p-2.5 rounded-lg bg-dark-900 border border-dark-850">
                  <span className="text-slate-500">MDB Database Status</span>
                  <span className="font-bold text-emerald-400">{systemMetrics.dbStatus}</span>
                </div>
                <div className="flex justify-between p-2.5 rounded-lg bg-dark-900 border border-dark-850">
                  <span className="text-slate-500">SMTP Nodemailer</span>
                  <span className={`font-bold ${systemMetrics?.mailerStatus?.includes('Operational') ? 'text-emerald-400' : 'text-amber-400'}`}>
                    {systemMetrics?.mailerStatus?.split(' ')[0] || 'Unknown'}
                  </span>
                </div>
                <div className="flex justify-between p-2.5 rounded-lg bg-dark-900 border border-dark-850">
                  <span className="text-slate-500">Node / Platform</span>
                  <span className="font-mono text-slate-300">{systemMetrics?.nodeVersion || 'N/A'} ({systemMetrics?.platform || 'N/A'})</span>
                </div>
                <div className="flex justify-between p-2.5 rounded-lg bg-dark-900 border border-dark-850">
                  <span className="text-slate-500">Memory Usage / Uptime</span>
                  <span className="font-mono text-slate-300">{systemMetrics?.memory?.usage || 'N/A'} ({systemMetrics?.uptime || 'N/A'})</span>
                </div>
                
                {/* Stats indicators grid */}
                <div className="grid grid-cols-3 gap-2 pt-2 text-center">
                  <div className="p-2 bg-dark-900/60 border border-dark-850 rounded-xl">
                    <span className="text-[10px] text-slate-500 block">Classes</span>
                    <span className="text-sm font-extrabold text-white">{systemMetrics.classCount}</span>
                  </div>
                  <div className="p-2 bg-dark-900/60 border border-dark-850 rounded-xl">
                    <span className="text-[10px] text-slate-500 block">Subjects</span>
                    <span className="text-sm font-extrabold text-white">{systemMetrics.subjectCount}</span>
                  </div>
                  <div className="p-2 bg-dark-900/60 border border-dark-850 rounded-xl">
                    <span className="text-[10px] text-slate-500 block">Students</span>
                    <span className="text-sm font-extrabold text-white">{systemMetrics.studentCount}</span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-3 text-center text-slate-500 text-xs">Metrics unavailable</div>
            )}

            {/* Manual Triggers Form */}
            <div className="space-y-4 pt-3 border-t border-dark-800">
              <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">System Automation Dispatchers</label>
              
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={handleTriggerFeeNag}
                  disabled={triggeringNag || loadingMetrics}
                  className="w-full py-2.5 rounded-xl bg-primary-600 hover:bg-primary-500 disabled:opacity-50 text-white font-semibold text-xs transition duration-150 flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {triggeringNag ? 'Reminding...' : 'Fee Reminders'}
                </button>
                <button
                  onClick={handleTriggerAttendanceAlert}
                  disabled={triggeringAttendance || loadingMetrics}
                  className="w-full py-2.5 rounded-xl bg-dark-900 hover:bg-dark-850 disabled:opacity-50 border border-dark-800 text-slate-350 font-semibold text-xs transition duration-150 flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {triggeringAttendance ? 'Scanning...' : 'Attendance Check'}
                </button>
              </div>

              {/* Progress Reports Dispatch Section */}
              <div className="p-3 bg-dark-900/60 border border-dark-850 rounded-xl space-y-3">
                <div className="flex justify-between items-center">
                  <span className="text-xs font-bold text-white">Monthly Progress Report</span>
                  <span className="text-[9px] text-slate-500 font-mono">Current Month</span>
                </div>

                {/* Target Selector */}
                <div>
                  <div className="flex gap-1.5 p-1 bg-dark-950 border border-dark-850 rounded-lg">
                    <button
                      type="button"
                      onClick={() => { setReportTarget('all'); }}
                      className={`flex-1 py-1 text-[10px] font-bold rounded transition-all duration-150 cursor-pointer ${
                        reportTarget === 'all'
                          ? 'bg-emerald-600 text-white shadow-sm'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      All
                    </button>
                    <button
                      type="button"
                      onClick={() => { setReportTarget('class'); }}
                      className={`flex-1 py-1 text-[10px] font-bold rounded transition-all duration-150 cursor-pointer ${
                        reportTarget === 'class'
                          ? 'bg-emerald-600 text-white shadow-sm'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Class
                    </button>
                    <button
                      type="button"
                      onClick={() => { setReportTarget('student'); }}
                      className={`flex-1 py-1 text-[10px] font-bold rounded transition-all duration-150 cursor-pointer ${
                        reportTarget === 'student'
                          ? 'bg-emerald-600 text-white shadow-sm'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Student
                    </button>
                  </div>
                </div>

                {/* Conditional Dropdown Selection */}
                {reportTarget === 'class' && (
                  <div className="animate-fadeIn">
                    <label className="block text-[9px] font-semibold text-slate-500 uppercase tracking-wider mb-1">Select Target Class</label>
                    <select
                      value={reportClassLevel}
                      onChange={(e) => setReportClassLevel(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-dark-950 border border-dark-850 focus:border-emerald-500 text-white text-[11px] outline-none transition cursor-pointer"
                    >
                      <option value="" disabled>-- Select Class --</option>
                      {classes.map(c => (
                        <option key={c} value={c}>Class {c}</option>
                      ))}
                    </select>
                  </div>
                )}

                {reportTarget === 'student' && (
                  <div className="animate-fadeIn">
                    <label className="block text-[9px] font-semibold text-slate-500 uppercase tracking-wider mb-1">Select Target Student</label>
                    {loadingStudentsList ? (
                      <div className="text-slate-500 text-[10px]">Loading students...</div>
                    ) : (
                      <select
                        value={reportStudentId}
                        onChange={(e) => setReportStudentId(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-dark-950 border border-dark-850 focus:border-emerald-500 text-white text-[11px] outline-none transition cursor-pointer"
                      >
                        <option value="" disabled>-- Select Student --</option>
                        {studentsList.map(s => (
                          <option key={s._id} value={s._id}>
                            {s.name} (Class {s.class_level})
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                )}

                <button
                  onClick={handleTriggerProgressReport}
                  disabled={triggeringProgress || loadingMetrics}
                  className="w-full py-2 rounded-lg bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-50 text-white font-bold text-xs transition duration-150 flex items-center justify-center gap-1.5 cursor-pointer shadow-sm shadow-emerald-500/10"
                >
                  {triggeringProgress ? (
                    <>
                      <div className="w-3 h-3 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      <span>Sending Progress Reports...</span>
                    </>
                  ) : (
                    <>
                      <TrendingUp size={13} />
                      <span>Execute Progress Reports</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>

          {/* Dispatched Reports Log */}
          {progressReportsLog.length > 0 && (
            <div className="glass-panel p-6 rounded-2xl border border-dark-800 space-y-4 animate-scaleUp">
              <h2 className="text-base font-bold text-white font-outfit flex items-center gap-2">
                <CheckCircle className="text-emerald-500" size={18} />
                <span>Dispatched Progress Reports</span>
              </h2>
              <p className="text-xs text-slate-400">Reports sent via email and simulated on WhatsApp for the current month.</p>
              
              <div className="space-y-3 max-h-64 overflow-y-auto pr-1">
                {progressReportsLog.map((log, index) => (
                  <div key={index} className="p-3 rounded-xl bg-dark-900 border border-dark-850 space-y-2 text-xs">
                    <div className="flex justify-between items-center border-b border-dark-800 pb-1.5">
                      <span className="font-bold text-white font-outfit">{log.studentName}</span>
                      <span className="text-[9px] font-mono text-slate-500">Roll: {log.rollNumber}</span>
                    </div>
                    <div className="space-y-1 text-slate-400 text-[10px]">
                      <div><span className="text-slate-500 font-semibold">Parent:</span> {log.parentName}</div>
                      <div><span className="text-slate-500 font-semibold">Email:</span> {log.email || 'Not configured'}</div>
                      <div><span className="text-slate-500 font-semibold">WhatsApp:</span> {log.phone}</div>
                      <div className="flex justify-between items-center mt-2 pt-2 border-t border-dark-800/80">
                        <div className="flex gap-2 font-mono text-[9px]">
                          <span className={log.emailSent ? 'text-emerald-400' : (log.email ? 'text-rose-400' : 'text-amber-400')}>
                            {log.emailSent ? 'Email: Dispatched' : (log.email ? 'Email: Failed' : 'Email: Skipped (No email)')}
                          </span>
                          <span className="text-slate-500">|</span>
                          <span className={log.whatsappLink ? 'text-teal-400' : 'text-slate-500'}>
                            {log.whatsappLink ? 'WhatsApp: Ready' : 'WhatsApp: No Phone'}
                          </span>
                        </div>
                        {isSafeExternalUrl(log.whatsappLink) ? (
                          <a
                            href={log.whatsappLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-2 py-0.5 rounded bg-teal-500/10 hover:bg-teal-500/25 border border-teal-500/30 text-teal-400 text-[9px] font-bold transition-all duration-150 flex items-center gap-1 font-outfit"
                          >
                            Send WhatsApp
                          </a>
                        ) : (
                          <span className="px-2 py-0.5 rounded bg-dark-900 border border-dark-800 text-slate-500 text-[9px] font-semibold">
                            No Phone
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default AutomationsPanel;
