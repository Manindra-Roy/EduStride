import { getISTParts } from './attendanceSync.js';
import {
  MONTH_NAMES,
  hasStudentCompletedMonth,
  resolveLedgerMonthYear,
  resolveEffectiveBillingMode
} from './billingService.js';

const ROMAN_ORDER = {
  I: 1, II: 2, III: 3, IV: 4, V: 5,
  VI: 6, VII: 7, VIII: 8, IX: 9, X: 10,
  XI: 11, XII: 12, XIII: 13, XIV: 14, XV: 15,
  XVI: 16, XVII: 17, XVIII: 18, XIX: 19, XX: 20
};

const getFallbackClassRank = (name) => {
  const clean = String(name || '').trim().toUpperCase();
  if (ROMAN_ORDER[clean] !== undefined) return ROMAN_ORDER[clean];
  const digits = clean.match(/\d+/);
  if (digits) return Number(digits[0]);
  return Number.MIN_SAFE_INTEGER;
};

/**
 * Compute unpaid tuition dues from the outgoing session's FeeLedger plus any prior unsettled arrears.
 * Skips pre-enrollment months for mid-year joiners when ledger.year and joining/session start date exist.
 */
export const computeOutgoingFeeArrears = (student, ledger, istParts = getISTParts(), campusMode = 'prepaid') => {
  if (!student) return 0;
  let total = 0;

  if (!student.is_free_tier) {
    const monthlyFee = Number(student.monthly_fee) || 0;
    const months = Array.isArray(ledger?.months) ? ledger.months : [];
    const hasEnrollmentDate = Boolean(student.current_session_start || student.joining_date);
    const hasLedgerYear = Number.isInteger(Number(ledger?.year)) && Number(ledger.year) > 0;
    const currentYear = Number(istParts.dateStr.slice(0, 4));
    const currentMonthIdx = Number(istParts.dateStr.slice(5, 7)) - 1;

    for (const m of months) {
      if (!m || m.status === 'Paid') continue;
      const paid = Number(m.amount_paid) || 0;

      if (hasLedgerYear && paid === 0) {
        const mIdx = MONTH_NAMES.indexOf(m.month_name);
        if (mIdx >= 0) {
          const mYear = resolveLedgerMonthYear(mIdx, ledger.year, currentYear, currentMonthIdx);
          const isFuture = mYear > currentYear || (mYear === currentYear && mIdx > currentMonthIdx);
          const isCurrent = mYear === currentYear && mIdx === currentMonthIdx;
          const isPostpaidStudent = resolveEffectiveBillingMode(student, campusMode) === 'postpaid';
          if (isFuture || (isPostpaidStudent && isCurrent)) {
            continue;
          }
          if (hasEnrollmentDate && !hasStudentCompletedMonth(student, mYear, mIdx)) {
            continue;
          }
        }
      }

      total += Math.max(0, monthlyFee - paid);
    }
  }

  if (ledger?.arrears_status === 'Pending') {
    const priorBal = Number(ledger.arrears_balance) || 0;
    const priorPaid = Number(ledger.arrears_paid) || 0;
    total += Math.max(0, priorBal - priorPaid);
  }

  return Number.isFinite(total) ? Math.max(0, Math.round(total * 100) / 100) : 0;
};

/**
 * Exact target-year idempotency guard with legacy compatibility for pre-2.0 academic_history records.
 */
export const isAlreadyPromotedForYear = (student, ledger, targetYear) => {
  const parsedTarget = Number(targetYear);
  const history = Array.isArray(student?.academic_history) ? student.academic_history : [];
  if (history.length === 0) return false;

  if (history.some(h => h && h.promoted_to_year !== null && h.promoted_to_year !== undefined && Number(h.promoted_to_year) === parsedTarget)) {
    return true;
  }

  return (
    Number(ledger?.year) === parsedTarget &&
    history.some(h => Number(h.academic_year) === parsedTarget - 1 || Number(h.academic_year) === parsedTarget)
  );
};

/**
 * Sort multi-class promotion mappings strictly top-down (highest class order first)
 * so promoting lower classes never merges them into a higher class before that higher class advances.
 */
