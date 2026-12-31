import express from 'express';
import crypto from 'crypto';
import mongoose from 'mongoose';
import Student from '../models/Student.js';
import FeeLedger from '../models/FeeLedger.js';
import User from '../models/User.js';
import Attendance from '../models/Attendance.js';
import Timetable from '../models/Timetable.js';
import ClassLevel from '../models/ClassLevel.js';
import SpecialBatch from '../models/SpecialBatch.js';
import GateEntryLog from '../models/GateEntryLog.js';
import FingerprintTemplate from '../models/FingerprintTemplate.js';
import { protect, authorize, requireInstitution } from '../middleware/auth.js';
import { deleteFromCloud } from '../services/cloudStorage.js';
import { getIO, disconnectUserSockets, emitToInstitutionRoom } from '../config/socket.js';
import {
  getISTParts,
  makeSheetLockKey,
  withSheetLock,
  resolveActiveSessionForClass,
  recalculateRollNumbers,
  recalculateMonthlyAttendance,
  emitAttendanceUpdated
} from '../services/attendanceSync.js';
import {
  computeOutgoingFeeArrears,
  isAlreadyPromotedForYear,
  sortPromotionMappingsTopDown,
  resolveStudentPromotionAction,
  buildGraduatedRollNumber,
  startOfDayUTC
} from '../services/promotionService.js';
import { enqueueHardwareDeletesForStudent } from './biometric.js';
import {
  getCampusBillingMode,
  evaluateStudentCurrentFeeStatus,
  VALID_STUDENT_BILLING_MODES
} from '../services/billingService.js';
import { createLogger } from '../utils/logger.js';

const syncLog = createLogger('SYNC');
const gateLog = createLogger('GATE');

const router = express.Router();
router.use(protect, requireInstitution);
const DAYS_OF_WEEK_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];
const ALLOWED_ATTENDANCE_STATUSES = ['Present', 'Absent', 'Late', 'Excused'];
const ALLOWED_PROMOTION_STATUSES = ['Promoted', 'Retained', 'Graduated'];

const parseValidDateString = (rawDate) => {
  if (typeof rawDate !== 'string') return null;
  const cleanDateStr = rawDate.trim().split('T')[0];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDateStr)) return null;
  const normalizedDate = new Date(`${cleanDateStr}T00:00:00.000Z`);
  if (isNaN(normalizedDate.getTime())) return null;
  if (normalizedDate.toISOString().slice(0, 10) !== cleanDateStr) return null;
  return { cleanDateStr, normalizedDate };
};

const buildEmptyMonths = () => MONTH_NAMES.map(m => ({
  month_name: m,
  status: 'Unpaid',
  amount_paid: 0,
  payment_date: null,
  receipt_id: null,
  transaction_method: null,
  transactions: []
}));

// Helper to initialize 12-month ledger for a student (scoped to institution, uses IST year)
const initializeFeeLedger = async (studentId, institutionId, year = Number(getISTParts().dateStr.slice(0, 4))) => {
  const exists = await FeeLedger.findOne({ institution: institutionId, student_id: studentId });
  if (!exists) {
    await FeeLedger.create({
      institution: institutionId,
      student_id: studentId,
      year,
      months: buildEmptyMonths()
    });
  }
};

const runWithOptionalTransaction = async (work) => {
  let session = null;
  try {
    session = await mongoose.startSession();
    return await session.withTransaction(async () => work(session));
  } catch (txErr) {
    const isStandaloneUnsupported =
      txErr?.code === 20 ||
      /Transaction numbers are only allowed on a replica set/i.test(txErr?.message || '');
    if (!isStandaloneUnsupported) throw txErr;
    return await work(null);
  } finally {
    if (session) {
      await session.endSession().catch(() => {});
    }
  }
};

const computePendingArrears = (ledger) => {
  if (!ledger || ledger.arrears_status !== 'Pending') return 0;
  return Math.max(0, (Number(ledger.arrears_balance) || 0) - (Number(ledger.arrears_paid) || 0));
};

// @desc    Get all students (with search, filter, pagination)
// @route   GET /api/students
// @access  Private
router.get('/', async (req, res, next) => {
  try {
    const { class_level, search, fee_status, status, include_graduated, page = 1, limit = 10 } = req.query;
    const cleanSearch = typeof search === 'string' && search.trim() ? search.trim() : '';
    const cleanClassLevel = typeof class_level === 'string' && class_level.trim() ? class_level.trim().toUpperCase() : '';
    const cleanFeeStatus = typeof fee_status === 'string' && ['Paid', 'Unpaid', 'Partial/Pending', 'Not Due Yet'].includes(fee_status)
      ? fee_status
      : '';
    const cleanStatus = typeof status === 'string' && status.trim() ? status.trim() : '';

    const query = { institution: req.institutionId };

    // Enforce class isolation for Student role
    if (req.user.role === 'Student') {
      if (req.user.studentProfile) {
        const selfStudent = await Student.findOne({ _id: req.user.studentProfile, institution: req.institutionId });
        if (!selfStudent) {
          return res.json({ success: true, count: 0, pages: 1, data: [] });
        }
        query.class_level = selfStudent.class_level;

        if (cleanSearch) {
          const escapedSearch = cleanSearch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          query.$or = [
            { name: { $regex: escapedSearch, $options: 'i' } },
            { roll_number: { $regex: escapedSearch, $options: 'i' } }
          ];
        }
      } else {
        return res.json({ success: true, count: 0, pages: 1, data: [] });
      }
    } else {
      // Admin/Teacher filtering
      if (cleanStatus === 'Active' || cleanStatus === 'Inactive') {
        query.status = cleanStatus;
      }
      if (cleanClassLevel && cleanClassLevel !== 'ALL') {
        query.class_level = cleanClassLevel;
      } else if (include_graduated !== 'true' && cleanStatus !== 'Inactive' && cleanStatus !== 'ALL') {
        // Keep active campus rosters and fee ledgers free of historical GRADUATED alumni
        query.class_level = { $ne: 'GRADUATED' };
      }
      if (cleanSearch) {
        const escapedSearch = cleanSearch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        query.$or = [
          { name: { $regex: escapedSearch, $options: 'i' } },
          { roll_number: { $regex: escapedSearch, $options: 'i' } }
        ];
      }
    }

    const [ist, campusBillingMode] = [getISTParts(), await getCampusBillingMode(req.institutionId)];

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(5000, Math.max(1, parseInt(limit, 10) || 10));
    const isStudent = req.user.role === 'Student';
    const selfIdStr = req.user.studentProfile?.toString() || '';

    let students;
    let count;
    let pages;
    const ledgerMap = new Map();

    if (cleanFeeStatus && req.user.role !== 'Student') {
      // Mixed Prepaid + Postpaid campuses can evaluate different target months per student,
      // so compute effective status across candidate students before paginating.
      if (cleanFeeStatus === 'Unpaid' || cleanFeeStatus === 'Not Due Yet' || cleanFeeStatus === 'Partial/Pending') {
        query.is_free_tier = { $ne: true };
      }
      const candidates = await Student.find(query)
        .sort({ class_level: 1, roll_number: 1 })
        .lean();
      const candIds = candidates.filter(s => !s.is_free_tier).map(s => s._id);
      if (candIds.length > 0) {
        const ledgers = await FeeLedger.find({ institution: req.institutionId, student_id: { $in: candIds } }).lean();
        ledgers.forEach(l => ledgerMap.set(l.student_id.toString(), l));
      }
      const matched = candidates.filter(s => {
        const l = ledgerMap.get(s._id.toString()) || null;
        return evaluateStudentCurrentFeeStatus(s, l, campusBillingMode, ist).feeStatus === cleanFeeStatus;
      });
      count = matched.length;
      pages = Math.max(1, Math.ceil(count / limitNum));
      const skip = (pageNum - 1) * limitNum;
      students = matched.slice(skip, skip + limitNum);
    } else {
      count = await Student.countDocuments(query);
      pages = Math.max(1, Math.ceil(count / limitNum));
      const skip = (pageNum - 1) * limitNum;
      students = await Student.find(query)
        .sort({ class_level: 1, roll_number: 1 })
        .skip(skip)
        .limit(limitNum)
        .lean();

      const ledgerTargetIds = students
        .filter(s => !s.is_free_tier && (!isStudent || s._id.toString() === selfIdStr))
        .map(s => s._id);

      if (ledgerTargetIds.length > 0) {
        const ledgers = await FeeLedger.find({ institution: req.institutionId, student_id: { $in: ledgerTargetIds } }).lean();
        ledgers.forEach(l => ledgerMap.set(l.student_id.toString(), l));
      }
    }

    // Attach fee status to results for tables, with role-based redactions
    const studentDataWithFees = students.map((student) => {
      const isSelf = isStudent && selfIdStr === student._id.toString();

      let ledger = null;
      let currentFeeStatus = 'Hidden';
      let arrearsBalance = 0;
      let effectiveBillingMode = null;
      let activeBillingMonth = null;

      if (isStudent && !isSelf) {
        currentFeeStatus = 'Hidden';
      } else {
        if (!student.is_free_tier) {
          ledger = ledgerMap.get(student._id.toString()) || null;
          arrearsBalance = computePendingArrears(ledger);
        }
        const evalFee = evaluateStudentCurrentFeeStatus(student, ledger, campusBillingMode, ist);
        currentFeeStatus = evalFee.feeStatus;
        effectiveBillingMode = evalFee.effectiveBillingMode;
        activeBillingMonth = evalFee.activeBillingMonth;
      }

      const studentObj = { ...student };

      if (isStudent && !isSelf) {
        // Redact classmate sensitive data (including scholarship/free-tier & billing metadata)
        studentObj.primary_contact = 'Private';
        studentObj.secondary_contact = 'Private';
        studentObj.parent_name = 'Private';
        studentObj.parent_email = 'Private';
        studentObj.monthly_fee = 0;
        studentObj.is_free_tier = false;
        studentObj.fee_billing_mode = 'inherit';
        studentObj.test_scores = [];
        studentObj.tuition_test_scores = [];
        studentObj.attendance_history = [];
        studentObj.academic_history = [];
      }

      return {
        ...studentObj,
        fee_status: currentFeeStatus,
        effective_billing_mode: effectiveBillingMode,
        active_billing_month: activeBillingMonth,
        arrears_balance: arrearsBalance,
        ledger
      };
    });

    res.json({
      success: true,
      campus_billing_mode: campusBillingMode,
      count,
      pages,
      data: studentDataWithFees
    });
  } catch (error) {
    next(error);
  }
});

