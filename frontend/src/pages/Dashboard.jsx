import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { socket } from '../config/socket';
import ClassTimetable from '../components/ClassTimetable';
import { getCurrentMonthIST } from '../utils/istDate';
import { resolveAssetUrl } from '../utils/url';
import { 
  Users, 
  BookOpen, 
  CreditCard, 
  Percent, 
  AlertTriangle, 
  TrendingUp, 
  Clock, 
  Calendar,
  ChevronRight,
  User,
  MessageSquare,
  Zap,
  Award,
  FileText,
  ExternalLink,
  ShieldCheck
} from 'lucide-react';
import { 
  BarChart, 
  Bar, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ResponsiveContainer, 
  LineChart, 
  Line, 
  AreaChart,
  Area,
  PieChart, 
  Pie, 
  Cell 
} from 'recharts';

const CustomTooltip = ({ active, payload, label }) => {
  if (active && payload && payload.length) {
    return (
      <div className="glass-panel p-3 rounded-xl border border-primary-500/20 bg-dark-950/95 shadow-2xl relative z-50">
        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">{label}</p>
        <div className="flex items-center gap-2">
          <span className="w-2.5 h-2.5 rounded-full bg-primary-500"></span>
          <p className="text-sm font-black text-white">
            {payload[0].value}% <span className="text-xs font-medium text-slate-400">({payload[0].payload.subject})</span>
          </p>
        </div>
      </div>
    );
  }
  return null;
};

const CustomPieTooltip = ({ active, payload }) => {
  if (active && payload && payload.length) {
    const data = payload[0].payload;
    return (
      <div className="glass-panel p-2.5 rounded-xl border border-primary-500/20 bg-dark-950/95 shadow-2xl relative z-50">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: data.color }}></span>
          <p className="text-xs font-bold text-white uppercase tracking-wide">
            {data.name}: <span className="font-black text-xs">{data.value}</span> ({data.percentage}%)
          </p>
        </div>
      </div>
    );
  }
  return null;
};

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

