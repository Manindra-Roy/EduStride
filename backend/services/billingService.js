import SystemSetting from '../models/SystemSetting.js';
import { getISTParts } from './attendanceSync.js';

export const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

export const VALID_CAMPUS_BILLING_MODES = ['prepaid', 'postpaid'];
export const VALID_STUDENT_BILLING_MODES = ['inherit', 'prepaid', 'postpaid'];

const BILLING_MODE_SETTING_KEY = 'fee_billing_mode';

const parseInstAndModel = (instOrModel, maybeModel) => {
  if (
    instOrModel &&
    typeof instOrModel === 'object' &&
    (typeof instOrModel.findOne === 'function' || typeof instOrModel.findOneAndUpdate === 'function')
  ) {
    return { institutionId: null, model: instOrModel };
  }
  return { institutionId: instOrModel || null, model: maybeModel || SystemSetting };
};

/**
 * Fetch the campus-wide default billing mode ('prepaid' or 'postpaid').
 * Supports both getCampusBillingMode(institutionId, model) and legacy getCampusBillingMode(mockModel).
 */
export const getCampusBillingMode = async (institutionIdOrModel = null, maybeModel = SystemSetting) => {
  const { institutionId, model } = parseInstAndModel(institutionIdOrModel, maybeModel);
  const query = institutionId
    ? { institution: institutionId, key: BILLING_MODE_SETTING_KEY }
    : { key: BILLING_MODE_SETTING_KEY };
  const doc = await model.findOne(query).lean();
  return doc?.value === 'postpaid' ? 'postpaid' : 'prepaid';
};

/**
 * Update the campus-wide default billing mode ('prepaid' or 'postpaid').
 * Supports both setCampusBillingMode(mode, institutionId, model) and legacy setCampusBillingMode(mode, mockModel).
 */
export const setCampusBillingMode = async (mode, institutionIdOrModel = null, maybeModel = SystemSetting) => {
  const normalized = typeof mode === 'string' ? mode.trim().toLowerCase() : '';
  if (!VALID_CAMPUS_BILLING_MODES.includes(normalized)) {
    const err = new Error("billing_mode must be 'prepaid' or 'postpaid'");
    err.statusCode = 400;
    throw err;
  }

  const { institutionId, model } = parseInstAndModel(institutionIdOrModel, maybeModel);
  const filter = institutionId
    ? { institution: institutionId, key: BILLING_MODE_SETTING_KEY }
    : { key: BILLING_MODE_SETTING_KEY };
  const update = institutionId
    ? { $set: { institution: institutionId, key: BILLING_MODE_SETTING_KEY, value: normalized } }
    : { $set: { key: BILLING_MODE_SETTING_KEY, value: normalized } };

  await model.findOneAndUpdate(filter, update, { upsert: true, new: true });

  return normalized;
};

/**
 * Resolve a student's effective billing mode, respecting per-student overrides over campus default.
 */
export const resolveEffectiveBillingMode = (student, campusMode = 'prepaid') => {
  const override = typeof student?.fee_billing_mode === 'string'
    ? student.fee_billing_mode.trim().toLowerCase()
    : 'inherit';

  if (override === 'prepaid' || override === 'postpaid') {
    return override;
  }
  return campusMode === 'postpaid' ? 'postpaid' : 'prepaid';
};

/**
 * Compute active billing month/year context in IST:
 * - Prepaid: bills the current running month upfront.
 * - Postpaid: bills the most recently completed month (handles Jan -> Dec year wrap).
 */
export const getBillingContext = (effectiveMode = 'prepaid', istParts = getISTParts()) => {
  const billingMode = effectiveMode === 'postpaid' ? 'postpaid' : 'prepaid';
  const currentYear = Number(istParts.dateStr.slice(0, 4));
  const currentMonthIdx = Number(istParts.dateStr.slice(5, 7)) - 1;

  const targetMonthIdx = billingMode === 'postpaid'
    ? (currentMonthIdx + 11) % 12
    : currentMonthIdx;
  const targetYear = billingMode === 'postpaid' && currentMonthIdx === 0
    ? currentYear - 1
    : currentYear;

  return {
    billingMode,
    currentMonthIdx,
    currentMonthName: MONTH_NAMES[currentMonthIdx],
    currentYear,
    targetMonthIdx,
    targetMonthName: MONTH_NAMES[targetMonthIdx],
    targetYear
  };
};