// @desc    Get recent promotion batch runs for audit & rollback
// @route   GET /api/students/promote/batches
// @access  Private (SuperAdmin only)
router.get('/promote/batches', authorize('SuperAdmin'), async (req, res, next) => {
  try {
    const batches = await Student.aggregate([
      { $match: { institution: req.institutionId, 'academic_history.promotion_batch_id': { $exists: true, $ne: '' } } },
      { $unwind: '$academic_history' },
      { $match: { 'academic_history.promotion_batch_id': { $exists: true, $ne: '' } } },
      {
        $group: {
          _id: '$academic_history.promotion_batch_id',
          promoted_at: { $max: '$academic_history.promoted_at' },
          academic_year: { $first: '$academic_history.academic_year' },
          promoted_to_year: { $first: '$academic_history.promoted_to_year' },
          totalStudents: { $sum: 1 },
          promotedCount: {
            $sum: { $cond: [{ $eq: ['$academic_history.promotion_status', 'Promoted'] }, 1, 0] }
          },
          retainedCount: {
            $sum: { $cond: [{ $eq: ['$academic_history.promotion_status', 'Retained'] }, 1, 0] }
          },
          graduatedCount: {
            $sum: { $cond: [{ $eq: ['$academic_history.promotion_status', 'Graduated'] }, 1, 0] }
          },
          totalArrearsCarried: {
            $sum: { $ifNull: ['$academic_history.arrears_carried_forward', 0] }
          },
          sourceClasses: { $addToSet: '$academic_history.class_level' },
          targetClasses: { $addToSet: '$academic_history.target_class_level' }
        }
      },
      { $sort: { promoted_at: -1 } },
      { $limit: 10 }
    ]);

    res.json({
      success: true,
      data: batches.map(b => ({
        promotionBatchId: b._id,
        promotedAt: b.promoted_at,
        academicYear: b.academic_year,
        promotedToYear: b.promoted_to_year,
        totalStudents: b.totalStudents,
        promotedCount: b.promotedCount,
        retainedCount: b.retainedCount,
        graduatedCount: b.graduatedCount,
        totalArrearsCarried: b.totalArrearsCarried,
        sourceClasses: (b.sourceClasses || []).filter(Boolean).sort(),
        targetClasses: (b.targetClasses || []).filter(Boolean).sort()
      }))
    });
  } catch (error) {
    next(error);
  }
});

// @desc    Get single student details
// @route   GET /api/students/:id
// @access  Private
router.get('/:id', async (req, res, next) => {
  try {
    // If Student role, restrict to their own ID
    if (req.user.role === 'Student' && req.user.studentProfile?.toString() !== req.params.id) {
      res.status(403);
      throw new Error('Not authorized to access other student profiles');
    }

    const student = await Student.findOne({ _id: req.params.id, institution: req.institutionId });
    if (!student) {
      res.status(404);
      throw new Error('Student not found');
    }

    const [ledger, campusBillingMode] = await Promise.all([
      FeeLedger.findOne({ institution: req.institutionId, student_id: student._id }),
      getCampusBillingMode(req.institutionId)
    ]);
    const evalFee = evaluateStudentCurrentFeeStatus(student, ledger, campusBillingMode);

    res.json({
      success: true,
      data: {
        ...student.toObject(),
        fee_status: evalFee.feeStatus,
        effective_billing_mode: evalFee.effectiveBillingMode,
        active_billing_month: evalFee.activeBillingMonth,
        campus_billing_mode: campusBillingMode,
        arrears_balance: computePendingArrears(ledger),
        ledger
      }
    });
  } catch (error) {
    next(error);
  }
});

// @desc    Create a new student
// @route   POST /api/students
// @access  Private (Admin/Teacher)
router.post('/', authorize('SuperAdmin', 'Teacher'), async (req, res, next) => {
  try {
    const {
      name,
      class_level,
      parent_name,
      parent_email,
      primary_contact,
      secondary_contact,
      status,
      joining_date,
      monthly_fee,
      is_free_tier,
      fee_billing_mode
    } = req.body || {};

    if (typeof class_level !== 'string' || !class_level.trim()) {
      res.status(400);
      throw new Error('A valid class_level is required');
    }

    const cleanClassLevel = class_level.trim().toUpperCase();
    const classExists = await ClassLevel.exists({ institution: req.institutionId, name: cleanClassLevel });
    if (!classExists) {
      res.status(400);
      throw new Error(`Class level '${cleanClassLevel}' does not exist`);
    }

    const activeCount = await Student.countDocuments({ institution: req.institutionId, status: 'Active' });
    const maxStudents = req.institution?.limits?.max_students ?? 500;
    if ((status || 'Active') === 'Active' && activeCount >= maxStudents) {
      res.status(403);
      throw new Error(`Student limit reached (${maxStudents}) for ${req.institution?.name || 'this institution'}. Upgrade plan to enroll more.`);
    }

    // Generate a temporary unique roll number since it will be auto-recalculated
    const uniqueTempRoll = `NEW_${Date.now()}_${Math.floor(Math.random() * 1000)}`;

    const freeTier = Boolean(is_free_tier);
    const parsedFee = monthly_fee !== undefined ? Number(monthly_fee) : 0;
    if (!freeTier && (!Number.isFinite(parsedFee) || parsedFee < 0)) {
      res.status(400);
      throw new Error('monthly_fee must be a non-negative finite number');
    }
    const feeVal = freeTier ? 0 : parsedFee;
    let cleanBillingMode = 'inherit';
    if (fee_billing_mode !== undefined && fee_billing_mode !== null && fee_billing_mode !== '') {
      cleanBillingMode = String(fee_billing_mode).trim().toLowerCase();
      if (!VALID_STUDENT_BILLING_MODES.includes(cleanBillingMode)) {
        res.status(400);
        throw new Error('fee_billing_mode must be inherit, prepaid, or postpaid');
      }
    }

    let parsedJoiningDate = new Date();
    if (joining_date !== undefined && joining_date !== null && joining_date !== '') {
      const candidateDate = new Date(joining_date);
      if (isNaN(candidateDate.getTime())) {
        res.status(400);
        throw new Error('Invalid joining_date provided');
      }
      parsedJoiningDate = candidateDate;
    }

    const student = await Student.create({
      institution: req.institutionId,
      name,
      roll_number: uniqueTempRoll,
      class_level: cleanClassLevel,
      parent_name,
      parent_email: parent_email ? String(parent_email).trim().toLowerCase() : '',
      primary_contact,
      secondary_contact: secondary_contact || primary_contact,
      status: status || 'Active',
      joining_date: parsedJoiningDate,
      current_session_start: parsedJoiningDate,
      monthly_fee: feeVal,
      is_free_tier: freeTier,
      fee_billing_mode: cleanBillingMode
    });

    await initializeFeeLedger(student._id, req.institutionId);
    await recalculateRollNumbers(cleanClassLevel, req.institutionId);
    const updatedStudent = await Student.findOne({ _id: student._id, institution: req.institutionId });

    res.status(201).json({
      success: true,
      data: updatedStudent
    });
  } catch (error) {
    next(error);
  }
});