const Dashboard = () => {
  const { user } = useAuth();
  const { isLight } = useTheme();
  const [loading, setLoading] = useState(true);
  const [classes, setClasses] = useState([]);
  const [stats, setStats] = useState({
    totalStudents: 0,
    classCounts: {},
    expectedRevenue: 0,
    collectedRevenue: 0,
    outstandingRevenue: 0,
    lowAttendanceCount: 0
  });

  const [studentDetails, setStudentDetails] = useState(null);
  const [timetable, setTimetable] = useState([]);
  const [dailyAttendanceLogs, setDailyAttendanceLogs] = useState([]);
  const [rightPanelTab, setRightPanelTab] = useState('scores'); // 'scores' or 'attendance'
  const [syllabusProgress, setSyllabusProgress] = useState([]);

  const [mySpecialBatches, setMySpecialBatches] = useState([]);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    const handleSessionPromoted = () => setRefreshTick(t => t + 1);
    window.addEventListener('sessionPromoted', handleSessionPromoted);
    return () => window.removeEventListener('sessionPromoted', handleSessionPromoted);
  }, []);

  useEffect(() => {
    const fetchData = async () => {
      try {
        if (user.role === 'Student') {
          let studentClass = user.studentProfile?.class_level || '';
          const studentId = user.studentProfile?._id || (typeof user.studentProfile === 'string' ? user.studentProfile : null);
          const [timetableResult, studentResult, batchesResult, attendanceResult] = await Promise.allSettled([
            axios.get('/api/timetable'),
            studentId ? axios.get(`/api/students/${studentId}`) : Promise.resolve(null),
            axios.get('/api/special-batches'),
            studentId ? axios.get(`/api/students/${studentId}/attendance`) : Promise.resolve(null)
          ]);

          if (timetableResult.status === 'fulfilled') {
            if (timetableResult.value?.data?.success) {
              setTimetable(timetableResult.value.data.data);
            }
          } else {
            console.error('Failed to load student timetable:', timetableResult.reason);
          }

          if (studentResult.status === 'fulfilled') {
            if (studentResult.value?.data?.success) {
              setStudentDetails(studentResult.value.data.data);
              studentClass = studentResult.value.data.data?.class_level || studentClass;
            }
          } else if (studentId) {
            throw studentResult.reason;
          }

          if (batchesResult.status === 'fulfilled') {
            if (batchesResult.value?.data?.success) {
              setMySpecialBatches(batchesResult.value.data.data || []);
            }
          } else {
            console.error('Failed to load special batches for student dashboard:', batchesResult.reason);
          }

          if (attendanceResult.status === 'fulfilled') {
            if (attendanceResult.value?.data?.success) {
              setDailyAttendanceLogs(attendanceResult.value.data.data);
            }
          } else if (studentId) {
            throw attendanceResult.reason;
          }
          // Fetch syllabus progress dynamically (guard empty studentClass)
          if (studentClass) {
            const [subjectsRes, materialsRes] = await Promise.all([
              axios.get(`/api/subjects?class_level=${encodeURIComponent(studentClass)}`),
              axios.get('/api/study-materials')
            ]);

            if (subjectsRes.data.success && materialsRes.data.success) {
              const subjectsData = subjectsRes.data.data || [];
              const materialsList = materialsRes.data.data || [];
              const formatted = [];

              subjectsData.forEach(subjectObj => {
                const subjectName = subjectObj.name;
                
                // Filter materials belonging to this subject and class
                const subjectMaterials = materialsList.filter(m => 
                  m.class_level?.trim().toUpperCase() === studentClass?.trim().toUpperCase() &&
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

              setSyllabusProgress(formatted);
            }
          } else {
            setSyllabusProgress([]);
          }
        } else {
          // Fetch global stats for Admin/Teacher in parallel
          const [studentsRes, feeStatsRes, classesRes] = await Promise.all([
            axios.get('/api/students?limit=1000'),
            user.role === 'SuperAdmin' ? axios.get('/api/fees/stats') : Promise.resolve(null),
            axios.get('/api/classes')
          ]);

          const studentsList = studentsRes.data.data || [];
          const activeStudents = studentsList.filter(s => s.status === 'Active');
          const classesList = classesRes.data.success && Array.isArray(classesRes.data.data) ? classesRes.data.data : [];
          setClasses(classesList);
          
          // Compute metrics using Active students
          const counts = {};
          classesList.forEach(c => {
            counts[c] = 0;
          });
          let lowAttendance = 0;
          const currentMonthStr = getCurrentMonthIST();

          activeStudents.forEach(s => {
            counts[s.class_level] = (counts[s.class_level] || 0) + 1;
            const currentAttendance = s.attendance_history?.find(h => h.month === currentMonthStr);
            if (currentAttendance && currentAttendance.total_classes > 0) {
              const rate = (currentAttendance.attended / currentAttendance.total_classes) * 100;
              if (rate < 75) {
                lowAttendance++;
              }
            }
          });

          const totalExpected = feeStatsRes?.data?.data?.totalExpectedRevenue || activeStudents.reduce((sum, s) => sum + ((s.is_free_tier ? 0 : (s.monthly_fee || 0)) * 12), 0);
          const totalCollected = feeStatsRes?.data?.data?.actualCollectedRevenue || 0;
          const totalOutstanding = feeStatsRes?.data?.data?.outstandingBalance || Math.max(0, totalExpected - totalCollected);

          setStats({
            totalStudents: activeStudents.length,
            classCounts: counts,
            expectedRevenue: totalExpected,
            collectedRevenue: totalCollected,
            outstandingRevenue: totalOutstanding,
            lowAttendanceCount: lowAttendance
          });
        }
      } catch (err) {
        console.error('Failed to load dashboard data:', err);
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, [user, refreshTick]);

  // Live Socket.IO attendance sync on Dashboard (updates Student gauge/logs & Admin low-attendance KPI live)
  useEffect(() => {
    if (!user) return;
    if (!socket.connected) socket.connect();

    const joinDashboardRooms = () => {
      if (user.role === 'Student') {
        const myId = user.studentProfile?._id || (typeof user.studentProfile === 'string' ? user.studentProfile : null);
        const myClass = user.studentProfile?.class_level;
        if (myId) socket.emit('join_room', `USER_${myId}`);
        if (myClass) {
          socket.emit('join_room', myClass.trim().toUpperCase());
        }
      } else {
        socket.emit('join_room', 'GATE_MONITOR');
      }
    };

    joinDashboardRooms();

    let debounceTimer = null;
    const handleLiveAttendance = (data) => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(async () => {
        debounceTimer = null;
        try {
          if (user.role === 'Student') {
            const myId = user.studentProfile?._id || (typeof user.studentProfile === 'string' ? user.studentProfile : null);
            if (!myId) return;
            const myClass = user.studentProfile?.class_level;
            if (data?.student_id && data.student_id !== String(myId)) return;
            if (!data?.student_id && myClass && data?.class_level?.toUpperCase() !== myClass.toUpperCase()) return;

            const [studentRes, attRes] = await Promise.all([
              axios.get(`/api/students/${myId}`, { skipDedup: true }),
              axios.get(`/api/students/${myId}/attendance`, { skipDedup: true })
            ]);
            if (studentRes.data.success) setStudentDetails(studentRes.data.data);
            if (attRes.data.success) setDailyAttendanceLogs(attRes.data.data);
          } else {
            const studentsRes = await axios.get('/api/students?limit=1000', { skipDedup: true });
            if (studentsRes.data.success) {
              const activeStudents = (studentsRes.data.data || []).filter(s => s.status === 'Active');
              const currentMonthStr = getCurrentMonthIST();
              let lowAttendance = 0;
              activeStudents.forEach(s => {
                const currentAttendance = s.attendance_history?.find(h => h.month === currentMonthStr);
                if (currentAttendance && currentAttendance.total_classes > 0) {
                  const rate = (currentAttendance.attended / currentAttendance.total_classes) * 100;
                  if (rate < 75) lowAttendance++;
                }
              });
              setStats(prev => ({
                ...prev,
                totalStudents: activeStudents.length,
                lowAttendanceCount: lowAttendance
              }));
            }
          }
        } catch (err) {
          console.error('Failed live attendance refresh on dashboard:', err);
        }
      }, 1200);
    };

    socket.on('connect', joinDashboardRooms);
    socket.on('attendance_updated', handleLiveAttendance);
    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      socket.off('connect', joinDashboardRooms);
      socket.off('attendance_updated', handleLiveAttendance);
    };
  }, [user]);

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center min-h-[60vh]">
        <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-primary-500"></div>
      </div>
    );
  }

  // --- STUDENT / PARENT VIEW ---
  if (user?.role === 'Student') {
    // Fallback data if student doesn't have records yet
    const attendanceRecords = studentDetails?.attendance_history || [];
    const recentScores = studentDetails?.test_scores || [];
    const tuitionScores = studentDetails?.tuition_test_scores || [];
    
    const currentMonthStr = getCurrentMonthIST();
    const latestAttendance =
      attendanceRecords.find(r => r.month === currentMonthStr) ||
      { total_classes: 0, attended: 0 };
    const attendancePercentage = latestAttendance.total_classes > 0 
      ? Math.round((latestAttendance.attended / latestAttendance.total_classes) * 100) 
      : 100;

    const attendanceColor = attendancePercentage >= 75 
      ? 'text-emerald-400 border-emerald-500/20 bg-emerald-500/5' 
      : attendancePercentage >= 50 
        ? 'text-amber-400 border-amber-500/20 bg-amber-500/5' 
        : 'text-rose-400 border-rose-500/20 bg-rose-500/5';

    // Prepare chart data for student performance curve
    const chartData = recentScores.map(score => ({
      name: score.test_name,
      percentage: score.total_marks > 0 ? Math.round((score.marks_obtained / score.total_marks) * 100) : 0,
      subject: score.subject
    })).slice(-6); // Last 6 tests

    return (
      <div className="space-y-6">
        {/* Welcome Section */}
        <div className="glass-panel p-4 sm:p-6 rounded-2xl border border-dark-800 flex flex-col md:flex-row md:items-center justify-between gap-4 relative overflow-hidden">
          <div className="absolute top-0 right-0 p-8 opacity-10 pointer-events-none">
            <BookOpen size={120} className="text-primary-500" />
          </div>
          <div className="flex items-center gap-4">
            {user?.profile_pic ? (
              <img 
                src={resolveAssetUrl(user.profile_pic)} 
                alt="Profile" 
                className="w-16 h-16 rounded-2xl object-cover border-2 border-primary-500/25 shadow-md shadow-primary-500/5"
              />
            ) : (
              <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-primary-600 to-indigo-400 flex items-center justify-center font-bold text-white text-2xl shadow-md">
                {(user?.email?.[0] || 'U').toUpperCase()}
              </div>
            )}
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-white font-outfit">
                Hello, {studentDetails?.name || 'Student'}!
              </h1>
              <p className="text-slate-400 text-sm mt-1 font-medium">
                Here's a breakdown of your academic progress for Class {studentDetails?.class_level || 'N/A'}.
              </p>
            </div>
          </div>
          <div className="flex gap-2">
            <span 
              className="px-3 py-1.5 rounded-xl bg-dark-900 border border-dark-800 text-xs font-semibold text-slate-300 flex items-center gap-1"
              title="Roll number is determined dynamically by your progress rank in class (combining test scores and attendance)."
            >
              Roll No (Rank): {studentDetails?.roll_number || 'N/A'}
              {studentDetails?.roll_number === '01' && <span className="text-amber-400 text-sm ml-1 select-none">👑</span>}
            </span>
            <span className="px-3 py-1.5 rounded-xl bg-primary-950/40 border border-primary-800/30 text-xs font-semibold text-primary-400">
              Status: {studentDetails?.status || 'Active'}
            </span>
          </div>
        </div>

        {/* Dashboard Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Card 1: Attendance Gauge */}
          <div className="glass-card-hover p-4 sm:p-6 rounded-2xl flex flex-col items-center justify-center text-center">
            <h3 className="text-slate-400 text-sm font-semibold uppercase tracking-wider mb-4 self-start font-outfit">Monthly Attendance</h3>
            <div className={`relative flex items-center justify-center w-28 h-28 rounded-full border-4 ${attendanceColor.split(' ')[1]} mb-4 shadow-lg`}>
              <div className="text-2xl font-black text-white font-outfit">{attendancePercentage}%</div>
              <Percent className="absolute top-2 right-2 text-slate-500" size={12} />
            </div>
            <p className="text-sm font-semibold text-white">
              {latestAttendance.attended} of {latestAttendance.total_classes} Classes Attended
            </p>
            <span className={`mt-3 px-3 py-1 rounded-full text-xs font-semibold border ${attendanceColor.split(' ').slice(0,2).join(' ')}`}>
              {attendancePercentage >= 75 ? 'Compliant Status' : attendancePercentage >= 50 ? 'Warning Threshold' : 'Critical Non-compliant'}
            </span>

            {/* Recent Daily Logs list */}
            <div className="mt-4 pt-3 border-t border-dark-800/60 w-full">
              <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider block mb-2 text-left font-outfit">Recent Daily Logs</span>
              <div className="space-y-1.5 max-h-24 overflow-y-auto">
                {dailyAttendanceLogs.slice(0, 4).map((log, i) => (
                  <div key={i} className="flex justify-between items-center text-[10px] font-mono">
                    <span className="text-slate-400 flex items-center gap-1.5">
                      {new Date(log.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                      {log.session_name && (
                        <span className="text-[9px] font-bold text-primary-400 bg-primary-950/80 border border-primary-900 px-1 py-0.5 rounded font-mono">
                          {log.session_name}
                        </span>
                      )}
                    </span>
                    <span className={`font-bold ${log.status === 'Present' ? 'text-emerald-400' : 'text-rose-400'}`}>{log.status}</span>
                  </div>
                ))}
                {dailyAttendanceLogs.length === 0 && (
                  <span className="text-[10px] text-slate-500 block text-left">No logs found</span>
                )}
              </div>
            </div>
          </div>

          {/* Card 2: Syllabus Status */}
          <div className="glass-card-hover p-4 sm:p-6 rounded-2xl flex flex-col justify-between">
            <div>
              <h3 className="text-slate-400 text-sm font-semibold uppercase tracking-wider mb-3 font-outfit">Syllabus Progress</h3>
              <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
                {syllabusProgress.length > 0 ? (
                  syllabusProgress.map((item, index) => {
                    const barColor = item.percentage >= 75
                      ? 'bg-emerald-500'
                      : item.percentage >= 50
                        ? 'bg-indigo-500'
                        : 'bg-rose-500';
                    return (
                      <div key={index}>
                        <div className="flex justify-between text-xs font-medium mb-1">
                          <span className="text-slate-350">{item.subject}</span>
                          <span className="text-slate-400">{item.percentage}% Complete</span>
                        </div>
                        <div className="w-full bg-dark-900 rounded-full h-1.5">
                          <div className={`${barColor} h-1.5 rounded-full transition-all duration-300`} style={{ width: `${item.percentage}%` }}></div>
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <div className="text-center py-6 text-slate-500 text-xs border border-dashed border-dark-850 rounded-xl">
                    No subjects loaded
                  </div>
                )}
              </div>
            </div>
            <div className="mt-4 pt-4 border-t border-dark-800/60 text-xs text-slate-400 flex justify-between items-center shrink-0">
              <span>Running Chapter Logs</span>
              <Link to="/lms" className="text-primary-400 hover:text-primary-300 font-semibold flex items-center font-outfit">
                LMS Handouts <ChevronRight size={14} />
              </Link>
            </div>
          </div>
        </div>

        {/* --- MERGED SPECIAL BATCHES SECTION FOR STUDENT --- */}
        <div className="glass-panel p-4 sm:p-6 rounded-2xl border border-dark-800/80 space-y-4 shadow-xl">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-dark-800/60 pb-3 gap-3">
            <div className="flex items-center gap-2.5">
              <span className="p-2 rounded-xl bg-primary-500/10 text-primary-400 border border-primary-500/20 shrink-0">
                <Zap size={18} className="animate-pulse" />
              </span>
              <div>
                <h3 className="text-base font-extrabold text-white font-outfit">
                  Enrolled Special Batches & Coaching Cohorts
                </h3>
                <p className="text-xs text-slate-400">
                  Your specialized Foundation, Olympiad, and Remedial batch enrollments
                </p>
              </div>
            </div>
            <span className="text-xs font-bold font-mono px-3 py-1 rounded-xl bg-primary-500/10 text-primary-400 border border-primary-500/20 self-start sm:self-auto shrink-0">
              {mySpecialBatches.length} Enrolled
            </span>
          </div>

          {mySpecialBatches.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500 bg-dark-950/40 rounded-xl border border-dark-850">
              You are currently not enrolled in any extra special coaching batches.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {mySpecialBatches.map(batch => {
                const currentStudentId = user?.studentProfile?._id || studentDetails?._id;
                const myRecord = batch.students?.find(s => s && s._id && (
                  (currentStudentId && s._id.toString() === currentStudentId.toString()) ||
                  (studentDetails?.name && s.name?.toLowerCase() === studentDetails.name.toLowerCase()) ||
                  (user?.email && s.name?.toLowerCase() === user.email.split('@')[0].toLowerCase())
                ));

                const meritRank = myRecord?.batch_merit_rank ?? '-';
                const attendancePct = myRecord?.batch_attendance_pct !== undefined ? myRecord.batch_attendance_pct : 100;
                const testAvgPct = myRecord?.batch_test_avg_pct || 0;

                return (
                  <div key={batch._id} className="bg-dark-900/60 p-4 rounded-2xl border border-dark-800/80 hover:border-primary-500/40 transition-all duration-200 space-y-3 relative overflow-hidden group">
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="text-sm font-extrabold text-white font-outfit group-hover:text-primary-300 transition truncate">
                            {batch.name}
                          </h4>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-primary-500/10 text-primary-400 border border-primary-500/20 shrink-0">
                            {batch.subject}
                          </span>
                        </div>
                        {batch.description && (
                          <p className="text-xs text-slate-400 line-clamp-1 mt-1">{batch.description}</p>
                        )}
                      </div>

                      <Link
                        to="/chats"
                        state={{ targetRoom: `BATCH_${batch._id}` }}
                        className="px-3 py-1.5 rounded-xl bg-primary-600 hover:bg-primary-500 text-white font-bold text-xs transition flex items-center justify-center gap-1.5 self-start sm:self-auto shrink-0 shadow-md shadow-primary-500/20"
                        title="Open Live Chat Room & Lounge"
                      >
                        <MessageSquare size={13} />
                        <span>Chat & Lounge</span>
                      </Link>
                    </div>

                    {/* Student Performance Metrics Bar */}
                    <div className="grid grid-cols-3 gap-2 bg-dark-950/60 p-2.5 rounded-xl border border-dark-850 text-center text-xs font-mono">
                      <div>
                        <span className="text-[9px] text-slate-500 uppercase font-normal block">Merit Rank</span>
                        <span className="text-amber-400 font-bold">#{meritRank}</span>
                      </div>
                      <div className="border-l border-dark-800">
                        <span className="text-[9px] text-slate-500 uppercase font-normal block">Attendance</span>
                        <span className={attendancePct >= 75 ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                          {attendancePct}%
                        </span>
                      </div>
                      <div className="border-l border-dark-800">
                        <span className="text-[9px] text-slate-500 uppercase font-normal block">Exam Avg</span>
                        <span className="text-indigo-400 font-bold">{testAvgPct}%</span>
                      </div>
                    </div>

                    {/* Schedule Slots Preview */}
                    {batch.schedule && batch.schedule.length > 0 && (
                      <div className="space-y-1 text-[11px]">
                        <span className="text-[10px] uppercase font-bold text-slate-500 block font-mono">Weekly Timetable Slots:</span>
                        <div className="flex flex-wrap gap-1.5">
                          {batch.schedule.map((slot, sIdx) => (
                            <span key={sIdx} className="px-2 py-0.5 rounded-lg bg-dark-950 border border-dark-800 text-slate-300 font-mono text-[10px] flex items-center gap-1">
                              <Clock size={10} className="text-amber-400" />
                              {slot.day}: {slot.start_time}-{slot.end_time} ({slot.room || 'Extra Room'})
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Extra LMS Handouts Preview */}
                    {batch.extra_lessons && batch.extra_lessons.length > 0 && (
                      <div className="pt-2 border-t border-dark-800/40 text-[11px] space-y-1">
                        <span className="text-[10px] uppercase font-bold text-slate-500 block font-mono">LMS Handouts ({batch.extra_lessons.length}):</span>
                        <div className="space-y-1">
                          {batch.extra_lessons.slice(0, 2).map(les => (
                            <div key={les._id} className="flex items-center justify-between bg-dark-950/40 p-2 rounded-lg border border-dark-850">
                              <span className="text-slate-300 truncate font-medium">{les.title}</span>
                              {resolveAssetUrl(les.file_url) && (
                                <a
                                  href={resolveAssetUrl(les.file_url)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-primary-400 hover:text-white font-bold text-[10px] flex items-center gap-1 shrink-0 ml-2"
                                >
                                  <ExternalLink size={11} />
                                  <span>Download</span>
                                </a>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Student Class Timetable Card */}
        <ClassTimetable
          timetable={timetable}
          studentGrade={studentDetails?.class_level || ''}
          userRole={user?.role}
          availableClasses={classes}
          loading={loading}
        />

        {/* Charts & Marks */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Performance curve chart */}
          <div className="glass-panel p-4 sm:p-6 rounded-2xl border border-dark-800 lg:col-span-2">
            <h3 className="text-white text-base font-bold font-outfit mb-6 flex items-center gap-2">
              <TrendingUp className="text-primary-500" size={18} />
              <span>Academic Performance Curve</span>
            </h3>
            <div className="h-64">
              {chartData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartData}>
                    <defs>
                      <linearGradient id="performanceGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#6366f1" stopOpacity={0.35}/>
                        <stop offset="95%" stopColor="#6366f1" stopOpacity={0}/>
                      </linearGradient>
                      <linearGradient id="performanceLineGrad" x1="0" y1="0" x2="1" y2="0">
                        <stop offset="0%" stopColor="#6366f1" />
                        <stop offset="50%" stopColor="#818cf8" />
                        <stop offset="100%" stopColor="#fbbf24" />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke={isLight ? '#cbd5e1' : '#2e3155'} opacity={isLight ? 0.65 : 0.3} />
                    <XAxis dataKey="name" stroke={isLight ? '#475569' : '#94a3b8'} fontSize={11} tickLine={false} axisLine={false} />
                    <YAxis domain={[0, 100]} stroke={isLight ? '#475569' : '#94a3b8'} fontSize={11} tickLine={false} axisLine={false} />
                    <Tooltip content={<CustomTooltip />} />
                    <Area 
                      type="monotone" 
                      dataKey="percentage" 
                      stroke="url(#performanceLineGrad)" 
                      strokeWidth={3} 
                      fill="url(#performanceGrad)" 
                      dot={{ fill: '#6366f1', stroke: isLight ? '#ffffff' : '#1b1c31', strokeWidth: 2, r: 5 }} 
                      activeDot={{ fill: '#fbbf24', stroke: isLight ? '#ffffff' : '#1b1c31', strokeWidth: 2, r: 8 }} 
                    />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex flex-col items-center justify-center border border-dashed border-dark-800 rounded-2xl bg-dark-950/10 p-6 select-none animate-fadeIn">
                  <div className="w-12 h-12 rounded-xl bg-dark-900 border border-dark-800 flex items-center justify-center text-slate-500 mb-3 shadow-inner">
                    <TrendingUp size={22} />
                  </div>
                  <span className="text-xs font-bold text-slate-300">No score records found</span>
                  <span className="text-[10px] text-slate-500 text-center max-w-xs mt-1 leading-normal">
                    Academic performance tracking curves will render automatically once you participate in term examinations.
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Recent Marks / Attendance Tabs Card */}
          <div className="glass-panel p-4 sm:p-6 rounded-2xl border border-dark-800 flex flex-col h-[22rem]">
            <div className="flex justify-between items-center border-b border-dark-800 pb-3 mb-4 shrink-0">
              <div className="flex gap-2 bg-dark-950 p-0.5 rounded-lg border border-dark-850">
                <button
                  type="button"
                  onClick={() => setRightPanelTab('scores')}
                  className={`px-2.5 py-1 rounded-md text-xs font-bold transition ${
                    rightPanelTab === 'scores'
                      ? 'bg-primary-600 text-white'
                      : 'text-slate-500 hover:text-slate-300'
                  }`}
                >
                  Exam Scores
                </button>
                <button
                  type="button"
                  onClick={() => setRightPanelTab('attendance')}
                  className={`px-2.5 py-1 rounded-md text-xs font-bold transition ${
                    rightPanelTab === 'attendance'
                      ? 'bg-primary-600 text-white'
                      : 'text-slate-500 hover:text-slate-300'
                  }`}
                >
                  Attendance Logs
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto pr-1">
              {rightPanelTab === 'scores' ? (
                <div className="space-y-3">
                  {recentScores.length > 0 ? (
                    recentScores.map((score, index) => (
                      <div key={index} className="flex justify-between items-center p-3 rounded-xl bg-dark-900/50 border border-dark-900/80 font-outfit">
                        <div>
                          <h4 className="text-sm font-semibold text-white">{score.test_name}</h4>
                          <span className="text-[10px] text-slate-400 block mt-0.5">{score.subject} • {new Date(score.date).toLocaleDateString()}</span>
                        </div>
                        <span className="text-sm font-bold text-indigo-400 font-mono">
                          {score.marks_obtained}/{score.total_marks}
                        </span>
                      </div>
                    ))
                  ) : (
                    <div className="text-center py-12 text-slate-500 text-sm">
                      No tests logged yet.
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  {dailyAttendanceLogs.length > 0 ? (
                    dailyAttendanceLogs.map((log, index) => (
                      <div key={index} className="flex justify-between items-center p-3 rounded-xl bg-dark-900/50 border border-dark-900/80 font-mono">
                        <div>
                          <h4 className="text-xs font-bold text-white">
                            {new Date(log.date).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}
                          </h4>
                          <span className="text-[9px] text-slate-500 block mt-0.5">Daily Session</span>
                        </div>
                        <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded ${
                          log.status === 'Present'
                            ? 'bg-emerald-500/10 text-emerald-450 border border-emerald-500/20'
                            : 'bg-rose-500/10 text-rose-450 border border-rose-500/20'
                        }`}>
                          {log.status}
                        </span>
                      </div>
                    ))
                  ) : (
                    <div className="text-center py-12 text-slate-500 text-sm">
                      No attendance logs recorded yet.
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
        {/* Scores Grid */}
        <div className="grid grid-cols-1 2xl:grid-cols-2 gap-6">
          {/* School Exam Scores Section */}
          <div className="glass-panel p-4 sm:p-6 rounded-2xl border border-dark-800 space-y-4">
            <div className="border-b border-dark-800 pb-4 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
              <div>
                <h3 className="text-white text-base font-bold font-outfit flex items-center gap-2">
                  <BookOpen className="text-primary-500" size={18} />
                  <span>School Exam Scores</span>
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">Comprehensive history of your academic evaluations and test scores</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <span className="px-3 py-1.5 rounded-xl bg-dark-900 border border-dark-850 text-xs font-semibold text-slate-350">
                  Tests Conducted: {recentScores.length}
                </span>
                {recentScores.length > 0 && (
                  <span className="px-3 py-1.5 rounded-xl bg-emerald-950/40 border border-emerald-800/30 text-xs font-semibold text-emerald-400">
                    Average: {Math.round(recentScores.reduce((sum, s) => sum + (s.total_marks > 0 ? (s.marks_obtained / s.total_marks * 100) : 0), 0) / recentScores.length)}%
                  </span>
                )}
              </div>
            </div>

            {recentScores.length > 0 ? (
              <>
                {/* Desktop Table view */}
                <div className="hidden lg:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-dark-800/60 text-slate-400 text-xs font-semibold uppercase tracking-wider font-mono">
                        <th className="pb-3 pl-2">Exam / Test Name</th>
                        <th className="pb-3">Subject</th>
                        <th className="pb-3">Date</th>
                        <th className="pb-3 text-right">Marks</th>
                        <th className="pb-3 text-right">Percentage</th>
                        <th className="pb-3 pr-2 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-dark-850/40 text-sm">
                      {recentScores.map((score, index) => {
                        const percentage = score.total_marks > 0 ? Math.round((score.marks_obtained / score.total_marks) * 100) : 0;
                        let badgeClass = '';
                        let statusLabel = '';
                        if (percentage >= 85) {
                          badgeClass = 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20';
                          statusLabel = 'Excellent';
                        } else if (percentage >= 60) {
                          badgeClass = 'bg-indigo-500/10 text-indigo-400 border border-indigo-500/20';
                          statusLabel = 'Good';
                        } else if (percentage >= 40) {
                          badgeClass = 'bg-amber-500/10 text-amber-400 border border-amber-500/20';
                          statusLabel = 'Passed';
                        } else {
                          badgeClass = 'bg-rose-500/10 text-rose-450 border border-rose-500/20';
                          statusLabel = 'Needs Review';
                        }

                        return (
                          <tr key={score._id || index} className="hover:bg-dark-900/20 transition duration-150">
                            <td className="py-3.5 pl-2 font-semibold text-white font-outfit">{score.test_name}</td>
                            <td className="py-3.5 text-slate-350 font-medium">{score.subject}</td>
                            <td className="py-3.5 text-slate-450 text-xs font-mono">
                              {new Date(score.date).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}
                            </td>
                            <td className="py-3.5 text-right font-mono font-semibold text-slate-200">
                              {score.marks_obtained} <span className="text-slate-500">/ {score.total_marks}</span>
                            </td>
                            <td className="py-3.5 text-right">
                              <div className="inline-flex flex-col items-end gap-1">
                                <span className="font-mono font-bold text-primary-400">{percentage}%</span>
                                <div className="w-16 bg-dark-900 rounded-full h-1">
                                  <div 
                                    className={`h-1 rounded-full ${percentage >= 85 ? 'bg-emerald-500' : percentage >= 40 ? 'bg-primary-500' : 'bg-rose-500'}`} 
                                    style={{ width: `${percentage}%` }}
                                  />
                                </div>
                              </div>
                            </td>
                            <td className="py-3.5 pr-2 text-right">
                              <span className={`px-2.5 py-1 rounded-lg text-[10px] font-extrabold tracking-wide uppercase ${badgeClass}`}>
                                {statusLabel}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Card view */}
                <div className="grid grid-cols-1 gap-3 lg:hidden">
                  {recentScores.map((score, index) => {
                    const percentage = score.total_marks > 0 ? Math.round((score.marks_obtained / score.total_marks) * 100) : 0;
                    let badgeClass = '';
                    let statusLabel = '';
                    if (percentage >= 85) {
                      badgeClass = 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20';
                      statusLabel = 'Excellent';
                    } else if (percentage >= 60) {
                      badgeClass = 'bg-indigo-500/10 text-indigo-400 border border-indigo-500/20';
                      statusLabel = 'Good';
                    } else if (percentage >= 40) {
                      badgeClass = 'bg-amber-500/10 text-amber-400 border border-amber-500/20';
                      statusLabel = 'Passed';
                    } else {
                      badgeClass = 'bg-rose-500/10 text-rose-450 border border-rose-500/20';
                      statusLabel = 'Needs Review';
                    }

                    return (
                      <div key={score._id || index} className="p-4 rounded-xl bg-dark-900/40 border border-dark-850 space-y-3">
                        <div className="flex justify-between items-start">
                          <div>
                            <h4 className="text-sm font-semibold text-white font-outfit">{score.test_name}</h4>
                            <span className="text-xs text-slate-455 mt-0.5 block">{score.subject}</span>
                          </div>
                          <span className={`px-2 py-0.5 rounded text-[9px] font-extrabold tracking-wide uppercase ${badgeClass}`}>
                            {statusLabel}
                          </span>
                        </div>
                        
                        <div className="flex justify-between items-center pt-2 border-t border-dark-800/40">
                          <div className="text-[10px] text-slate-500 font-mono">
                            {new Date(score.date).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}
                          </div>
                          <div className="flex items-center gap-3">
                            <span className="text-xs font-mono font-semibold text-slate-350">
                              {score.marks_obtained}/{score.total_marks}
                            </span>
                            <span className="text-xs font-mono font-bold text-primary-400">{percentage}%</span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            ) : (
              <div className="text-center py-10 text-slate-500 text-xs border border-dashed border-dark-850 rounded-xl">
                No school exam scores logged in your profile yet.
              </div>
            )}
          </div>

          {/* Tuition Exam Scores Section */}
          <div className="glass-panel p-4 sm:p-6 rounded-2xl border border-dark-800 space-y-4">
            <div className="border-b border-dark-800 pb-4 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
              <div>
                <h3 className="text-white text-base font-bold font-outfit flex items-center gap-2">
                  <TrendingUp className="text-emerald-500" size={18} />
                  <span>Tuition Exam Scores</span>
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">Comprehensive history of your evaluation and tests at the tuition center</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <span className="px-3 py-1.5 rounded-xl bg-dark-900 border border-dark-850 text-xs font-semibold text-slate-300">
                  Tests Conducted: {tuitionScores.length}
                </span>
                {tuitionScores.length > 0 && (
                  <span className="px-3 py-1.5 rounded-xl bg-emerald-950/40 border border-emerald-800/30 text-xs font-semibold text-emerald-400">
                    Average: {Math.round(tuitionScores.reduce((sum, s) => sum + (s.total_marks > 0 ? (s.marks_obtained / s.total_marks * 100) : 0), 0) / tuitionScores.length)}%
                  </span>
                )}
              </div>
            </div>

            {tuitionScores.length > 0 ? (
              <>
                {/* Desktop Table view */}
                <div className="hidden lg:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-dark-800/60 text-slate-400 text-xs font-semibold uppercase tracking-wider font-mono">
                        <th className="pb-3 pl-2">Exam / Test Name</th>
                        <th className="pb-3">Subject</th>
                        <th className="pb-3">Date</th>
                        <th className="pb-3 text-right">Marks</th>
                        <th className="pb-3 text-right">Percentage</th>
                        <th className="pb-3 pr-2 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-dark-850/40 text-sm">
                      {tuitionScores.map((score, index) => {
                        const percentage = score.total_marks > 0 ? Math.round((score.marks_obtained / score.total_marks) * 100) : 0;
                        let badgeClass = '';
                        let statusLabel = '';
                        if (percentage >= 85) {
                          badgeClass = 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20';
                          statusLabel = 'Excellent';
                        } else if (percentage >= 60) {
                          badgeClass = 'bg-indigo-500/10 text-indigo-400 border border-indigo-500/20';
                          statusLabel = 'Good';
                        } else if (percentage >= 40) {
                          badgeClass = 'bg-amber-500/10 text-amber-400 border border-amber-500/20';
                          statusLabel = 'Passed';
                        } else {
                          badgeClass = 'bg-rose-500/10 text-rose-450 border border-rose-500/20';
                          statusLabel = 'Needs Review';
                        }

                        return (
                          <tr key={score._id || index} className="hover:bg-dark-900/20 transition duration-150">
                            <td className="py-3.5 pl-2 font-semibold text-white font-outfit">{score.test_name}</td>
                            <td className="py-3.5 text-slate-350 font-medium">{score.subject}</td>
                            <td className="py-3.5 text-slate-450 text-xs font-mono">
                              {new Date(score.date).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}
                            </td>
                            <td className="py-3.5 text-right font-mono font-semibold text-slate-200">
                              {score.marks_obtained} <span className="text-slate-500">/ {score.total_marks}</span>
                            </td>
                            <td className="py-3.5 text-right">
                              <div className="inline-flex flex-col items-end gap-1">
                                <span className="font-mono font-bold text-emerald-400">{percentage}%</span>
                                <div className="w-16 bg-dark-900 rounded-full h-1">
                                  <div 
                                    className={`h-1 rounded-full ${percentage >= 85 ? 'bg-emerald-500' : percentage >= 40 ? 'bg-emerald-600' : 'bg-rose-500'}`} 
                                    style={{ width: `${percentage}%` }}
                                  />
                                </div>
                              </div>
                            </td>
                            <td className="py-3.5 pr-2 text-right">
                              <span className={`px-2.5 py-1 rounded-lg text-[10px] font-extrabold tracking-wide uppercase ${badgeClass}`}>
                                {statusLabel}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Card view */}
                <div className="grid grid-cols-1 gap-3 lg:hidden">
                  {tuitionScores.map((score, index) => {
                    const percentage = score.total_marks > 0 ? Math.round((score.marks_obtained / score.total_marks) * 100) : 0;
                    let badgeClass = '';
                    let statusLabel = '';
                    if (percentage >= 85) {
                      badgeClass = 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20';
                      statusLabel = 'Excellent';
                    } else if (percentage >= 60) {
                      badgeClass = 'bg-indigo-500/10 text-indigo-400 border border-indigo-500/20';
                      statusLabel = 'Good';
                    } else if (percentage >= 40) {
                      badgeClass = 'bg-amber-500/10 text-amber-400 border border-amber-500/20';
                      statusLabel = 'Passed';
                    } else {
                      badgeClass = 'bg-rose-500/10 text-rose-450 border border-rose-500/20';
                      statusLabel = 'Needs Review';
                    }

                    return (
                      <div key={score._id || index} className="p-4 rounded-xl bg-dark-900/40 border border-dark-850 space-y-3">
                        <div className="flex justify-between items-start">
                          <div>
                            <h4 className="text-sm font-semibold text-white font-outfit">{score.test_name}</h4>
                            <span className="text-xs text-slate-455 mt-0.5 block">{score.subject}</span>
                          </div>
                          <span className={`px-2 py-0.5 rounded text-[9px] font-extrabold tracking-wide uppercase ${badgeClass}`}>
                            {statusLabel}
                          </span>
                        </div>
                        
                        <div className="flex justify-between items-center pt-2 border-t border-dark-800/40">
                          <div className="text-[10px] text-slate-500 font-mono">
                            {new Date(score.date).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}
                          </div>
                          <div className="flex items-center gap-3">
                            <span className="text-xs font-mono font-semibold text-slate-300">
                              {score.marks_obtained}/{score.total_marks}
                            </span>
                            <span className="text-xs font-mono font-bold text-emerald-400">{percentage}%</span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            ) : (
              <div className="text-center py-10 text-slate-500 text-xs border border-dashed border-dark-850 rounded-xl">
                No tuition exam scores logged in your profile yet.
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // --- ADMIN / TEACHER VIEW ---
  // Dynamic Pie chart colors
  const COLORS = ['#6366f1', '#3b82f6', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6', '#06b6d4', '#14b8a6', '#f43f5e'];

  // Pie chart data
  const totalStudentsEnrolled = classes.reduce((sum, c) => sum + (stats.classCounts[c] || 0), 0);
  const pieData = classes.map((c, index) => {
    const val = stats.classCounts[c] || 0;
    return {
      name: `Class ${c}`,
      value: val,
      percentage: totalStudentsEnrolled > 0 ? Math.round((val / totalStudentsEnrolled) * 100) : 0,
      color: COLORS[index % COLORS.length]
    };
  });

  return (
    <div className="space-y-6">
      {/* Welcome & Stats Row - Redesigned to be a gorgeous premium header card */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-primary-900/40 via-dark-900/30 to-indigo-900/20 border border-dark-800/80 p-6 sm:p-8 shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="absolute top-0 right-0 p-8 opacity-10 pointer-events-none">
          <BookOpen size={160} className="text-primary-500" />
        </div>
        <div className="relative z-10 flex items-center gap-4 animate-fadeIn">
          {user?.profile_pic ? (
            <img 
              src={resolveAssetUrl(user.profile_pic)} 
              alt="Profile" 
              className="w-16 h-16 rounded-2xl object-cover border-2 border-primary-500/25 shadow-md shadow-primary-500/5"
            />
          ) : (
            <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-primary-600 to-indigo-400 flex items-center justify-center font-bold text-white text-2xl shadow-md">
              {(user?.email?.[0] || 'U').toUpperCase()}
            </div>
          )}
          <div>
            <span className="px-2.5 py-1 rounded-md text-[10px] font-extrabold uppercase tracking-widest bg-primary-500/10 text-primary-400 border border-primary-500/20">
              System Command
            </span>
            <h1 className="text-3xl font-extrabold tracking-tight text-white font-outfit mt-1">EduStride Control Center</h1>
            <p className="text-slate-400 text-xs sm:text-sm max-w-2xl mt-0.5 font-medium">
              Welcome back, {user?.role}! Inspect live student counts, financial metrics, and operational dashboards.
            </p>
          </div>
        </div>
        <div className="relative z-10 text-xs text-slate-400 flex items-center gap-2 bg-dark-950/40 border border-dark-800/80 px-3.5 py-2 rounded-xl h-fit shrink-0 self-start md:self-center font-mono">
          <Calendar size={14} className="text-primary-500" />
          <span>{new Date().toLocaleDateString(undefined, { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' })}</span>
        </div>
      </div>

      {/* Quick Actions Shortcuts Bar */}
      <div className="p-3.5 sm:p-4 rounded-2xl glass-panel border border-dark-800/80 space-y-2.5 sm:space-y-0 sm:flex sm:flex-wrap sm:items-center sm:gap-3">
        <div className="flex items-center justify-between sm:justify-start gap-1.5 shrink-0">
          <span className="text-[10px] sm:text-[11px] font-extrabold uppercase tracking-widest text-slate-400 font-outfit flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
            Quick Navigation
          </span>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 sm:gap-2.5 w-full sm:w-auto">
          <Link to={`/class/${classes[0] || 'VII'}`} className="px-3 py-2.5 sm:px-3.5 sm:py-2 rounded-xl bg-dark-900/90 hover:bg-primary-600/20 hover:border-primary-500/40 border border-dark-800 text-xs font-semibold text-white transition flex items-center justify-center sm:justify-start gap-2 group shadow-sm active:scale-95">
            <Users size={14} className="text-primary-400 group-hover:scale-110 transition-transform shrink-0" />
            <span className="truncate">Class Roster</span>
          </Link>
          {user?.role === 'SuperAdmin' && (
            <Link to="/fees" className="px-3 py-2.5 sm:px-3.5 sm:py-2 rounded-xl bg-dark-900/90 hover:bg-emerald-600/20 hover:border-emerald-500/40 border border-dark-800 text-xs font-semibold text-white transition flex items-center justify-center sm:justify-start gap-2 group shadow-sm active:scale-95">
              <CreditCard size={14} className="text-emerald-400 group-hover:scale-110 transition-transform shrink-0" />
              <span className="truncate">Fee Ledgers</span>
            </Link>
          )}
          <Link to="/chats" className="px-3 py-2.5 sm:px-3.5 sm:py-2 rounded-xl bg-dark-900/90 hover:bg-indigo-600/20 hover:border-indigo-500/40 border border-dark-800 text-xs font-semibold text-white transition flex items-center justify-center sm:justify-start gap-2 group shadow-sm active:scale-95">
            <MessageSquare size={14} className="text-indigo-400 group-hover:scale-110 transition-transform shrink-0" />
            <span className="truncate">Class Chats</span>
          </Link>
          <Link to="/lms" className="px-3 py-2.5 sm:px-3.5 sm:py-2 rounded-xl bg-dark-900/90 hover:bg-cyan-600/20 hover:border-cyan-500/40 border border-dark-800 text-xs font-semibold text-white transition flex items-center justify-center sm:justify-start gap-2 group shadow-sm active:scale-95">
            <BookOpen size={14} className="text-cyan-400 group-hover:scale-110 transition-transform shrink-0" />
            <span className="truncate">Study Materials</span>
          </Link>
          {user?.role === 'SuperAdmin' && (
            <Link to="/automations" className="col-span-2 sm:col-span-1 px-3 py-2.5 sm:px-3.5 sm:py-2 rounded-xl bg-dark-900/90 hover:bg-amber-600/20 hover:border-amber-500/40 border border-dark-800 text-xs font-semibold text-white transition flex items-center justify-center sm:justify-start gap-2 group shadow-sm active:scale-95">
              <TrendingUp size={14} className="text-amber-400 group-hover:scale-110 transition-transform shrink-0" />
              <span className="truncate">Automations</span>
            </Link>
          )}
        </div>
      </div>

      {/* Analytics Cards Grid */}
      <div className={`grid grid-cols-1 md:grid-cols-2 ${user?.role === 'SuperAdmin' ? 'lg:grid-cols-4' : 'lg:grid-cols-2'} gap-6`}>
        {/* Total Students */}
        <div className="glass-card-hover p-4 sm:p-6 rounded-2xl relative overflow-hidden group">
          <div className="flex justify-between items-center mb-4">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-400 font-outfit">Active Students</span>
            <div className="p-2.5 rounded-xl bg-primary-600/10 border border-primary-500/20 text-primary-400 group-hover:scale-110 transition-transform shadow-inner">
              <Users size={18} />
            </div>
          </div>
          <p className="text-3xl font-black text-white font-outfit tracking-tight">{stats.totalStudents}</p>
          <span className="text-[10px] font-semibold text-emerald-400 block mt-1.5 flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
            Cross-batch operations active
          </span>
        </div>

        {/* Total Collected Revenue (SuperAdmin only) */}
        {user?.role === 'SuperAdmin' && (
          <div className="glass-card-hover p-4 sm:p-6 rounded-2xl relative overflow-hidden group">
            <div className="flex justify-between items-center mb-4">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400 font-outfit">Collected Revenue</span>
              <div className="p-2.5 rounded-xl bg-emerald-600/10 border border-emerald-500/20 text-emerald-400 group-hover:scale-110 transition-transform shadow-inner">
                <CreditCard size={18} />
              </div>
            </div>
            <p className="text-3xl font-black text-white font-outfit tracking-tight">₹{stats.collectedRevenue.toLocaleString()}</p>
            <span className="text-[10px] font-semibold text-slate-400 block mt-1.5 flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-slate-400"></span>
              Updated real-time via ledger
            </span>
          </div>
        )}

        {/* Outstanding Balance (SuperAdmin only) */}
        {user?.role === 'SuperAdmin' && (
          <div className="glass-card-hover p-4 sm:p-6 rounded-2xl relative overflow-hidden group">
            <div className="flex justify-between items-center mb-4">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400 font-outfit">Outstanding Balance</span>
              <div className="p-2.5 rounded-xl bg-rose-600/10 border border-rose-500/20 text-rose-400 group-hover:scale-110 transition-transform shadow-inner">
                <AlertTriangle size={18} />
              </div>
            </div>
            <p className="text-3xl font-black text-white font-outfit tracking-tight">₹{stats.outstandingRevenue.toLocaleString()}</p>
            <span className="text-[10px] font-semibold text-rose-400 block mt-1.5 flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-rose-400 animate-pulse"></span>
              Pending payment collection
            </span>
          </div>
        )}

        {/* Defaulter / Attendance Warnings */}
        <div className="glass-card-hover p-4 sm:p-6 rounded-2xl relative overflow-hidden group">
          <div className="flex justify-between items-center mb-4">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-400 font-outfit">Low Attendance Alerts</span>
            <div className="p-2.5 rounded-xl bg-amber-600/10 border border-amber-500/20 text-amber-400 group-hover:scale-110 transition-transform shadow-inner">
              <Percent size={18} />
            </div>
          </div>
          <p className="text-3xl font-black text-white font-outfit tracking-tight">{stats.lowAttendanceCount}</p>
          <span className="text-[10px] font-semibold text-amber-400 block mt-1.5 flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400"></span>
            Students below 75% target
          </span>
        </div>
      </div>

      {/* Visual Analytics */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Class distribution charts */}
        <div className="glass-panel p-4 sm:p-6 rounded-2xl border border-dark-800 lg:col-span-2">
          <h3 className="text-white text-base font-bold font-outfit mb-4">Class Enrollment Ratios</h3>
          <div className="flex flex-col md:flex-row items-center justify-around gap-4">
            <div className="w-full md:w-1/2 h-64 relative">
              {/* Central Donut Hole label displaying total enrolled students */}
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none z-0">
                <span className="text-3xl font-black text-white font-outfit leading-none">
                  {totalStudentsEnrolled}
                </span>
                <span className="text-[9px] font-extrabold uppercase tracking-widest text-slate-400 mt-1">
                  Enrolled
                </span>
              </div>
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={pieData}
                    cx="50%"
                    cy="50%"
                    innerRadius={62}
                    outerRadius={82}
                    paddingAngle={4}
                    dataKey="value"
                  >
                    {pieData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} style={{ outline: 'none' }} />
                    ))}
                  </Pie>
                  <Tooltip content={<CustomPieTooltip />} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="space-y-3 w-full md:w-1/3">
              {pieData.map(item => (
                <div key={item.name} className="flex items-center justify-between p-2 rounded-lg bg-dark-900/30 border border-dark-800/40">
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-full" style={{ backgroundColor: item.color }}></span>
                    <span className="text-sm font-semibold text-slate-300">{item.name}</span>
                  </div>
                  <span className="text-sm font-bold text-white">{item.value} Students</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Quick Task Schedules */}
        <div className="glass-panel p-4 sm:p-6 rounded-2xl border border-dark-800 flex flex-col justify-between">
          <div>
            <h3 className="text-white text-base font-bold font-outfit mb-4 flex items-center gap-2">
              <Clock className="text-primary-500" size={18} />
              <span>Cron Daemon Handlers</span>
            </h3>
            <div className="space-y-4">
              <div className="p-3 rounded-xl bg-dark-900 border border-dark-850">
                <div className="flex justify-between items-center mb-1">
                  <span className="text-xs font-bold text-white">Fee Reminder Mailer</span>
                  <span className="text-[10px] bg-primary-600/10 text-primary-400 border border-primary-500/20 px-2 py-0.5 rounded-full font-medium">Monthly (5th)</span>
                </div>
                <p className="text-xs text-slate-400">Scans monthly feeLedgers for outstanding balance notifications.</p>
              </div>

              <div className="p-3 rounded-xl bg-dark-900 border border-dark-850">
                <div className="flex justify-between items-center mb-1">
                  <span className="text-xs font-bold text-white">Attendance Monitor</span>
                  <span className="text-[10px] bg-indigo-600/10 text-indigo-400 border border-indigo-500/20 px-2 py-0.5 rounded-full font-medium">Weekly (Sun)</span>
                </div>
                <p className="text-xs text-slate-400">Notifies guardians for students under the 75% attendance line.</p>
              </div>
            </div>
          </div>
          {user?.role === 'SuperAdmin' && (
            <Link to="/automations" className="w-full mt-4 text-center py-2 rounded-xl bg-dark-900 hover:bg-dark-800 border border-dark-850 text-xs font-semibold text-slate-300 transition duration-150 block">
              Manage Cron Systems
            </Link>
          )}
        </div>
      </div>
    </div>
  );
};

export default Dashboard;
