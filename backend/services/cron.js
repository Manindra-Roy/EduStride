import cron from 'node-cron';
import { sendEmail, buildMailFrom } from './mailService.js';
import { getISTParts } from './attendanceSync.js';
import Student from '../models/Student.js';
import User from '../models/User.js';
import FeeLedger from '../models/FeeLedger.js';
import Institution from '../models/Institution.js';
import SystemSetting from '../models/SystemSetting.js';
import { getCampusBillingMode, evaluateStudentCurrentFeeStatus } from './billingService.js';
import { createLogger } from '../utils/logger.js';

const cronLog = createLogger('CRON');

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

const resolveRecipientEmail = (student, userEmailByStudentId) => {
  if (student.parent_email && student.parent_email.includes('@')) {
    return student.parent_email.trim();
  }
  const linkedEmail = userEmailByStudentId.get(String(student._id));
  if (linkedEmail && linkedEmail.includes('@')) {
    return linkedEmail.trim();
  }
  return null;
};

const batchFetchUserEmails = async (studentIds, institutionId = null) => {
  const map = new Map();
  if (!studentIds || studentIds.length === 0) return map;
  const query = institutionId
    ? { institution: institutionId, studentProfile: { $in: studentIds } }
    : { studentProfile: { $in: studentIds } };
  const users = await User.find(query)
    .select('studentProfile email')
    .lean();
  for (const u of users) {
    if (u.studentProfile && u.email) {
      map.set(String(u.studentProfile), u.email);
    }
  }
  return map;
};

export const acquireCronLease = async (jobName, windowKey, ttlMs = 30 * 60 * 1000, model = SystemSetting, institutionId = null) => {
  const leaseKey = `cron_lease_${jobName}_${windowKey}`;
  const now = Date.now();
  const expiresAt = now + ttlMs;
  const instFilter = institutionId ? { institution: institutionId } : { institution: null };

  try {
    const acquired = await model.findOneAndUpdate(
      {
        ...instFilter,
        key: leaseKey,
        $or: [
          { value: null },
          { 'value.status': 'running', 'value.expiresAt': { $lte: now } },
          { 'value.status': { $exists: false }, 'value.expiresAt': { $lte: now } }
        ]
      },
      {
        $set: {
          ...instFilter,
          key: leaseKey,
          value: { windowKey, status: 'running', acquiredAt: now, expiresAt }
        }
      },
      { upsert: true, new: true }
    );
    return Boolean(acquired);
  } catch (err) {
    if (err?.code === 11000) {
      return false;
    }
    throw err;
  }
};

export const completeCronLease = async (jobName, windowKey, model = SystemSetting, institutionId = null) => {
  const leaseKey = `cron_lease_${jobName}_${windowKey}`;
  const instFilter = institutionId ? { institution: institutionId } : { institution: null };
  await model.updateOne(
    { ...instFilter, key: leaseKey },
    { $set: { 'value.status': 'completed', 'value.completedAt': Date.now() } }
  );
};

export const releaseCronLease = async (jobName, windowKey, model = SystemSetting, institutionId = null) => {
  const leaseKey = `cron_lease_${jobName}_${windowKey}`;
  const instFilter = institutionId ? { institution: institutionId } : { institution: null };
  await model.deleteOne({ ...instFilter, key: leaseKey });
};

export const shouldRunCatchUp = (ist = getISTParts()) => {
  const dayOfMonth = Number(String(ist?.dateStr || '').slice(8, 10)) || 0;
  const hours24 = Number(ist?.hours24) || 0;
  const dayName = String(ist?.dayOfWeekName || '');

  const feeNagDue = dayOfMonth >= 5 && dayOfMonth <= 7 && (dayOfMonth > 5 || hours24 >= 8);
  const lowAttendanceDue = dayName === 'Sunday' && hours24 >= 9;

  return { feeNagDue, lowAttendanceDue };
};