// @desc    Update a student (whitelisted fields only)
// @route   PUT /api/students/:id
// @access  Private (Admin/Teacher)
router.put('/:id', authorize('SuperAdmin', 'Teacher'), async (req, res, next) => {
  try {
    const student = await Student.findOne({ _id: req.params.id, institution: req.institutionId });
    if (!student) {
      res.status(404);
      throw new Error('Student not found');
    }

    const oldClassLevel = student.class_level;
    const oldStatus = student.status;
    const {
      name,
      class_level,
      parent_name,
      parent_email,
      primary_contact,
      secondary_contact,
      status,
      joining_date,
      monthly_fee,
      is_free_tier,
      fee_billing_mode
    } = req.body || {};

    const updateFields = {};
    if (typeof name === 'string' && name.trim()) {
      updateFields.name = name.trim();
    }
    if (typeof parent_name === 'string' && parent_name.trim()) {
      updateFields.parent_name = parent_name.trim();
    }
    if (parent_email !== undefined) {
      updateFields.parent_email = typeof parent_email === 'string' ? parent_email.trim().toLowerCase() : '';
    }
    if (typeof primary_contact === 'string' && primary_contact.trim()) {
      updateFields.primary_contact = primary_contact.trim();
    }
    if (typeof secondary_contact === 'string' && secondary_contact.trim()) {
      updateFields.secondary_contact = secondary_contact.trim();
    }
    if (typeof status === 'string' && ['Active', 'Inactive'].includes(status)) {
      if (oldStatus !== 'Active' && status === 'Active') {
        const activeCount = await Student.countDocuments({ institution: req.institutionId, status: 'Active' });
        const maxStudents = req.institution?.limits?.max_students ?? 500;
        if (activeCount >= maxStudents) {
          res.status(403);
          throw new Error(`Student limit reached (${maxStudents}). Upgrade institution plan to reactivate more students.`);
        }
      }
      updateFields.status = status;
    }
    if (joining_date !== undefined) {
      const parsedJoin = new Date(joining_date);
      if (!isNaN(parsedJoin.getTime())) {
        updateFields.joining_date = parsedJoin;
        const isUnpromoted = !Array.isArray(student.academic_history) || student.academic_history.length === 0;
        const prevJoinMs = student.joining_date ? new Date(student.joining_date).getTime() : null;
        const prevSessionMs = student.current_session_start ? new Date(student.current_session_start).getTime() : null;
        if (isUnpromoted || (prevJoinMs !== null && prevSessionMs === prevJoinMs)) {
          updateFields.current_session_start = parsedJoin;
        }
      }
    }

    let cleanClassLevel = null;
    if (typeof class_level === 'string' && class_level.trim()) {
      cleanClassLevel = class_level.trim().toUpperCase();
      if (cleanClassLevel !== oldClassLevel) {
        const classExists = await ClassLevel.exists({ institution: req.institutionId, name: cleanClassLevel });
        if (!classExists) {
          res.status(400);
          throw new Error(`Class level '${cleanClassLevel}' does not exist`);
        }
        updateFields.roll_number = `TEMP_${Date.now()}_${student._id}_MOVE`;
      }
      updateFields.class_level = cleanClassLevel;
    }

    if (is_free_tier !== undefined) {
      updateFields.is_free_tier = Boolean(is_free_tier);
      if (updateFields.is_free_tier) {
        updateFields.monthly_fee = 0;
      } else if (monthly_fee !== undefined) {
        const parsedFee = Number(monthly_fee);
        if (!Number.isFinite(parsedFee) || parsedFee < 0) {
          res.status(400);
          throw new Error('monthly_fee must be a non-negative number');
        }
        updateFields.monthly_fee = parsedFee;
      }
    } else if (monthly_fee !== undefined) {
      const parsedFee = Number(monthly_fee);
      if (!Number.isFinite(parsedFee) || parsedFee < 0) {
        res.status(400);
        throw new Error('monthly_fee must be a non-negative number');
      }
      updateFields.monthly_fee = student.is_free_tier ? 0 : parsedFee;
    }
    if (fee_billing_mode !== undefined && fee_billing_mode !== null && fee_billing_mode !== '') {
      const normalizedBillingMode = String(fee_billing_mode).trim().toLowerCase();
      if (!VALID_STUDENT_BILLING_MODES.includes(normalizedBillingMode)) {
        res.status(400);
        throw new Error('fee_billing_mode must be inherit, prepaid, or postpaid');
      }
      updateFields.fee_billing_mode = normalizedBillingMode;
    }

    const updatedStudent = await Student.findOneAndUpdate(
      { _id: req.params.id, institution: req.institutionId },
      { $set: updateFields },
      { new: true, runValidators: true }
    );

    const classesToRecalc = new Set([oldClassLevel]);
    if (cleanClassLevel && cleanClassLevel !== oldClassLevel) {
      classesToRecalc.add(cleanClassLevel);
    }
    if (updateFields.status && updateFields.status !== oldStatus && updatedStudent?.class_level) {
      classesToRecalc.add(updatedStudent.class_level);
    }
    for (const cls of classesToRecalc) {
      await recalculateRollNumbers(cls, req.institutionId);
    }

    if (
      (cleanClassLevel && cleanClassLevel !== oldClassLevel) ||
      (updateFields.status && updateFields.status !== oldStatus && updateFields.status !== 'Active')
    ) {
      const linkedUsers = await User.find({ institution: req.institutionId, studentProfile: student._id }).select('_id').lean();
      for (const u of linkedUsers) {
        disconnectUserSockets(u._id);
      }
    }

    const finalStudent = await Student.findOne({ _id: req.params.id, institution: req.institutionId });

    res.json({
      success: true,
      data: finalStudent
    });
  } catch (error) {
    next(error);
  }
});

// @desc    Delete a student (and clean up all references)
// @route   DELETE /api/students/:id
// @access  Private (Admin/Teacher)
router.delete('/:id', authorize('SuperAdmin', 'Teacher'), async (req, res, next) => {
  try {
    const student = await Student.findOne({ _id: req.params.id, institution: req.institutionId });
    if (!student) {
      res.status(404);
      throw new Error('Student not found');
    }

    const classLevel = student.class_level;
    const studentObjectId = student._id;

    await Student.findOneAndDelete({ _id: req.params.id, institution: req.institutionId });
    await Promise.all([
      FeeLedger.deleteOne({ institution: req.institutionId, student_id: studentObjectId }),
      enqueueHardwareDeletesForStudent(studentObjectId, student.name, req.institutionId),
      SpecialBatch.updateMany(
        { institution: req.institutionId },
        {
          $pull: {
            students: studentObjectId,
            'attendance_records.$[].records': { student: studentObjectId },
            'test_scores.$[].scores': { student: studentObjectId }
          }
        }
      ),
      Attendance.updateMany(
        { institution: req.institutionId, 'records.student': studentObjectId },
        { $pull: { records: { student: studentObjectId } } }
      ),
      GateEntryLog.deleteMany({ institution: req.institutionId, student: studentObjectId })
    ]);

    const associatedUsers = await User.find({ institution: req.institutionId, studentProfile: studentObjectId });
    for (const user of associatedUsers) {
      disconnectUserSockets(user._id);
      if (user.profile_pic) {
        await deleteFromCloud(user.profile_pic);
      }
    }
    await User.deleteMany({ institution: req.institutionId, studentProfile: studentObjectId });

    await recalculateRollNumbers(classLevel, req.institutionId);

    res.json({
      success: true,
      message: 'Student and associated data removed successfully'
    });
  } catch (error) {
    next(error);
  }
});

// @desc    Get bulk attendance for a class on a specific date and session, integrated with schedule
// @route   GET /api/students/attendance/bulk
// @access  Private (Admin/Teacher)
router.get('/attendance/bulk', authorize('SuperAdmin', 'Teacher'), async (req, res, next) => {
  try {
    const { class_level, date, session_name } = req.query;
    if (typeof class_level !== 'string' || !class_level.trim() || typeof date !== 'string' || !date.trim()) {
      res.status(400);
      throw new Error('Please provide valid class_level and date');
    }

    const parsedDate = parseValidDateString(date);
    if (!parsedDate) {
      res.status(400);
      throw new Error('Invalid date format. Expected YYYY-MM-DD');
    }

    const cleanClassLevel = class_level.trim().toUpperCase();
    const { normalizedDate } = parsedDate;
    const dayOfWeekName = DAYS_OF_WEEK_NAMES[normalizedDate.getUTCDay()];

    // Fetch timetable schedule to discover scheduled periods for this class & day
    let scheduledSessions = [];
    try {
      const timetableDoc = await Timetable.findOne({ institution: req.institutionId });
      if (timetableDoc && Array.isArray(timetableDoc.data)) {
        const dayData = timetableDoc.data.find(d => d.day.toLowerCase() === dayOfWeekName.toLowerCase());
        if (dayData && Array.isArray(dayData.slots)) {
          const classSlots = dayData.slots.filter(s => s && s.grade?.trim().toUpperCase() === cleanClassLevel);
          scheduledSessions = classSlots.map(slot => ({
            session_name: `${slot.time} - ${slot.subject}`,
            time: slot.time,
            subject: slot.subject,
            teacher: slot.teacher
          }));
        }
      }
    } catch (e) {
      syncLog.error('Timetable schedule fetch error', { err: e });
    }

    // Find all attendance sheets logged for this class and date
    const allSheets = await Attendance.find({
      institution: req.institutionId,
      class_level: cleanClassLevel,
      date: normalizedDate
    }).sort({ createdAt: 1 });

    const loggedMap = {};
    allSheets.forEach(s => {
      loggedMap[(s.session_name || 'Session 1').toLowerCase()] = s;
    });

    const sessionsList = [];
    const addedSet = new Set();

    // 1. Add scheduled sessions
    scheduledSessions.forEach(sch => {
      const lower = sch.session_name.toLowerCase();
      addedSet.add(lower);
      sessionsList.push({
        session_name: sch.session_name,
        subject: sch.subject,
        time: sch.time,
        teacher: sch.teacher,
        is_scheduled: true,
        is_logged: !!loggedMap[lower]
      });
    });

    // 2. Add any additional logged sessions (or fallback default)
    allSheets.forEach(s => {
      const sName = s.session_name || 'Session 1';
      const lower = sName.toLowerCase();
      if (!addedSet.has(lower)) {
        addedSet.add(lower);
        sessionsList.push({
          session_name: sName,
          is_scheduled: false,
          is_logged: true
        });
      }
    });

    if (sessionsList.length === 0) {
      sessionsList.push({
        session_name: 'Session 1',
        is_scheduled: false,
        is_logged: false
      });
    }

    const targetSession = (typeof session_name === 'string' && session_name.trim())
      ? session_name.trim()
      : sessionsList[0].session_name;
    const attendanceSheet = allSheets.find(s => (s.session_name || 'Session 1').toLowerCase() === targetSession.toLowerCase());

    if (!attendanceSheet) {
      return res.json({
        success: true,
        exists: false,
        session_name: targetSession,
        available_sessions: sessionsList,
        records: []
      });
    }

    const records = attendanceSheet.records.map(r => ({
      student_id: r.student,
      status: r.status,
      remarks: r.remarks || '',
      attended: r.status === 'Present' || r.status === 'Late'
    }));

    res.json({
      success: true,
      exists: true,
      session_name: attendanceSheet.session_name || targetSession,
      available_sessions: sessionsList,
      records
    });
  } catch (error) {
    next(error);
  }
});