/**
 * Determine whether the student was already enrolled during (targetYear, targetMonthIdx) in IST.
 */
export const hasStudentCompletedMonth = (student, targetYear, targetMonthIdx) => {
  const enrollRaw = student?.current_session_start || student?.joining_date;
  if (!enrollRaw) return true;

  const parsedDate = enrollRaw instanceof Date ? enrollRaw : new Date(enrollRaw);
  if (isNaN(parsedDate.getTime())) return true;

  const startIst = getISTParts(parsedDate);
  const startYear = Number(startIst.dateStr.slice(0, 4));
  const startMonthIdx = Number(startIst.dateStr.slice(5, 7)) - 1;

  return startYear < targetYear || (startYear === targetYear && startMonthIdx <= targetMonthIdx);
};

/**
 * Evaluate the student's current fee status & active billable month for rosters, badges, stats, and cron reminders.
 */
export const evaluateStudentCurrentFeeStatus = (student, ledger, campusMode = 'prepaid', istParts = getISTParts()) => {
  const effectiveBillingMode = resolveEffectiveBillingMode(student, campusMode);
  const ctx = getBillingContext(effectiveBillingMode, istParts);

  if (student?.is_free_tier) {
    return {
      feeStatus: 'Exempt',
      effectiveBillingMode,
      activeBillingMonth: ctx.targetMonthName,
      activeBillingYear: ctx.targetYear,
      isBillableNow: false,
      monthRecord: null
    };
  }

  if (effectiveBillingMode === 'postpaid' && !hasStudentCompletedMonth(student, ctx.targetYear, ctx.targetMonthIdx)) {
    const runningRecord = ledger?.months?.find(m => m.month_name === ctx.currentMonthName) || null;
    return {
      feeStatus: 'Not Due Yet',
      effectiveBillingMode: 'postpaid',
      activeBillingMonth: ctx.currentMonthName,
      activeBillingYear: ctx.currentYear,
      isBillableNow: false,
      monthRecord: runningRecord
    };
  }

  const monthRecord = ledger?.months?.find(m => m.month_name === ctx.targetMonthName) || null;
  return {
    feeStatus: monthRecord?.status || 'Unpaid',
    effectiveBillingMode,
    activeBillingMonth: ctx.targetMonthName,
    activeBillingYear: ctx.targetYear,
    isBillableNow: true,
    monthRecord
  };
};

/**
 * Resolve the effective calendar year of a month within an active rolling 12-month ledger
 * so Jan–Mar at the tail of an April–March academic year align with the active session year.
 */
export const resolveLedgerMonthYear = (monthIdx, ledgerYear, currentYear, currentMonthIdx) => {
  const baseYear = Number.isInteger(Number(ledgerYear)) && Number(ledgerYear) > 0
    ? Number(ledgerYear)
    : currentYear;
  if (baseYear < currentYear && monthIdx <= 2) {
    return baseYear + 1;
  }
  return baseYear;
};

/**
 * Classify a single month entry inside a 12-month ledger into display/billing lifecycle state.
 */
export const classifyLedgerMonthBillingState = (
  monthName,
  monthRecord,
  effectiveMode = 'prepaid',
  ledgerYear = null,
  student = null,
  istParts = getISTParts()
) => {
  if (monthRecord?.status === 'Paid') return 'Paid';
  if (monthRecord?.status === 'Partial/Pending') return 'Partial/Pending';

  const currentYear = Number(istParts.dateStr.slice(0, 4));
  const currentMonthIdx = Number(istParts.dateStr.slice(5, 7)) - 1;
  const mIdx = MONTH_NAMES.indexOf(monthName);
  if (mIdx < 0) return 'Due';

  const mYear = resolveLedgerMonthYear(mIdx, ledgerYear, currentYear, currentMonthIdx);

  const isCurrent = mYear === currentYear && mIdx === currentMonthIdx;
  const isFuture = mYear > currentYear || (mYear === currentYear && mIdx > currentMonthIdx);

  if (effectiveMode === 'postpaid') {
    if (isCurrent) return 'Running';
    if (isFuture) return 'Upcoming';
    if (!hasStudentCompletedMonth(student, mYear, mIdx)) return 'Not Applicable';
    return 'Due';
  }

  if (isFuture) return 'Upcoming';
  if (!hasStudentCompletedMonth(student, mYear, mIdx)) return 'Not Applicable';
  return 'Due';
};