export const runFeeNaggingJob = async (ist = getISTParts()) => {
  cronLog.info('Running multi-institution fee nagging job', { month: ist.monthStr });
  try {
    const institutions = await Institution.find({ status: 'Active' }).select('_id name code').lean();
    let totalSent = 0;
    let totalFailed = 0;
    let skippedInstitutions = 0;

    for (const inst of institutions) {
      const instName = inst.name || 'EduStride';
      if (!(await acquireCronLease('fee_nag', ist.monthStr, 30 * 60 * 1000, SystemSetting, inst._id))) {
        skippedInstitutions++;
        continue;
      }
      const [campusBillingMode, activeStudents] = await Promise.all([
        getCampusBillingMode(inst._id),
        Student.find({ institution: inst._id, status: 'Active', is_free_tier: { $ne: true } }).lean()
      ]);

      const activeIds = activeStudents.map(s => s._id);
      const [ledgers, userEmails] = await Promise.all([
        activeIds.length > 0 ? FeeLedger.find({ institution: inst._id, student_id: { $in: activeIds } }).lean() : [],
        batchFetchUserEmails(activeIds, inst._id)
      ]);
      const ledgerByStudentId = new Map(ledgers.map(l => [String(l.student_id), l]));

      let sent = 0;
      let failed = 0;
      for (const student of activeStudents) {
        const ledger = ledgerByStudentId.get(String(student._id)) || null;
        if (!ledger) continue;

        const feeEval = evaluateStudentCurrentFeeStatus(student, ledger, campusBillingMode, ist);
        if (!feeEval.isBillableNow || !['Unpaid', 'Partial/Pending'].includes(feeEval.feeStatus)) {
          continue;
        }

        const parentEmail = resolveRecipientEmail(student, userEmails);
        if (!parentEmail) {
          cronLog.warn('Fee nag skipped: no email', { inst: inst.code, student: student.name });
          continue;
        }

        const billingMonthName = feeEval.activeBillingMonth;
        const monthRecord = feeEval.monthRecord;
        const isPartial = feeEval.feeStatus === 'Partial/Pending';
        const statusLabel = isPartial ? 'PARTIALLY PAID / PENDING' : 'UNPAID';
        const billingTypeNote = feeEval.effectiveBillingMode === 'postpaid' ? 'Postpaid (completed month)' : 'Prepaid';
        const monthlyFee = Number(student.monthly_fee) || 0;
        const paidSoFar = Number(monthRecord?.amount_paid) || 0;
        const balanceDue = Math.max(0, monthlyFee - paidSoFar);
        const amountClause = isPartial && paidSoFar > 0
          ? `remaining tuition balance of ₹${balanceDue} (₹${paidSoFar} paid of ₹${monthlyFee})`
          : `tuition fee of ₹${monthlyFee}`;

        const mailOptions = {
          from: buildMailFrom(`${instName} Admin`),
          to: parentEmail,
          subject: `Urgent: Tuition Fee Outstanding for ${student.name} - ${billingMonthName}`,
          text: `Dear ${student.parent_name},\n\nThis is a friendly reminder (${billingTypeNote}) that the ${amountClause} for ${student.name} (Class ${student.class_level}, Roll No ${student.roll_number}) for the month of ${billingMonthName} is currently ${statusLabel}. Please clear the outstanding balance via the student portal at edustride.in at your earliest convenience.\n\nBest regards,\n${instName} Administration`
        };

        try {
          await sendEmail(mailOptions);
          sent++;
        } catch (mailErr) {
          failed++;
          cronLog.error('Fee nag send failed', { inst: inst.code, student: student.name, to: parentEmail, err: mailErr });
        }
      }

      if (failed > 0 && sent === 0) {
        await releaseCronLease('fee_nag', ist.monthStr, SystemSetting, inst._id).catch(() => {});
        cronLog.warn('Fee nagging job had 100% send failures — lease released', { inst: inst.code, month: ist.monthStr, failed });
      } else {
        await completeCronLease('fee_nag', ist.monthStr, SystemSetting, inst._id).catch(() => {});
      }
      totalSent += sent;
      totalFailed += failed;
    }

    cronLog.info('Fee nagging job completed', { month: ist.monthStr, institutions: institutions.length, skippedInstitutions, sent: totalSent, failed: totalFailed });
    return { skipped: skippedInstitutions === institutions.length && institutions.length > 0, sent: totalSent, failed: totalFailed };
  } catch (error) {
    cronLog.error('Fee nagging job failed', { err: error });
    return { skipped: false, sent: 0, error: error.message };
  }
};