// @desc    Bulk log daily attendance for a class & session
// @route   POST /api/students/attendance/bulk
// @access  Private (Admin/Teacher)
router.post('/attendance/bulk', authorize('SuperAdmin', 'Teacher'), async (req, res, next) => {
  try {
    const { class_level, date, session_name, attendance_list } = req.body || {};
    if (typeof class_level !== 'string' || !class_level.trim() || !Array.isArray(attendance_list) || typeof date !== 'string' || !date.trim()) {
      res.status(400);
      throw new Error('Invalid attendance data or date missing');
    }

    const parsedDate = parseValidDateString(date);
    if (!parsedDate) {
      res.status(400);
      throw new Error('Invalid date format. Expected YYYY-MM-DD');
    }

    const cleanClassLevel = class_level.trim().toUpperCase();
    const { cleanDateStr, normalizedDate } = parsedDate;
    const trackingMonth = cleanDateStr.substring(0, 7); // format: YYYY-MM
    const cleanSession = (typeof session_name === 'string' && session_name.trim()) ? session_name.trim() : 'Session 1';

    // Serialize manual attendance save with concurrent biometric gate scans on the same sheet
    const lockKey = makeSheetLockKey(cleanClassLevel, cleanDateStr, cleanSession, req.institutionId);
    const partialMerge = req.body?.partial_merge === true;
    await withSheetLock(lockKey, async () => {
      const escapedSession = cleanSession.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const existingSheet = await Attendance.findOne({
        institution: req.institutionId,
        class_level: cleanClassLevel,
        date: normalizedDate,
        session_name: { $regex: new RegExp(`^${escapedSession}$`, 'i') }
      }).lean();
      const canonicalSession = existingSheet?.session_name || cleanSession;
      const existingRemarksByStudent = new Map();
      const dedupedRecords = new Map();
      if (existingSheet && Array.isArray(existingSheet.records)) {
        existingSheet.records.forEach(r => {
          if (!r.student) return;
          const sid = r.student.toString();
          if (r.remarks) {
            existingRemarksByStudent.set(sid, r.remarks);
          }
          if (partialMerge) {
            dedupedRecords.set(sid, {
              student: sid,
              status: r.status || 'Absent',
              remarks: r.remarks || ''
            });
          }
        });
      }

      // Deduplicate by student_id & guard against null entries (last-write-wins prevents >100% monthly tally)
      for (const record of attendance_list) {
        if (!record || !record.student_id) continue;
        const sid = String(record.student_id).trim();
        if (!sid) continue;
        const explicitStatus = typeof record.status === 'string' && ALLOWED_ATTENDANCE_STATUSES.includes(record.status)
          ? record.status
          : null;
        dedupedRecords.set(sid, {
          student: sid,
          status: explicitStatus || (record.attended ? 'Present' : 'Absent'),
          remarks: record.remarks !== undefined
            ? String(record.remarks)
            : (existingRemarksByStudent.get(sid) || '')
        });
      }
      const records = Array.from(dedupedRecords.values());

      await Attendance.findOneAndUpdate(
        { institution: req.institutionId, class_level: cleanClassLevel, date: normalizedDate, session_name: canonicalSession },
        { $set: { institution: req.institutionId, class_level: cleanClassLevel, date: normalizedDate, session_name: canonicalSession, records } },
        { upsert: true, new: true }
      );
    });

    await recalculateMonthlyAttendance(cleanClassLevel, trackingMonth, req.institutionId);

    emitAttendanceUpdated({
      institutionId: req.institutionId,
      class_level: cleanClassLevel,
      date: cleanDateStr,
      session_name: cleanSession,
      source: 'manual'
    });

    res.json({
      success: true,
      message: `Attendance logged for ${cleanSession} (${cleanClassLevel})`
    });
  } catch (error) {
    next(error);
  }
});

// @desc    Merge single-student attendance update (e.g. Android quick swipe) without overwriting classmates
// @route   PATCH /api/students/:id/attendance
// @access  Private (Admin/Teacher)
router.patch('/:id/attendance', authorize('SuperAdmin', 'Teacher'), async (req, res, next) => {
  try {
    const student = await Student.findOne({ _id: req.params.id, institution: req.institutionId }).select('_id name class_level status').lean();
    if (!student) {
      res.status(404);
      throw new Error('Student not found');
    }

    const { date, status = 'Present', session_name, remarks } = req.body || {};
    if (typeof status !== 'string' || !ALLOWED_ATTENDANCE_STATUSES.includes(status)) {
      res.status(400);
      throw new Error(`Invalid attendance status. Must be one of: ${ALLOWED_ATTENDANCE_STATUSES.join(', ')}`);
    }

    const istNow = getISTParts();
    const rawDate = (typeof date === 'string' && date.trim()) ? date.trim() : istNow.dateStr;
    const parsedDate = parseValidDateString(rawDate);
    if (!parsedDate) {
      res.status(400);
      throw new Error('Invalid date format. Expected YYYY-MM-DD');
    }

    const { cleanDateStr, normalizedDate } = parsedDate;
    const trackingMonth = cleanDateStr.substring(0, 7);
    const cleanClassLevel = String(student.class_level || '').trim().toUpperCase();
    const cleanSession = (typeof session_name === 'string' && session_name.trim() && session_name.trim() !== 'General Session')
      ? session_name.trim()
      : await resolveActiveSessionForClass(cleanClassLevel, cleanDateStr, istNow.totalMinutes, '', req.institutionId);

    const lockKey = makeSheetLockKey(cleanClassLevel, cleanDateStr, cleanSession, req.institutionId);
    await withSheetLock(lockKey, async () => {
      const applyUpdate = async () => {
        for (let attempt = 0; attempt < 3; attempt++) {
          const sheet = await Attendance.findOne({
            institution: req.institutionId,
            class_level: cleanClassLevel,
            date: normalizedDate,
            session_name: cleanSession
          });
          if (!sheet) return false;

          const rec = sheet.records.find(r => r.student && r.student.toString() === String(student._id));
          if (rec) {
            rec.status = status;
            if (remarks !== undefined) rec.remarks = String(remarks);
          } else {
            sheet.records.push({
              student: student._id,
              status,
              remarks: remarks !== undefined ? String(remarks) : ''
            });
          }

          try {
            await sheet.save();
            return true;
          } catch (saveErr) {
            if (saveErr?.name === 'VersionError' && attempt < 2) continue;
            throw saveErr;
          }
        }
        return false;
      };

      const updated = await applyUpdate();
      if (!updated) {
        try {
          await Attendance.create({
            institution: req.institutionId,
            class_level: cleanClassLevel,
            date: normalizedDate,
            session_name: cleanSession,
            records: [{
              student: student._id,
              status,
              remarks: remarks !== undefined ? String(remarks) : ''
            }]
          });
        } catch (createErr) {
          if (createErr?.code === 11000) {
            await applyUpdate();
          } else {
            throw createErr;
          }
        }
      }
    });

    await recalculateMonthlyAttendance(cleanClassLevel, trackingMonth, req.institutionId);
    emitAttendanceUpdated({
      institutionId: req.institutionId,
      class_level: cleanClassLevel,
      date: cleanDateStr,
      session_name: cleanSession,
      student_id: student._id,
      student_name: student.name,
      source: 'quick_swipe'
    });

    res.json({
      success: true,
      session_name: cleanSession,
      status,
      message: `Marked ${student.name} ${status} (${cleanSession})`
    });
  } catch (error) {
    next(error);
  }
});

// @desc    Get detailed daily attendance history for a student
// @route   GET /api/students/:id/attendance
// @access  Private
router.get('/:id/attendance', async (req, res, next) => {
  try {
    const studentId = req.params.id;

    if (req.user.role === 'Student' && req.user.studentProfile?.toString() !== studentId) {
      res.status(403);
      throw new Error('Not authorized to access other student attendance records');
    }

    const student = await Student.findOne({ _id: studentId, institution: req.institutionId }).select('class_level current_session_start').lean();
    if (!student) {
      res.status(404);
      throw new Error('Student not found');
    }

    const scope = String(req.query.scope || 'current').trim().toLowerCase();
    const filter = { institution: req.institutionId, 'records.student': studentId };
    if (scope !== 'all') {
      filter.class_level = student.class_level;
      if (student.current_session_start) {
        const sessionStart = startOfDayUTC(student.current_session_start);
        if (sessionStart) {
          filter.date = { $gte: sessionStart };
        }
      }
    }

    const attendanceSheets = await Attendance.find(
      filter,
      { class_level: 1, date: 1, session_name: 1, createdAt: 1, records: { $elemMatch: { student: studentId } } }
    )
      .sort({ date: -1, createdAt: -1 })
      .lean();

    const history = attendanceSheets.map(sheet => {
      const record = Array.isArray(sheet.records) ? sheet.records[0] : null;
      return {
        class_level: sheet.class_level,
        date: sheet.date,
        session_name: sheet.session_name || 'Session 1',
        status: record ? record.status : 'Absent',
        remarks: record ? (record.remarks || '') : ''
      };
    });

    res.json({
      success: true,
      data: history
    });
  } catch (error) {
    next(error);
  }
});

