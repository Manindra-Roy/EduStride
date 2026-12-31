import cron from 'node-cron';
import { sendEmail, buildMailFrom } from './mailService.js';
import { getISTParts } from './attendanceSync.js';
import Student from '../models/Student.js';
import User from '../models/User.js';
import FeeLedger from '../models/FeeLedger.js';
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

const batchFetchUserEmails = async (studentIds) => {
  const map = new Map();
  if (!studentIds || studentIds.length === 0) return map;
  const users = await User.find({ studentProfile: { $in: studentIds } })
    .select('studentProfile email')
    .lean();
  for (const u of users) {
    if (u.studentProfile && u.email) {
      map.set(String(u.studentProfile), u.email);
    }
  }
  return map;
};

export const acquireCronLease = async (jobName, windowKey, ttlMs = 30 * 60 * 1000, model = SystemSetting) => {
  const leaseKey = `cron_lease_${jobName}_${windowKey}`;
  const now = Date.now();
  const expiresAt = now + ttlMs;

  try {
    const acquired = await model.findOneAndUpdate(
      {
        key: leaseKey,
        $or: [
          { value: null },
          { 'value.status': 'running', 'value.expiresAt': { $lte: now } },
          { 'value.status': { $exists: false }, 'value.expiresAt': { $lte: now } }
        ]
      },
      {
        $set: {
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

export const completeCronLease = async (jobName, windowKey, model = SystemSetting) => {
  const leaseKey = `cron_lease_${jobName}_${windowKey}`;
  await model.updateOne(
    { key: leaseKey },
    { $set: { 'value.status': 'completed', 'value.completedAt': Date.now() } }
  );
};

export const releaseCronLease = async (jobName, windowKey, model = SystemSetting) => {
  const leaseKey = `cron_lease_${jobName}_${windowKey}`;
  await model.deleteOne({ key: leaseKey });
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
  cronLog.info('Running fee nagging job', { month: ist.monthStr });
  try {
    if (!(await acquireCronLease('fee_nag', ist.monthStr))) {
      cronLog.debug('Fee nagging job already claimed/completed for month', { month: ist.monthStr });
      return { skipped: true, sent: 0 };
    }
    const [campusBillingMode, activeStudents] = await Promise.all([
      getCampusBillingMode(),
      Student.find({ status: 'Active', is_free_tier: { $ne: true } }).lean()
    ]);

    const activeIds = activeStudents.map(s => s._id);
    const [ledgers, userEmails] = await Promise.all([
      activeIds.length > 0 ? FeeLedger.find({ student_id: { $in: activeIds } }).lean() : [],
      batchFetchUserEmails(activeIds)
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
        cronLog.warn('Fee nag skipped: no email', { student: student.name });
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
        from: buildMailFrom('EduStride Admin'),
        to: parentEmail,
        subject: `Urgent: Tuition Fee Outstanding for ${student.name} - ${billingMonthName}`,
        text: `Dear ${student.parent_name},\n\nThis is a friendly reminder (${billingTypeNote}) that the ${amountClause} for ${student.name} (Class ${student.class_level}, Roll No ${student.roll_number}) for the month of ${billingMonthName} is currently ${statusLabel}. Please clear the outstanding balance via the student portal at edustride.in at your earliest convenience.\n\nBest regards,\nEduStride Administration`
      };

      try {
        await sendEmail(mailOptions);
        sent++;
        cronLog.debug('Fee nag sent', { student: student.name, to: parentEmail, month: billingMonthName });
      } catch (mailErr) {
        failed++;
        cronLog.error('Fee nag send failed', { student: student.name, to: parentEmail, err: mailErr });
      }
    }
    if (failed > 0 && sent === 0) {
      await releaseCronLease('fee_nag', ist.monthStr).catch(() => {});
      cronLog.warn('Fee nagging job had 100% send failures — lease released for retry', { month: ist.monthStr, failed });
      return { skipped: false, sent, failed, retryable: true };
    }
    await completeCronLease('fee_nag', ist.monthStr).catch(() => {});
    cronLog.info('Fee nagging job completed', { month: ist.monthStr, sent, failed });
    return { skipped: false, sent, failed };
  } catch (error) {
    cronLog.error('Fee nagging job failed', { err: error });
    return { skipped: false, sent: 0, error: error.message };
  }
};

export const runLowAttendanceJob = async (ist = getISTParts()) => {
  cronLog.info('Running low attendance scanner', { date: ist.dateStr });
  try {
    if (!(await acquireCronLease('low_attendance', ist.dateStr))) {
      cronLog.debug('Low attendance scanner already claimed/completed for date', { date: ist.dateStr });
      return { skipped: true, sent: 0 };
    }
    const currentMonthStr = ist.monthStr; // YYYY-MM in IST
    const students = await Student.find({ status: 'Active' });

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

    const userEmails = await batchFetchUserEmails(lowAttendanceStudents.map(item => item.student._id));

    let sent = 0;
    let failed = 0;
    for (const { student, rate } of lowAttendanceStudents) {
      const parentEmail = resolveRecipientEmail(student, userEmails);
      if (!parentEmail) {
        cronLog.warn('Attendance alert skipped: no email', { student: student.name });
        continue;
      }

      const mailOptions = {
        from: buildMailFrom('EduStride Academic Office'),
        to: parentEmail,
        subject: `Alert: Low Attendance Notice - ${student.name}`,
        text: `Dear ${student.parent_name},\n\nWe are writing to inform you that your ward, ${student.name} (Class ${student.class_level}, Roll No ${student.roll_number}), has a running attendance rate of ${rate.toFixed(1)}% for this month. This is below the required 75% threshold.\n\nPlease ensure they attend regular sessions. You can monitor daily attendance details on the student portal at edustride.in. Feel free to contact the class teacher if you have any queries.\n\nBest regards,\nAcademic Coordinator`
      };

      try {
        await sendEmail(mailOptions);
        sent++;
        cronLog.debug('Attendance alert sent', { student: student.name, to: parentEmail, rate: `${rate.toFixed(1)}%` });
      } catch (mailErr) {
        failed++;
        cronLog.error('Attendance alert send failed', { student: student.name, to: parentEmail, err: mailErr });
      }
    }
    if (failed > 0 && sent === 0) {
      await releaseCronLease('low_attendance', ist.dateStr).catch(() => {});
      cronLog.warn('Low attendance scanner had 100% send failures — lease released for retry', { date: ist.dateStr, failed });
      return { skipped: false, sent, failed, retryable: true };
    }
    await completeCronLease('low_attendance', ist.dateStr).catch(() => {});
    cronLog.info('Low attendance scanner completed', { date: ist.dateStr, sent, failed });
    return { skipped: false, sent, failed };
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