export const runLowAttendanceJob = async (ist = getISTParts()) => {
  cronLog.info('Running multi-institution low attendance scanner', { date: ist.dateStr });
  try {
    const institutions = await Institution.find({ status: 'Active' }).select('_id name code').lean();
    const currentMonthStr = ist.monthStr;
    let totalSent = 0;
    let totalFailed = 0;
    let skippedInstitutions = 0;

    for (const inst of institutions) {
      const instName = inst.name || 'EduStride';
      if (!(await acquireCronLease('low_attendance', ist.dateStr, 30 * 60 * 1000, SystemSetting, inst._id))) {
        skippedInstitutions++;
        continue;
      }

      const students = await Student.find({ institution: inst._id, status: 'Active' });
      const lowAttendanceStudents = [];
      for (const student of students) {
        const monthlyAttendance = student.attendance_history.find(h => h.month === currentMonthStr);
        if (monthlyAttendance && monthlyAttendance.total_classes > 0) {
          const rate = (monthlyAttendance.attended / monthlyAttendance.total_classes) * 100;
          if (rate < 75) {
            lowAttendanceStudents.push({ student, rate });
          }
        }
      }

      const userEmails = await batchFetchUserEmails(lowAttendanceStudents.map(item => item.student._id), inst._id);

      let sent = 0;
      let failed = 0;
      for (const { student, rate } of lowAttendanceStudents) {
        const parentEmail = resolveRecipientEmail(student, userEmails);
        if (!parentEmail) {
          cronLog.warn('Attendance alert skipped: no email', { inst: inst.code, student: student.name });
          continue;
        }

        const mailOptions = {
          from: buildMailFrom(`${instName} Academic Office`),
          to: parentEmail,
          subject: `Alert: Low Attendance Notice - ${student.name}`,
          text: `Dear ${student.parent_name},\n\nWe are writing to inform you that your ward, ${student.name} (Class ${student.class_level}, Roll No ${student.roll_number}), has a running attendance rate of ${rate.toFixed(1)}% for this month. This is below the required 75% threshold.\n\nPlease ensure they attend regular sessions. You can monitor daily attendance details on the student portal at edustride.in. Feel free to contact the class teacher if you have any queries.\n\nBest regards,\n${instName} Academic Coordinator`
        };

        try {
          await sendEmail(mailOptions);
          sent++;
        } catch (mailErr) {
          failed++;
          cronLog.error('Attendance alert send failed', { inst: inst.code, student: student.name, to: parentEmail, err: mailErr });
        }
      }

      if (failed > 0 && sent === 0) {
        await releaseCronLease('low_attendance', ist.dateStr, SystemSetting, inst._id).catch(() => {});
        cronLog.warn('Low attendance scanner had 100% send failures — lease released', { inst: inst.code, date: ist.dateStr, failed });
      } else {
        await completeCronLease('low_attendance', ist.dateStr, SystemSetting, inst._id).catch(() => {});
      }
      totalSent += sent;
      totalFailed += failed;
    }

    cronLog.info('Low attendance scanner completed', { date: ist.dateStr, institutions: institutions.length, skippedInstitutions, sent: totalSent, failed: totalFailed });
    return { skipped: skippedInstitutions === institutions.length && institutions.length > 0, sent: totalSent, failed: totalFailed };
  } catch (error) {
    cronLog.error('Low attendance scanner failed', { err: error });
    return { skipped: false, sent: 0, error: error.message };
  }
};

export const runScheduledCatchUp = async (ist = getISTParts()) => {
  const { feeNagDue, lowAttendanceDue } = shouldRunCatchUp(ist);
  const feeNag = feeNagDue ? await runFeeNaggingJob(ist) : { due: false };
  const lowAttendance = lowAttendanceDue ? await runLowAttendanceJob(ist) : { due: false };
  return { dateStr: ist.dateStr, feeNagDue, lowAttendanceDue, feeNag, lowAttendance };
};

export const initCronJobs = () => {
  cronLog.info('Initializing scheduled cron jobs', { timezone: 'Asia/Kolkata' });

  // 1. Fee nagging cron: Runs on the 5th of every month at 8:00 AM IST (0 8 5 * *)
  cron.schedule('0 8 5 * *', async () => {
    await runFeeNaggingJob();
  }, { timezone: 'Asia/Kolkata' });

  // 2. Low Attendance Alerts: Runs weekly on Sundays at 9:00 AM IST (0 9 * * 0)
  cron.schedule('0 9 * * 0', async () => {
    await runLowAttendanceJob();
  }, { timezone: 'Asia/Kolkata' });

  // 3. Catch up on any missed window after a Render sleep/wake cycle (idempotent via acquireCronLease)
  const catchUpTimer = setTimeout(() => {
    runScheduledCatchUp().catch(err => {
      cronLog.error('Cron catch-up failed', { err });
    });
  }, 5000);
  if (typeof catchUpTimer.unref === 'function') {
    catchUpTimer.unref();
  }
};