// @desc    Add a test score for a student
// @route   POST /api/students/:id/test-scores
// @access  Private (Admin/Teacher)
router.post('/:id/test-scores', authorize('SuperAdmin', 'Teacher'), async (req, res, next) => {
  try {
    const { subject, test_name, marks_obtained, total_marks, date } = req.body || {};

    if (!subject || !test_name || marks_obtained === undefined || total_marks === undefined) {
      res.status(400);
      throw new Error('Please fill in all test score fields');
    }

    const marksNum = Number(marks_obtained);
    const totalNum = Number(total_marks);

    if (!Number.isFinite(marksNum) || !Number.isFinite(totalNum)) {
      res.status(400);
      throw new Error('Marks obtained and total marks must be valid numbers');
    }

    if (marksNum < 0) {
      res.status(400);
      throw new Error('Marks obtained cannot be negative');
    }

    if (totalNum <= 0) {
      res.status(400);
      throw new Error('Total marks must be greater than zero');
    }

    if (marksNum > totalNum) {
      res.status(400);
      throw new Error('Marks obtained cannot be greater than total marks');
    }

    const student = await Student.findOne({ _id: req.params.id, institution: req.institutionId });
    if (!student) {
      res.status(404);
      throw new Error('Student not found');
    }

    let parsedScoreDate = new Date();
    if (date !== undefined && date !== null && date !== '') {
      const candidate = new Date(date);
      if (isNaN(candidate.getTime())) {
        res.status(400);
        throw new Error('Invalid test date provided');
      }
      parsedScoreDate = candidate;
    }

    student.test_scores.push({
      subject,
      test_name,
      marks_obtained: marksNum,
      total_marks: totalNum,
      date: parsedScoreDate
    });

    await student.save();

    // Recalculate roll numbers for this class since school test scores changed
    await recalculateRollNumbers(student.class_level, req.institutionId);

    const finalStudent = await Student.findOne({ _id: req.params.id, institution: req.institutionId });

    res.status(201).json({
      success: true,
      data: finalStudent
    });
  } catch (error) {
    next(error);
  }
});

// @desc    Add a tuition test score for a student
// @route   POST /api/students/:id/tuition-test-scores
// @access  Private (Admin/Teacher)
router.post('/:id/tuition-test-scores', authorize('SuperAdmin', 'Teacher'), async (req, res, next) => {
  try {
    const { subject, test_name, marks_obtained, total_marks, date } = req.body || {};

    if (!subject || !test_name || marks_obtained === undefined || total_marks === undefined) {
      res.status(400);
      throw new Error('Please fill in all test score fields');
    }

    const marksNum = Number(marks_obtained);
    const totalNum = Number(total_marks);

    if (!Number.isFinite(marksNum) || !Number.isFinite(totalNum)) {
      res.status(400);
      throw new Error('Marks obtained and total marks must be valid numbers');
    }

    if (marksNum < 0) {
      res.status(400);
      throw new Error('Marks obtained cannot be negative');
    }

    if (totalNum <= 0) {
      res.status(400);
      throw new Error('Total marks must be greater than zero');
    }

    if (marksNum > totalNum) {
      res.status(400);
      throw new Error('Marks obtained cannot be greater than total marks');
    }

    const student = await Student.findOne({ _id: req.params.id, institution: req.institutionId });
    if (!student) {
      res.status(404);
      throw new Error('Student not found');
    }

    let parsedTuitionDate = new Date();
    if (date !== undefined && date !== null && date !== '') {
      const candidate = new Date(date);
      if (isNaN(candidate.getTime())) {
        res.status(400);
        throw new Error('Invalid test date provided');
      }
      parsedTuitionDate = candidate;
    }

    student.tuition_test_scores.push({
      subject,
      test_name,
      marks_obtained: marksNum,
      total_marks: totalNum,
      date: parsedTuitionDate
    });

    await student.save();

    res.status(201).json({
      success: true,
      data: student
    });
  } catch (error) {
    next(error);
  }
});

// Shared validator & updater for school / tuition exam score edits and deletions
const handleScoreUpdate = (scoreArrayField, recalcRolls) => async (req, res, next) => {
  try {
    const { subject, test_name, marks_obtained, total_marks, date } = req.body || {};
    const student = await Student.findOne({ _id: req.params.id, institution: req.institutionId });
    if (!student) {
      res.status(404);
      throw new Error('Student not found');
    }

    const scoreDoc = student[scoreArrayField]?.id(req.params.scoreId);
    if (!scoreDoc) {
      res.status(404);
      throw new Error('Test score record not found');
    }

    const nextMarks = marks_obtained !== undefined ? Number(marks_obtained) : Number(scoreDoc.marks_obtained);
    const nextTotal = total_marks !== undefined ? Number(total_marks) : Number(scoreDoc.total_marks);
    if (!Number.isFinite(nextMarks) || !Number.isFinite(nextTotal)) {
      res.status(400);
      throw new Error('Marks obtained and total marks must be valid numbers');
    }
    if (nextMarks < 0 || nextTotal <= 0 || nextMarks > nextTotal) {
      res.status(400);
      throw new Error(`Marks obtained must be between 0 and ${nextTotal} (with total marks > 0)`);
    }

    if (typeof subject === 'string' && subject.trim()) scoreDoc.subject = subject.trim();
    if (typeof test_name === 'string' && test_name.trim()) scoreDoc.test_name = test_name.trim();
    scoreDoc.marks_obtained = nextMarks;
    scoreDoc.total_marks = nextTotal;

    if (date !== undefined && date !== null && date !== '') {
      const candidate = new Date(date);
      if (isNaN(candidate.getTime())) {
        res.status(400);
        throw new Error('Invalid test date provided');
      }
      scoreDoc.date = candidate;
    }

    await student.save();
    if (recalcRolls) {
      await recalculateRollNumbers(student.class_level, req.institutionId);
    }

    const finalStudent = await Student.findOne({ _id: req.params.id, institution: req.institutionId });
    res.json({ success: true, data: finalStudent });
  } catch (error) {
    next(error);
  }
};

const handleScoreDelete = (scoreArrayField, recalcRolls) => async (req, res, next) => {
  try {
    const student = await Student.findOne({ _id: req.params.id, institution: req.institutionId });
    if (!student) {
      res.status(404);
      throw new Error('Student not found');
    }

    const scoreDoc = student[scoreArrayField]?.id(req.params.scoreId);
    if (!scoreDoc) {
      res.status(404);
      throw new Error('Test score record not found');
    }

    scoreDoc.deleteOne();
    await student.save();
    if (recalcRolls) {
      await recalculateRollNumbers(student.class_level, req.institutionId);
    }

    const finalStudent = await Student.findOne({ _id: req.params.id, institution: req.institutionId });
    res.json({ success: true, data: finalStudent });
  } catch (error) {
    next(error);
  }
};

router.put('/:id/test-scores/:scoreId', authorize('SuperAdmin', 'Teacher'), handleScoreUpdate('test_scores', true));
router.delete('/:id/test-scores/:scoreId', authorize('SuperAdmin', 'Teacher'), handleScoreDelete('test_scores', true));
router.put('/:id/tuition-test-scores/:scoreId', authorize('SuperAdmin', 'Teacher'), handleScoreUpdate('tuition_test_scores', false));
router.delete('/:id/tuition-test-scores/:scoreId', authorize('SuperAdmin', 'Teacher'), handleScoreDelete('tuition_test_scores', false));