export const sortPromotionMappingsTopDown = (classMappings, classOrderMap = new Map()) => {
  if (!Array.isArray(classMappings) || classMappings.length === 0) {
    const err = new Error('classMappings must be a non-empty array');
    err.statusCode = 400;
    throw err;
  }

  const seenSources = new Set();
  const normalized = classMappings.map((m) => {
    const sourceClass = typeof m?.sourceClass === 'string' ? m.sourceClass.trim().toUpperCase() : '';
    const targetClass = typeof m?.targetClass === 'string' ? m.targetClass.trim().toUpperCase() : '';
    const promotionStatus = typeof m?.promotionStatus === 'string' && m.promotionStatus.trim()
      ? m.promotionStatus.trim()
      : (targetClass === 'GRADUATED' ? 'Graduated' : 'Promoted');

    if (!sourceClass || !targetClass) {
      const err = new Error('Each class mapping requires non-empty sourceClass and targetClass');
      err.statusCode = 400;
      throw err;
    }
    if (seenSources.has(sourceClass)) {
      const err = new Error(`Duplicate sourceClass '${sourceClass}' in classMappings`);
      err.statusCode = 400;
      throw err;
    }
    seenSources.add(sourceClass);

    let newMonthlyFee = null;
    if (m?.newMonthlyFee !== undefined && m.newMonthlyFee !== null && m.newMonthlyFee !== '') {
      const parsedFee = Number(m.newMonthlyFee);
      if (!Number.isFinite(parsedFee) || parsedFee < 0) {
        const err = new Error(`newMonthlyFee for Class ${sourceClass} must be a non-negative finite number`);
        err.statusCode = 400;
        throw err;
      }
      newMonthlyFee = parsedFee;
    }

    return {
      sourceClass,
      targetClass,
      promotionStatus,
      newMonthlyFee
    };
  });

  return normalized.sort((a, b) => {
    const hasA = classOrderMap instanceof Map ? classOrderMap.has(a.sourceClass) : false;
    const hasB = classOrderMap instanceof Map ? classOrderMap.has(b.sourceClass) : false;
    const ordA = hasA ? Number(classOrderMap.get(a.sourceClass)) : getFallbackClassRank(a.sourceClass);
    const ordB = hasB ? Number(classOrderMap.get(b.sourceClass)) : getFallbackClassRank(b.sourceClass);
    if (ordB !== ordA) return ordB - ordA;
    return b.sourceClass.localeCompare(a.sourceClass);
  });
};

/**
 * Resolve and validate the effective promotion decision and target class for a single student.
 */
export const resolveStudentPromotionAction = ({
  student,
  defaultTargetClass,
  defaultStatus = 'Promoted',
  perStudentDecisions = null
}) => {
  const currentClass = String(student?.class_level || '').trim().toUpperCase();
  const cleanDefaultTarget = String(defaultTargetClass || '').trim().toUpperCase();
  const studentId = String(student?._id || '');
  const overrideDecision = perStudentDecisions && typeof perStudentDecisions === 'object'
    ? perStudentDecisions[studentId]
    : null;

  let effectiveStatus = typeof overrideDecision === 'string' && overrideDecision.trim()
    ? overrideDecision.trim()
    : String(defaultStatus || 'Promoted').trim();

  if (!['Promoted', 'Retained', 'Graduated'].includes(effectiveStatus)) {
    const err = new Error(`Invalid promotionStatus '${effectiveStatus}'. Must be one of: Promoted, Retained, Graduated`);
    err.statusCode = 400;
    throw err;
  }

  // If no per-student override kept them Retained/Promoted, GRADUATED target forces Graduated status
  if (cleanDefaultTarget === 'GRADUATED' && !overrideDecision) {
    effectiveStatus = 'Graduated';
  }

  if (effectiveStatus === 'Graduated') {
    return {
      effectiveStatus: 'Graduated',
      effectiveTargetClass: 'GRADUATED'
    };
  }

  if (effectiveStatus === 'Retained') {
    return {
      effectiveStatus: 'Retained',
      effectiveTargetClass: currentClass
    };
  }

  // Promoted
  if (!cleanDefaultTarget || cleanDefaultTarget === 'GRADUATED') {
    const err = new Error(`Target class for promoted student ${student?.name || studentId} must be a valid next class (or choose Graduated).`);
    err.statusCode = 400;
    throw err;
  }

  if (cleanDefaultTarget === currentClass) {
    const err = new Error(`Target class must differ from current class (${currentClass}) when promotionStatus is 'Promoted'. Use 'Retained' instead.`);
    err.statusCode = 400;
    throw err;
  }

  return {
    effectiveStatus: 'Promoted',
    effectiveTargetClass: cleanDefaultTarget
  };
};

/**
 * Generate a unique historical roll identifier for graduated alumni so prior cohorts
 * never collide or overwrite each other under { class_level: 1, roll_number: 1 }.
 */
export const buildGraduatedRollNumber = (archivedYear, oldRollNumber, studentId) => {
  const yearPart = Number.isInteger(Number(archivedYear)) ? String(archivedYear) : 'ALUM';
  const rollPart = String(oldRollNumber || '00').trim().replace(/\s+/g, '') || '00';
  const idTail = String(studentId || '').slice(-4).toUpperCase() || '0000';
  return `GRAD-${yearPart}-${rollPart}-${idTail}`;
};

/**
 * Convert a Date/ISO input into IST midnight expressed as YYYY-MM-DDT00:00:00.000Z
 * to match Attendance.date normalization.
 */
export const startOfDayUTC = (dateInput) => {
  if (!dateInput) return null;
  const parsed = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (isNaN(parsed.getTime())) return null;
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const istDateStr = new Date(parsed.getTime() + istOffsetMs).toISOString().slice(0, 10);
  return new Date(`${istDateStr}T00:00:00.000Z`);
};

/**
 * Check whether an Attendance sheet date belongs to the student's current academic session.
 */
export const isSheetInCurrentSession = (sheetDate, currentSessionStart) => {
  if (!currentSessionStart) return true;
  const sessionStart = startOfDayUTC(currentSessionStart);
  const sheetDay = startOfDayUTC(sheetDate);
  if (!sessionStart || !sheetDay) return true;
  return sheetDay.getTime() >= sessionStart.getTime();
};