// Shared planner for promotion preview & execution (supports single-class, studentIds, and multi-class top-down runs)
const buildPromotionPlan = async (body = {}, institutionId) => {
  const {
    studentIds,
    sourceClass,
    targetClass,
    promotionStatus = 'Promoted',
    classMappings,
    perStudentDecisions,
    newAcademicYear,
    newMonthlyFee,
    carryForwardArrears = true
  } = body;

  const parsedYear = Number(newAcademicYear);
  if (!newAcademicYear || !Number.isInteger(parsedYear) || parsedYear < 2000 || parsedYear > 2100) {
    const err = new Error('Please specify a valid new academic year');
    err.statusCode = 400;
    throw err;
  }

  const allClasses = await ClassLevel.find({ institution: institutionId }).lean();
  const classOrderMap = new Map();
  const validClassNames = new Set();
  for (const cls of allClasses) {
    const clean = String(cls.name || '').trim().toUpperCase();
    if (!clean) continue;
    validClassNames.add(clean);
    classOrderMap.set(clean, cls.order ?? 0);
  }

  let orderedMappings = [];
  let explicitStudentIds = null;

  if (Array.isArray(classMappings) && classMappings.length > 0) {
    orderedMappings = sortPromotionMappingsTopDown(classMappings, classOrderMap);
    for (const m of orderedMappings) {
      if (!validClassNames.has(m.sourceClass)) {
        const err = new Error(`Source class level '${m.sourceClass}' does not exist`);
        err.statusCode = 400;
        throw err;
      }
      if (m.targetClass !== 'GRADUATED' && !validClassNames.has(m.targetClass)) {
        const err = new Error(`Target class level '${m.targetClass}' does not exist`);
        err.statusCode = 400;
        throw err;
      }
    }
  } else {
    if (typeof targetClass !== 'string' || !targetClass.trim()) {
      const err = new Error('Please specify target class level');
      err.statusCode = 400;
      throw err;
    }
    if (typeof promotionStatus !== 'string' || !ALLOWED_PROMOTION_STATUSES.includes(promotionStatus)) {
      const err = new Error(`Invalid promotionStatus. Must be one of: ${ALLOWED_PROMOTION_STATUSES.join(', ')}`);
      err.statusCode = 400;
      throw err;
    }

    const cleanTargetClass = targetClass.toUpperCase().trim();
    if (cleanTargetClass !== 'GRADUATED' && !validClassNames.has(cleanTargetClass)) {
      const err = new Error(`Target class level '${cleanTargetClass}' does not exist`);
      err.statusCode = 400;
      throw err;
    }

    let parsedNewFee = null;
    if (newMonthlyFee !== undefined && newMonthlyFee !== null && newMonthlyFee !== '') {
      const f = Number(newMonthlyFee);
      if (!Number.isFinite(f) || f < 0) {
        const err = new Error('newMonthlyFee must be a non-negative finite number');
        err.statusCode = 400;
        throw err;
      }
      parsedNewFee = f;
    }

    if (Array.isArray(studentIds) && studentIds.length > 0) {
      if (!studentIds.every(id => typeof id === 'string' && id.trim())) {
        const err = new Error('studentIds must be an array of valid student IDs');
        err.statusCode = 400;
        throw err;
      }
      explicitStudentIds = studentIds.map(id => id.trim());
      orderedMappings = [{
        sourceClass: '*',
        targetClass: cleanTargetClass,
        promotionStatus,
        newMonthlyFee: parsedNewFee
      }];
    } else if (typeof sourceClass === 'string' && sourceClass.trim()) {
      const cleanSourceClass = sourceClass.toUpperCase().trim();
      orderedMappings = [{
        sourceClass: cleanSourceClass,
        targetClass: cleanTargetClass,
        promotionStatus,
        newMonthlyFee: parsedNewFee
      }];
    } else {
      const err = new Error('Please specify studentIds, sourceClass, or classMappings for promotion');
      err.statusCode = 400;
      throw err;
    }
  }

  // Fetch matching students across all mappings in one query
  let studentQuery;
  if (explicitStudentIds) {
    studentQuery = {
      institution: institutionId,
      _id: { $in: explicitStudentIds },
      status: 'Active',
      class_level: { $ne: 'GRADUATED' }
    };
  } else {
    studentQuery = {
      institution: institutionId,
      class_level: { $in: orderedMappings.map(m => m.sourceClass) },
      status: 'Active'
    };
  }

  const fetchedStudents = await Student.find(studentQuery).lean();
  if (fetchedStudents.length === 0) {
    const err = new Error('No students found for promotion matching the criteria');
    err.statusCode = 404;
    throw err;
  }

  const studentIdsList = fetchedStudents.map(s => s._id);
  const [campusBillingMode, existingLedgers, fpCountsAgg, activeBatches] = await Promise.all([
    getCampusBillingMode(institutionId),
    FeeLedger.find({ institution: institutionId, student_id: { $in: studentIdsList } }).lean(),
    FingerprintTemplate.aggregate([
      { $match: { institution: institutionId, student: { $in: studentIdsList } } },
      { $group: { _id: '$student', count: { $sum: 1 } } }
    ]),
    SpecialBatch.find({ institution: institutionId, status: 'Active', students: { $in: studentIdsList } })
      .select('_id students')
      .lean()
  ]);

  const ledgerByStudentId = new Map(existingLedgers.map(l => [String(l.student_id), l]));
  const fpCountByStudentId = new Map(fpCountsAgg.map(x => [String(x._id), x.count]));
  const batchIdsByStudentId = new Map();
  for (const batch of activeBatches) {
    for (const sid of (batch.students || [])) {
      const key = String(sid);
      if (!batchIdsByStudentId.has(key)) batchIdsByStudentId.set(key, []);
      batchIdsByStudentId.get(key).push(batch._id);
    }
  }

  // Group fetched students in strict top-down mapping order
  const studentsBySource = new Map();
  for (const s of fetchedStudents) {
    const key = explicitStudentIds ? '*' : String(s.class_level || '').trim().toUpperCase();
    if (!studentsBySource.has(key)) studentsBySource.set(key, []);
    studentsBySource.get(key).push(s);
  }

  const plannedActions = [];
  const skippedStudents = [];
  const affectedClasses = new Set();
  const seenStudentIds = new Set();

  for (const mapping of orderedMappings) {
    const bucket = studentsBySource.get(mapping.sourceClass) || [];
    for (const student of bucket) {
      const sid = String(student._id);
      if (seenStudentIds.has(sid)) continue;
      seenStudentIds.add(sid);

      const currentLedger = ledgerByStudentId.get(sid) || null;
      if (isAlreadyPromotedForYear(student, currentLedger, parsedYear)) {
        skippedStudents.push({
          _id: student._id,
          name: student.name,
          class_level: student.class_level,
          roll_number: student.roll_number,
          reason: `Already promoted for academic year ${parsedYear}`
        });
        continue;
      }

      const { effectiveStatus, effectiveTargetClass } = resolveStudentPromotionAction({
        student,
        defaultTargetClass: mapping.targetClass,
        defaultStatus: mapping.promotionStatus,
        perStudentDecisions
      });

      const outgoingArrears = computeOutgoingFeeArrears(student, currentLedger, getISTParts(), campusBillingMode);
      const carriedArrears = carryForwardArrears !== false ? outgoingArrears : 0;
      const oldClass = String(student.class_level || '').trim().toUpperCase();
      affectedClasses.add(oldClass);
      if (effectiveTargetClass !== 'GRADUATED') {
        affectedClasses.add(effectiveTargetClass);
      }

      const testScores = Array.isArray(student.test_scores) ? student.test_scores : [];
      const validTests = testScores.filter(t => Number(t.total_marks) > 0);
      const examAvgPct = validTests.length > 0
        ? Math.round(validTests.reduce((sum, t) => sum + ((t.marks_obtained / t.total_marks) * 100), 0) / validTests.length)
        : null;

      let totalAttClasses = 0;
      let totalAttended = 0;
      for (const h of (student.attendance_history || [])) {
        totalAttClasses += Number(h.total_classes) || 0;
        totalAttended += Number(h.attended) || 0;
      }
      const attendancePct = totalAttClasses > 0 ? Math.round((totalAttended / totalAttClasses) * 100) : null;

      const updatedMonthlyFee = (!student.is_free_tier && mapping.newMonthlyFee !== null && effectiveStatus !== 'Graduated')
        ? mapping.newMonthlyFee
        : student.monthly_fee;

      plannedActions.push({
        student,
        currentLedger,
        oldClass,
        effectiveStatus,
        effectiveTargetClass,
        outgoingArrears,
        carriedArrears,
        updatedMonthlyFee,
        examAvgPct,
        attendancePct,
        biometricSlotsCount: effectiveStatus === 'Graduated' ? (fpCountByStudentId.get(sid) || 0) : 0,
        removedBatchIds: effectiveStatus === 'Graduated' ? (batchIdsByStudentId.get(sid) || []) : []
      });
    }
  }

  const summary = {
    newAcademicYear: parsedYear,
    eligibleCount: plannedActions.length,
    skippedCount: skippedStudents.length,
    promotedCount: plannedActions.filter(a => a.effectiveStatus === 'Promoted').length,
    retainedCount: plannedActions.filter(a => a.effectiveStatus === 'Retained').length,
    graduatedCount: plannedActions.filter(a => a.effectiveStatus === 'Graduated').length,
    defaultersCount: plannedActions.filter(a => a.outgoingArrears > 0).length,
    totalOutgoingDues: Math.round(plannedActions.reduce((s, a) => s + a.outgoingArrears, 0) * 100) / 100,
    totalArrearsToCarry: Math.round(plannedActions.reduce((s, a) => s + a.carriedArrears, 0) * 100) / 100,
    biometricSlotsToFree: plannedActions.reduce((s, a) => s + a.biometricSlotsCount, 0),
    specialBatchRemovals: plannedActions.reduce((s, a) => s + a.removedBatchIds.length, 0)
  };

  return {
    parsedYear,
    carryForwardArrears: carryForwardArrears !== false,
    plannedActions,
    skippedStudents,
    affectedClasses,
    summary
  };
};

// @desc    Dry-run preview of Student Session Promotion impact
// @route   POST /api/students/promote/preview
// @access  Private (SuperAdmin only)
router.post('/promote/preview', authorize('SuperAdmin'), async (req, res, next) => {
  try {
    const plan = await buildPromotionPlan(req.body || {}, req.institutionId);
    res.json({
      success: true,
      data: {
        summary: plan.summary,
        skippedStudents: plan.skippedStudents,
        students: plan.plannedActions.map(a => ({
          _id: a.student._id,
          name: a.student.name,
          roll_number: a.student.roll_number,
          oldClass: a.oldClass,
          newClass: a.effectiveTargetClass,
          promotionStatus: a.effectiveStatus,
          examAvgPct: a.examAvgPct,
          attendancePct: a.attendancePct,
          outgoingArrears: a.outgoingArrears,
          carriedArrears: a.carriedArrears,
          currentMonthlyFee: a.student.monthly_fee,
          newMonthlyFee: a.updatedMonthlyFee,
          isFreeTier: Boolean(a.student.is_free_tier),
          biometricSlotsCount: a.biometricSlotsCount,
          specialBatchCount: a.removedBatchIds.length
        }))
      }
    });
  } catch (error) {
    next(error);
  }
});

// Per-institution lock preventing concurrent promotion / rollback double-execution
const activePromotionLocks = new Set();

// @desc    Promote students to next class level (transactional top-down batch, checklist, or single)
// @route   POST /api/students/promote
// @access  Private (SuperAdmin only)
router.post('/promote', authorize('SuperAdmin'), async (req, res, next) => {
  const lockKey = String(req.institutionId);
  if (activePromotionLocks.has(lockKey)) {
    return res.status(409).json({ success: false, message: 'Another promotion or rollback is currently in progress. Please wait.' });
  }
  activePromotionLocks.add(lockKey);
  try {
    const body = req.body || {};
    const clearGraduatedBiometrics = body.clearGraduatedBiometrics !== false;
    const removeGraduatedFromBatches = body.removeGraduatedFromBatches !== false;

    const plan = await buildPromotionPlan(body, req.institutionId);
    const { parsedYear, carryForwardArrears, plannedActions, skippedStudents, affectedClasses, summary } = plan;

    if (plannedActions.length === 0) {
      return res.json({
        success: true,
        promotionBatchId: null,
        message: `All ${skippedStudents.length} matching student(s) were already promoted for academic year ${parsedYear}.`,
        skippedCount: skippedStudents.length,
        summary,
        data: []
      });
    }

    const promotionBatchId = crypto.randomUUID();
    const now = new Date();
    const timestampNonce = Date.now();
    const emptyMonths = buildEmptyMonths();

    const studentBulkOps = [];
    const ledgerBulkOps = [];
    const gradStudentsForBiometrics = [];
    const gradStudentIdsForBatches = [];
    const movedActiveStudentIds = [];
    const graduatedStudentIds = [];
    const processedStudents = [];

    for (const action of plannedActions) {
      const {
        student,
        currentLedger,
        oldClass,
        effectiveStatus,
        effectiveTargetClass,
        outgoingArrears,
        carriedArrears,
        updatedMonthlyFee,
        removedBatchIds
      } = action;

      const ledgerMonths = currentLedger ? currentLedger.months : [];
      const archivedYear = currentLedger?.year ?? (parsedYear - 1);
      const isGraduated = effectiveStatus === 'Graduated' || effectiveTargetClass === 'GRADUATED';

      const archiveRecord = {
        class_level: student.class_level,
        academic_year: archivedYear,
        roll_number: student.roll_number,
        attendance_history: student.attendance_history || [],
        test_scores: student.test_scores || [],
        tuition_test_scores: student.tuition_test_scores || [],
        fee_ledger: ledgerMonths,
        promotion_status: effectiveStatus,
        promoted_at: now,
        promotion_batch_id: promotionBatchId,
        target_class_level: effectiveTargetClass,
        promoted_to_year: parsedYear,
        monthly_fee_snapshot: Number(student.monthly_fee) || 0,
        is_free_tier_snapshot: Boolean(student.is_free_tier),
        previous_session_start: student.current_session_start || student.joining_date || null,
        previous_ledger_year: currentLedger?.year ?? null,
        previous_arrears_snapshot: currentLedger ? {
          arrears_balance: currentLedger.arrears_balance || 0,
          arrears_paid: currentLedger.arrears_paid || 0,
          arrears_status: currentLedger.arrears_status || 'None',
          arrears_receipt_id: currentLedger.arrears_receipt_id || null,
          arrears_payment_date: currentLedger.arrears_payment_date || null,
          arrears_transaction_method: currentLedger.arrears_transaction_method || null
        } : null,
        arrears_carried_forward: carriedArrears,
        removed_special_batch_ids: isGraduated && removeGraduatedFromBatches ? removedBatchIds : []
      };

      const nextRoll = isGraduated
        ? buildGraduatedRollNumber(archivedYear, student.roll_number, student._id)
        : `TEMP_PROMOTE_${timestampNonce}_${student._id}`;

      const studentSet = {
        class_level: effectiveTargetClass,
        roll_number: nextRoll,
        test_scores: [],
        attendance_history: [],
        tuition_test_scores: [],
        current_session_start: now
      };
      if (isGraduated) {
        studentSet.status = 'Inactive';
        studentSet.graduation_year = archivedYear;
        gradStudentsForBiometrics.push({ _id: student._id, name: student.name });
        graduatedStudentIds.push(student._id);
        if (removeGraduatedFromBatches && removedBatchIds.length > 0) {
          gradStudentIdsForBatches.push(student._id);
        }
      } else {
        studentSet.monthly_fee = updatedMonthlyFee;
        movedActiveStudentIds.push({ studentId: student._id, newClass: effectiveTargetClass, oldClass });
      }

      studentBulkOps.push({
        updateOne: {
          filter: { _id: student._id, 'academic_history.promoted_to_year': { $ne: parsedYear } },
          update: {
            $set: studentSet,
            $push: { academic_history: archiveRecord }
          }
        }
      });

      if (!isGraduated) {
        const nextArrearsStatus = carriedArrears > 0
          ? 'Pending'
          : (outgoingArrears > 0 && !carryForwardArrears ? 'Waived' : 'None');

        ledgerBulkOps.push({
          updateOne: {
            filter: { institution: req.institutionId, student_id: student._id },
            update: {
              $set: {
                year: parsedYear,
                months: emptyMonths,
                arrears_balance: carriedArrears,
                arrears_paid: 0,
                arrears_status: nextArrearsStatus,
                arrears_receipt_id: null,
                arrears_payment_date: null,
                arrears_transaction_method: null
              },
              $setOnInsert: {
                institution: req.institutionId,
                student_id: student._id
              }
            },
            upsert: true
          }
        });
      } else if (currentLedger && !carryForwardArrears && outgoingArrears > 0) {
        ledgerBulkOps.push({
          updateOne: {
            filter: { institution: req.institutionId, student_id: student._id },
            update: {
              $set: {
                arrears_status: 'Waived',
                arrears_balance: 0,
                arrears_paid: 0
              }
            }
          }
        });
      }

      processedStudents.push({
        _id: student._id,
        name: student.name,
        oldClass,
        newClass: effectiveTargetClass,
        status: isGraduated ? 'Inactive' : 'Active',
        promotionStatus: effectiveStatus,
        arrearsCarriedForward: carriedArrears
      });
    }

    try {
      await runWithOptionalTransaction(async (session) => {
        const opts = session ? { session } : {};
        if (studentBulkOps.length > 0) {
          await Student.bulkWrite(studentBulkOps, { ordered: true, ...opts });
        }
        if (ledgerBulkOps.length > 0) {
          await FeeLedger.bulkWrite(ledgerBulkOps, { ordered: false, ...opts });
        }
        if (gradStudentIdsForBatches.length > 0) {
          await SpecialBatch.updateMany(
            { institution: req.institutionId, status: 'Active', students: { $in: gradStudentIdsForBatches } },
            { $pull: { students: { $in: gradStudentIdsForBatches } } },
            opts
          );
        }
      });
    } finally {
      for (const cls of affectedClasses) {
        if (cls !== 'GRADUATED') {
          await recalculateRollNumbers(cls, req.institutionId);
        }
      }
    }

    if (clearGraduatedBiometrics && gradStudentsForBiometrics.length > 0) {
      for (const gs of gradStudentsForBiometrics) {
        await enqueueHardwareDeletesForStudent(gs._id, gs.name, req.institutionId).catch(err => {
          gateLog.error('Promotion biometric cleanup failed', { student: gs.name, err });
        });
      }
    }

    const allAffectedStudentIds = plannedActions.map(a => a.student._id);
    const linkedUsers = await User.find({ institution: req.institutionId, studentProfile: { $in: allAffectedStudentIds } })
      .select('_id studentProfile')
      .lean();
    const userIdsByStudentId = new Map();
    for (const u of linkedUsers) {
      const key = String(u.studentProfile);
      if (!userIdsByStudentId.has(key)) userIdsByStudentId.set(key, []);
      userIdsByStudentId.get(key).push(u._id);
    }

    emitToInstitutionRoom(req.institutionId, 'GATE_MONITOR', 'session_promoted', {
      promotionBatchId,
      academicYear: parsedYear,
      count: processedStudents.length
    });
    const io = getIO();
    for (const moved of movedActiveStudentIds) {
      const payload = {
        student_id: String(moved.studentId),
        oldClass: moved.oldClass,
        newClass: moved.newClass,
        academicYear: parsedYear
      };
      emitToInstitutionRoom(req.institutionId, `USER_${moved.studentId}`, 'session_promoted', payload);
      if (io) {
        for (const uid of (userIdsByStudentId.get(String(moved.studentId)) || [])) {
          io.to(`AUTH_USER_${uid}`).emit('session_promoted', payload);
        }
      }
    }

    for (const gradId of graduatedStudentIds) {
      for (const uid of (userIdsByStudentId.get(String(gradId)) || [])) {
        disconnectUserSockets(uid);
      }
    }
    if (movedActiveStudentIds.length > 0) {
      const movedUserIds = movedActiveStudentIds.flatMap(m => userIdsByStudentId.get(String(m.studentId)) || []);
      if (movedUserIds.length > 0) {
        const timer = setTimeout(() => {
          for (const uid of movedUserIds) {
            disconnectUserSockets(uid);
          }
        }, 300);
        if (typeof timer.unref === 'function') timer.unref();
      }
    }

    res.json({
      success: true,
      promotionBatchId,
      message: `Successfully processed promotion for ${processedStudents.length} student(s) for Academic Year ${parsedYear}${skippedStudents.length > 0 ? ` (${skippedStudents.length} already promoted and skipped)` : ''}`,
      skippedCount: skippedStudents.length,
      summary,
      data: processedStudents
    });
  } catch (error) {
    next(error);
  } finally {
    activePromotionLocks.delete(lockKey);
  }
});

// @desc    Rollback a session promotion batch (or single student's latest promotion)
// @route   POST /api/students/promote/rollback
// @access  Private (SuperAdmin only)
router.post('/promote/rollback', authorize('SuperAdmin'), async (req, res, next) => {
  const lockKey = String(req.institutionId);
  if (activePromotionLocks.has(lockKey)) {
    return res.status(409).json({ success: false, message: 'Another promotion or rollback is currently in progress. Please wait.' });
  }
  activePromotionLocks.add(lockKey);
  try {
    const { promotionBatchId, studentId, force = false } = req.body || {};
    const cleanBatchId = typeof promotionBatchId === 'string' ? promotionBatchId.trim() : '';
    const cleanStudentId = typeof studentId === 'string' ? studentId.trim() : '';

    if (!cleanBatchId && !cleanStudentId) {
      res.status(400);
      throw new Error('Please provide promotionBatchId or studentId to rollback');
    }

    const query = cleanBatchId
      ? { institution: req.institutionId, 'academic_history.promotion_batch_id': cleanBatchId }
      : { institution: req.institutionId, _id: cleanStudentId };

    const students = await Student.find(query).lean();
    if (students.length === 0) {
      res.status(404);
      throw new Error('No students found matching this promotion batch or student ID');
    }

    const studentIds = students.map(s => s._id);
    const [validClassDocs, currentLedgers] = await Promise.all([
      ClassLevel.find({ institution: req.institutionId }).select('name').lean(),
      FeeLedger.find({ institution: req.institutionId, student_id: { $in: studentIds } }).lean()
    ]);
    const validClassNames = new Set(validClassDocs.map(c => String(c.name || '').trim().toUpperCase()));
    const ledgerByStudentId = new Map(currentLedgers.map(l => [String(l.student_id), l]));

    const rollbackPlans = [];
    const affectedClasses = new Set();
    const conflicts = [];

    for (const student of students) {
      const history = Array.isArray(student.academic_history) ? student.academic_history : [];
      if (history.length === 0) {
        if (cleanStudentId) {
          res.status(400);
          throw new Error('Student has no academic history to rollback');
        }
        continue;
      }

      const lastEntry = history[history.length - 1];
      if (cleanBatchId && lastEntry.promotion_batch_id !== cleanBatchId) {
        conflicts.push(`${student.name} has a newer promotion record`);
        continue;
      }

      const currentClass = String(student.class_level || '').trim().toUpperCase();
      const restoredClass = String(lastEntry.class_level || '').trim().toUpperCase();
      if (restoredClass && restoredClass !== 'GRADUATED' && !validClassNames.has(restoredClass)) {
        res.status(409);
        throw new Error(`Cannot rollback ${student.name}: original class "${restoredClass}" no longer exists.`);
      }

      const hasNewSessionScores =
        (Array.isArray(student.test_scores) && student.test_scores.length > 0) ||
        (Array.isArray(student.tuition_test_scores) && student.tuition_test_scores.length > 0);
      if (hasNewSessionScores && force !== true) {
        conflicts.push(`${student.name} already has logged exam scores in the new session`);
        continue;
      }

      const currLedger = ledgerByStudentId.get(String(student._id));
      const isGraduatedEntry =
        lastEntry.promotion_status === 'Graduated' ||
        String(student.class_level || '').toUpperCase() === 'GRADUATED';
      let hasNewSessionPayments = false;
      if (currLedger && Array.isArray(lastEntry.fee_ledger) && lastEntry.fee_ledger.length > 0) {
        if (isGraduatedEntry) {
          // Graduated students retain their final-year months, so only flag NEW payments after graduation
          const currMonthPaidSum = Array.isArray(currLedger.months)
            ? currLedger.months.reduce((s, m) => s + (Number(m.amount_paid) || 0), 0)
            : 0;
          const snapMonthPaidSum = lastEntry.fee_ledger.reduce((s, m) => s + (Number(m.amount_paid) || 0), 0);
          hasNewSessionPayments =
            currMonthPaidSum > snapMonthPaidSum ||
            (Number(currLedger.arrears_paid) || 0) > (Number(lastEntry.previous_arrears_snapshot?.arrears_paid) || 0);
        } else {
          // Non-graduated students had months cleared and arrears_paid reset to 0 on promotion
          hasNewSessionPayments =
            (Array.isArray(currLedger.months) && currLedger.months.some(
              m => (Number(m.amount_paid) || 0) > 0 || (Array.isArray(m.transactions) && m.transactions.length > 0)
            )) ||
            (Number(currLedger.arrears_paid) || 0) > 0;
        }
      }
      if (hasNewSessionPayments && force !== true) {
        conflicts.push(`${student.name} already has recorded fee payments in the new session`);
        continue;
      }

      if (currentClass && currentClass !== 'GRADUATED') affectedClasses.add(currentClass);
      if (restoredClass && restoredClass !== 'GRADUATED') affectedClasses.add(restoredClass);

      rollbackPlans.push({ student, lastEntry, restoredClass, currentClass });
    }

    if (conflicts.length > 0 && force !== true) {
      res.status(409);
      throw new Error(`Rollback blocked: ${conflicts.slice(0, 3).join('; ')}. Pass force=true to override.`);
    }

    if (rollbackPlans.length === 0) {
      res.status(404);
      throw new Error('No eligible promotion records found to rollback');
    }

    const timestampNonce = Date.now();
    const studentBulkOps = [];
    const ledgerBulkOps = [];
    const batchRestores = [];
    let restoredGraduatedCount = 0;

    for (const { student, lastEntry, restoredClass } of rollbackPlans) {
      if (lastEntry.promotion_status === 'Graduated' || student.class_level === 'GRADUATED') {
        restoredGraduatedCount++;
      }

      const studentSet = {
        class_level: restoredClass,
        status: 'Active',
        graduation_year: null,
        roll_number: `TEMP_ROLLBACK_${timestampNonce}_${student._id}`,
        attendance_history: lastEntry.attendance_history || [],
        test_scores: lastEntry.test_scores || [],
        tuition_test_scores: lastEntry.tuition_test_scores || [],
        current_session_start: lastEntry.previous_session_start || student.joining_date || null
      };
      if (lastEntry.monthly_fee_snapshot !== null && lastEntry.monthly_fee_snapshot !== undefined) {
        studentSet.monthly_fee = lastEntry.monthly_fee_snapshot;
      }
      if (lastEntry.is_free_tier_snapshot !== undefined) {
        studentSet.is_free_tier = Boolean(lastEntry.is_free_tier_snapshot);
      }

      const historyLen = Array.isArray(student.academic_history) ? student.academic_history.length : 0;
      const lastFilter = { _id: student._id, academic_history: { $size: historyLen } };
      if (historyLen > 0) {
        if (lastEntry.promotion_batch_id) {
          lastFilter[`academic_history.${historyLen - 1}.promotion_batch_id`] = lastEntry.promotion_batch_id;
        } else if (lastEntry.academic_year) {
          lastFilter[`academic_history.${historyLen - 1}.academic_year`] = lastEntry.academic_year;
        }
      }
      studentBulkOps.push({
        updateOne: {
          filter: lastFilter,
          update: {
            $set: studentSet,
            $pop: { academic_history: 1 }
          }
        }
      });

      const restoredYear = lastEntry.previous_ledger_year || lastEntry.academic_year;
      const prevArrears = lastEntry.previous_arrears_snapshot || {};
      if (Array.isArray(lastEntry.fee_ledger) && lastEntry.fee_ledger.length > 0) {
        ledgerBulkOps.push({
          updateOne: {
            filter: { institution: req.institutionId, student_id: student._id },
            update: {
              $set: {
                year: restoredYear,
                months: lastEntry.fee_ledger,
                arrears_balance: prevArrears.arrears_balance ?? 0,
                arrears_paid: prevArrears.arrears_paid ?? 0,
                arrears_status: prevArrears.arrears_status ?? 'None',
                arrears_receipt_id: prevArrears.arrears_receipt_id ?? null,
                arrears_payment_date: prevArrears.arrears_payment_date ?? null,
                arrears_transaction_method: prevArrears.arrears_transaction_method ?? null
              }
            }
          }
        });
      }

      if (Array.isArray(lastEntry.removed_special_batch_ids) && lastEntry.removed_special_batch_ids.length > 0) {
        for (const batchId of lastEntry.removed_special_batch_ids) {
          batchRestores.push({ batchId, studentId: student._id });
        }
      }
    }

    try {
      await runWithOptionalTransaction(async (session) => {
        const opts = session ? { session } : {};
        if (studentBulkOps.length > 0) {
          await Student.bulkWrite(studentBulkOps, { ordered: true, ...opts });
        }
        if (ledgerBulkOps.length > 0) {
          await FeeLedger.bulkWrite(ledgerBulkOps, { ordered: false, ...opts });
        }
        if (batchRestores.length > 0) {
          const studentsByBatch = new Map();
          for (const item of batchRestores) {
            const k = String(item.batchId);
            if (!studentsByBatch.has(k)) studentsByBatch.set(k, []);
            studentsByBatch.get(k).push(item.studentId);
          }
          for (const [bId, sIds] of studentsByBatch.entries()) {
            await SpecialBatch.updateOne(
              { _id: bId, institution: req.institutionId },
              { $addToSet: { students: { $each: sIds } } },
              opts
            );
          }
        }
      });
    } finally {
      for (const cls of affectedClasses) {
        if (cls !== 'GRADUATED') {
          await recalculateRollNumbers(cls, req.institutionId);
        }
      }
    }

    const rolledIds = rollbackPlans.map(p => p.student._id);
    const linkedUsers = await User.find({ institution: req.institutionId, studentProfile: { $in: rolledIds } }).select('_id studentProfile').lean();
    emitToInstitutionRoom(req.institutionId, 'GATE_MONITOR', 'session_promoted', { rollback: true, promotionBatchId: cleanBatchId || null });
    const io = getIO();
    for (const u of linkedUsers) {
      emitToInstitutionRoom(req.institutionId, `USER_${u.studentProfile}`, 'session_promoted', { rollback: true });
      if (io) io.to(`AUTH_USER_${u._id}`).emit('session_promoted', { rollback: true });
    }

    const timer = setTimeout(() => {
      for (const u of linkedUsers) {
        disconnectUserSockets(u._id);
      }
    }, 300);
    if (typeof timer.unref === 'function') timer.unref();

    res.json({
      success: true,
      restoredCount: rollbackPlans.length,
      biometricNotice: restoredGraduatedCount > 0
        ? `${restoredGraduatedCount} graduated student(s) were restored to Active status; re-enroll fingerprints on the gate scanner if hardware slots were already erased.`
        : '',
      message: `Rolled back promotion for ${rollbackPlans.length} student(s) successfully.`
    });
  } catch (error) {
    next(error);
  } finally {
    activePromotionLocks.delete(lockKey);
  }
});

export default router;
