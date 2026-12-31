import express from 'express';
import crypto from 'crypto';
import os from 'os';
import mongoose from 'mongoose';
import { sendEmail, verifyMailConfig, buildMailFrom } from '../services/mailService.js';
import { getISTParts } from '../services/attendanceSync.js';
import { runScheduledCatchUp } from '../services/cron.js';
import { escapeHtml } from '../utils/html.js';
import { protect, authorize, requireInstitution } from '../middleware/auth.js';
import { getCampusBillingMode, evaluateStudentCurrentFeeStatus } from '../services/billingService.js';
import Student from '../models/Student.js';
import User from '../models/User.js';
import FeeLedger from '../models/FeeLedger.js';
import Subject from '../models/Subject.js';
import ClassLevel from '../models/ClassLevel.js';
import { emitToInstitutionRoom } from '../config/socket.js';
import { createLogger } from '../utils/logger.js';

const mailLog = createLogger('MAIL');

const router = express.Router();

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

const batchFetchUserEmails = async (studentIds, institutionId) => {
  const map = new Map();
  if (!studentIds || studentIds.length === 0) return map;
  const users = await User.find({ institution: institutionId, studentProfile: { $in: studentIds } })
    .select('studentProfile email')
    .lean();
  for (const u of users) {
    if (u.studentProfile && u.email) {
      map.set(String(u.studentProfile), u.email);
    }
  }
  return map;
};

const resolveRecipientEmail = (student, userEmailMap) => {
  if (student.parent_email && student.parent_email.includes('@')) {
    return student.parent_email.trim();
  }
  const linked = userEmailMap.get(String(student._id));
  if (linked && linked.includes('@')) {
    return linked.trim();
  }
  return null;
};

const runWithConcurrency = async (items, limit, worker) => {
  const results = new Array(items.length);
  let nextIdx = 0;
  const runner = async () => {
    while (nextIdx < items.length) {
      const idx = nextIdx++;
      results[idx] = await worker(items[idx], idx);
    }
  };
  const workers = Array.from({ length: Math.min(limit, items.length) }, () => runner());
  await Promise.all(workers);
  return results;
};

// @desc    Get core system metrics and connection status
// @route   GET /api/automations/status
// @access  Private (SuperAdmin only)
router.get('/status', protect, requireInstitution, authorize('SuperAdmin'), async (req, res, next) => {
  try {
    const dbStatus = mongoose.connection.readyState === 1 ? 'Operational (Connected)' : 'Disconnected';
    const [studentCount, ledgerCount, subjectCount, classCount, mailerStatus] = await Promise.all([
      Student.countDocuments({ institution: req.institutionId }),
      FeeLedger.countDocuments({ institution: req.institutionId }),
      Subject.countDocuments({ institution: req.institutionId }),
      ClassLevel.countDocuments({ institution: req.institutionId }),
      verifyMailConfig()
    ]);

    const memory = {
      free: (os.freemem() / 1024 / 1024 / 1024).toFixed(2) + ' GB',
      total: (os.totalmem() / 1024 / 1024 / 1024).toFixed(2) + ' GB',
      usage: ((1 - os.freemem() / os.totalmem()) * 100).toFixed(1) + '%'
    };

    res.json({
      success: true,
      data: {
        dbStatus,
        studentCount,
        ledgerCount,
        subjectCount,
        classCount,
        mailerStatus,
        memory,
        platform: os.platform(),
        nodeVersion: process.version,
        uptime: (process.uptime() / 60).toFixed(1) + ' min'
      }
    });
  } catch (error) {
    next(error);
  }
});

// @desc    Manually trigger Tuition Fee Reminder Nagging email alert
// @route   POST /api/automations/trigger-fee-nag
// @access  Private (SuperAdmin only)
router.post('/trigger-fee-nag', protect, requireInstitution, authorize('SuperAdmin'), async (req, res, next) => {
  try {
    const instName = req.institution?.name || 'EduStride';
    const ist = getISTParts();
    const [campusBillingMode, activeStudents] = await Promise.all([
      getCampusBillingMode(req.institutionId),
      Student.find({ institution: req.institutionId, status: 'Active', is_free_tier: { $ne: true } }).lean()
    ]);

    const activeIds = activeStudents.map(s => s._id);
    const [ledgers, userEmails] = await Promise.all([
      activeIds.length > 0 ? FeeLedger.find({ institution: req.institutionId, student_id: { $in: activeIds } }).lean() : [],
      batchFetchUserEmails(activeIds, req.institutionId)
    ]);
    const ledgerByStudentId = new Map(ledgers.map(l => [String(l.student_id), l]));

    const dueItems = [];
    for (const student of activeStudents) {
      const ledger = ledgerByStudentId.get(String(student._id)) || null;
      if (!ledger) continue;
      const feeEval = evaluateStudentCurrentFeeStatus(student, ledger, campusBillingMode, ist);
      if (feeEval.isBillableNow && ['Unpaid', 'Partial/Pending'].includes(feeEval.feeStatus)) {
        dueItems.push({ student, feeEval });
      }
    }

    let sentCount = 0;
    let skippedCount = 0;
    let failedCount = 0;
    await runWithConcurrency(dueItems, 5, async ({ student, feeEval }) => {
      const parentEmail = resolveRecipientEmail(student, userEmails);
      if (!parentEmail) {
        skippedCount++;
        mailLog.warn('Fee nag skipped: no email', { student: student.name });
        return;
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
        sentCount++;
      } catch (mailErr) {
        failedCount++;
        mailLog.error('Fee nag send failed', { student: student.name, to: parentEmail, err: mailErr });
      }
    });

    mailLog.info('Fee nag dispatch complete', { sent: sentCount, skipped: skippedCount, failed: failedCount, total: dueItems.length });

    res.json({
      success: true,
      message: `Tuition Fee Nagging executed successfully. Emailed ${sentCount} parents.`
    });
  } catch (error) {
    next(error);
  }
});

// @desc    Manually trigger Weekly Low Attendance Warnings scanner
// @route   POST /api/automations/trigger-attendance-alert
// @access  Private (SuperAdmin only)
router.post('/trigger-attendance-alert', protect, requireInstitution, authorize('SuperAdmin'), async (req, res, next) => {
  try {
    const instName = req.institution?.name || 'EduStride';
    const currentMonthStr = getISTParts().monthStr;
    const students = await Student.find({ institution: req.institutionId, status: 'Active' });

    const flagged = [];
    for (const student of students) {
      const monthlyAttendance = student.attendance_history.find(h => h.month === currentMonthStr);
      if (monthlyAttendance && monthlyAttendance.total_classes > 0) {
        const rate = (monthlyAttendance.attended / monthlyAttendance.total_classes) * 100;
        if (rate < 75) {
          flagged.push({ student, rate });
        }
      }
    }

    const userEmails = await batchFetchUserEmails(flagged.map(item => item.student._id), req.institutionId);

    let sentCount = 0;
    let skippedCount = 0;
    let failedCount = 0;
    await runWithConcurrency(flagged, 5, async ({ student, rate }) => {
      const parentEmail = resolveRecipientEmail(student, userEmails);
      if (!parentEmail) {
        skippedCount++;
        mailLog.warn('Attendance alert skipped: no email', { student: student.name });
        return;
      }

      const mailOptions = {
        from: buildMailFrom(`${instName} Academic Office`),
        to: parentEmail,
        subject: `Alert: Low Attendance Notice - ${student.name}`,
        text: `Dear ${student.parent_name},\n\nWe are writing to inform you that your ward, ${student.name} (Class ${student.class_level}, Roll No ${student.roll_number}), has a running attendance rate of ${rate.toFixed(1)}% for this month. This is below the required 75% threshold.\n\nPlease ensure they attend regular sessions. You can monitor daily attendance details on the student portal at edustride.in. Feel free to contact the class teacher if you have any queries.\n\nBest regards,\n${instName} Academic Office`
      };

      try {
        await sendEmail(mailOptions);
        sentCount++;
      } catch (mailErr) {
        failedCount++;
        mailLog.error('Attendance alert send failed', { student: student.name, to: parentEmail, err: mailErr });
      }
    });

    mailLog.info('Attendance alert dispatch complete', { sent: sentCount, skipped: skippedCount, failed: failedCount, total: flagged.length });

    res.json({
      success: true,
      message: `Low Attendance Warnings executed successfully. Warned ${sentCount} guardians.`
    });
  } catch (error) {
    next(error);
  }
});

// @desc    Manually trigger Monthly Student Progress Report mail and whatsapp dispatch
// @route   POST /api/automations/trigger-progress-report
// @access  Private (SuperAdmin only)
router.post('/trigger-progress-report', protect, requireInstitution, authorize('SuperAdmin'), async (req, res, next) => {
  try {
    const instName = req.institution?.name || 'EduStride';
    const { target, class_level, student_id } = req.body || {};

    const ist = getISTParts();
    const currentYear = Number(ist.dateStr.slice(0, 4));
    const currentMonthName = MONTH_NAMES[Number(ist.dateStr.slice(5, 7)) - 1];
    const currentMonthStr = ist.monthStr;

    let recipients = [];
    if (target === 'class') {
      if (typeof class_level !== 'string' || !class_level.trim()) {
        res.status(400);
        throw new Error('Please specify a valid class_level');
      }
      recipients = await Student.find({ institution: req.institutionId, class_level: class_level.trim().toUpperCase(), status: 'Active' });
    } else if (target === 'student') {
      if (typeof student_id !== 'string' || !student_id.trim()) {
        res.status(400);
        throw new Error('Please specify a valid student_id');
      }
      const student = await Student.findOne({ _id: student_id, institution: req.institutionId });
      if (!student) {
        res.status(404);
        throw new Error('Student not found');
      }
      recipients = [student];
    } else {
      recipients = await Student.find({ institution: req.institutionId, status: 'Active' });
    }

    const userEmails = await batchFetchUserEmails(recipients.map(s => s._id), req.institutionId);

    const logs = [];
    let sentCount = 0;
    let skippedCount = 0;
    let failedCount = 0;

    await runWithConcurrency(recipients, 5, async (student) => {
      // 1. Calculate Monthly Attendance Rate
      const monthlyAttendance = student.attendance_history.find(h => h.month === currentMonthStr) || { total_classes: 0, attended: 0 };
      const totalClasses = monthlyAttendance.total_classes;
      const attended = monthlyAttendance.attended;
      const attendanceRate = totalClasses > 0 ? Math.round((attended / totalClasses) * 100) : 100;
      const attendanceColor = attendanceRate >= 75 ? '#10b981' : attendanceRate >= 50 ? '#f59e0b' : '#f43f5e';

      // 2. Compile academic exam scores (guarding total_marks > 0)
      const recentScores = student.test_scores || [];
      const validScores = recentScores.filter(s => Number(s.total_marks) > 0);
      const testCount = recentScores.length;
      const averagePercentage = validScores.length > 0
        ? Math.round(validScores.reduce((sum, s) => sum + ((s.marks_obtained / s.total_marks) * 100), 0) / validScores.length)
        : 0;

      // 3. Construct HTML-escaped scores table
      let scoresTableRows = '';
      if (recentScores.length > 0) {
        scoresTableRows = recentScores.map(score => {
          const percentage = Number(score.total_marks) > 0
            ? Math.round((score.marks_obtained / score.total_marks) * 100)
            : 0;
          const parsedScoreDate = score.date ? new Date(score.date) : null;
          const formattedDate = parsedScoreDate && !isNaN(parsedScoreDate.getTime())
            ? new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata' }).format(parsedScoreDate)
            : 'N/A';
          return `
            <tr style="border-bottom: 1px solid #edf2f7;">
              <td style="padding: 10px 5px; font-weight: bold; font-family: sans-serif;">${escapeHtml(score.test_name)}</td>
              <td style="padding: 10px 5px; color: #4a5568; font-family: sans-serif;">${escapeHtml(score.subject)}</td>
              <td style="padding: 10px 5px; font-size: 11px; color: #a0aec0; font-family: sans-serif;">${escapeHtml(formattedDate)}</td>
              <td style="padding: 10px 5px; text-align: right; font-weight: bold; font-family: sans-serif;">${score.marks_obtained} / ${score.total_marks}</td>
              <td style="padding: 10px 5px; text-align: right; color: #4f46e5; font-weight: bold; font-family: sans-serif;">${percentage}%</td>
            </tr>
          `;
        }).join('');
      } else {
        scoresTableRows = `
          <tr>
            <td colspan="5" style="padding: 20px; text-align: center; color: #a0aec0; font-style: italic; font-family: sans-serif;">No exam scores logged in this period.</td>
          </tr>
        `;
      }

      const scoresTable = `
        <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
          <thead>
            <tr style="border-bottom: 2px solid #edf2f7; text-align: left; color: #718096; font-size: 11px; text-transform: uppercase; font-family: sans-serif;">
              <th style="padding: 8px 5px;">Test Name</th>
              <th style="padding: 8px 5px;">Subject</th>
              <th style="padding: 8px 5px;">Date</th>
              <th style="padding: 8px 5px; text-align: right;">Marks</th>
              <th style="padding: 8px 5px; text-align: right;">%</th>
            </tr>
          </thead>
          <tbody>
            ${scoresTableRows}
          </tbody>
        </table>
      `;

      // 4. Resolve parent email (prioritizing parent_email over linked User email)
      const parentEmail = resolveRecipientEmail(student, userEmails);

      const safeParentName = escapeHtml(student.parent_name);
      const safeStudentName = escapeHtml(student.name);
      const safeClassLevel = escapeHtml(student.class_level);
      const safeRollNumber = escapeHtml(student.roll_number);

      let emailSent = false;
      if (parentEmail) {
        const mailOptions = {
          from: buildMailFrom(`${instName} Academic Office`),
          to: parentEmail,
          subject: `Monthly Progress Report: ${student.name} - ${currentMonthName} ${currentYear}`,
          html: `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 12px; background-color: #ffffff; color: #1a202c;">
              <div style="text-align: center; border-bottom: 2px solid #6366f1; padding-bottom: 15px; margin-bottom: 20px;">
                <h2 style="color: #4f46e5; margin: 0; font-size: 22px;">${escapeHtml(instName)} Student Progress Report</h2>
                <p style="color: #718096; margin: 5px 0 0 0; font-size: 14px;">Report Period: ${currentMonthName} ${currentYear}</p>
              </div>
              
              <p>Dear <strong>${safeParentName}</strong>,</p>
              <p>Please find below the monthly academic progress and attendance status report for your ward, <strong>${safeStudentName}</strong> (Class ${safeClassLevel}, Roll No ${safeRollNumber}), for the month of <strong>${currentMonthName}</strong>.</p>
              
              <div style="background-color: #f7fafc; padding: 15px; border-radius: 8px; border-left: 4px solid #4f46e5; margin-bottom: 20px;">
                <h3 style="margin-top: 0; color: #2d3748; font-size: 16px;">Student Summary</h3>
                <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
                  <tr>
                    <td style="padding: 4px 0; color: #718096; width: 35%;">Class Level:</td>
                    <td style="padding: 4px 0; font-weight: bold;">Class ${safeClassLevel}</td>
                  </tr>
                  <tr>
                    <td style="padding: 4px 0; color: #718096;">Roll Number:</td>
                    <td style="padding: 4px 0; font-weight: bold;">${safeRollNumber}</td>
                  </tr>
                  <tr>
                    <td style="padding: 4px 0; color: #718096;">Monthly Attendance:</td>
                    <td style="padding: 4px 0; font-weight: bold; color: ${attendanceColor};">${attendanceRate}% (${attended}/${totalClasses} classes)</td>
                  </tr>
                  <tr>
                    <td style="padding: 4px 0; color: #718096;">Tests Logged:</td>
                    <td style="padding: 4px 0; font-weight: bold;">${testCount} tests (Average: ${averagePercentage}%)</td>
                  </tr>
                </table>
              </div>
              
              <div style="margin-bottom: 20px;">
                <h3 style="color: #2d3748; font-size: 16px; border-bottom: 1px solid #edf2f7; padding-bottom: 8px; margin-bottom: 12px;">Academic Evaluation & Exam Scores</h3>
                ${scoresTable}
              </div>
              
              <p style="font-size: 13px; color: #4a5568; line-height: 1.5; margin-top: 20px; margin-bottom: 20px;">
                Please log in to the student portal (<a href="https://edustride.in" style="color: #4f46e5; text-decoration: none; font-weight: bold;">EduStride.in</a>) to view detailed gradebooks and schedules.
              </p>
              
              <div style="font-size: 12px; color: #a0aec0; text-align: center; border-top: 1px solid #edf2f7; padding-top: 15px; margin-top: 30px;">
                This is an automated system dispatch from your school portal (<a href="https://edustride.in" style="color: #4f46e5; text-decoration: none; font-weight: bold;">edustride.in</a>).<br>
                Please do not reply directly to this email. For any queries, contact the academic coordinator.
              </div>
            </div>
          `
        };

        try {
          await sendEmail(mailOptions);
          emailSent = true;
          sentCount++;
        } catch (mailErr) {
          failedCount++;
          mailLog.error('Progress report send failed', { student: student.name, to: parentEmail, err: mailErr });
        }
      } else {
        skippedCount++;
        mailLog.warn('Progress report skipped: no email', { student: student.name });
      }

      // 5. Build WhatsApp quick-send link safely (guarding primary_contact)
      const whatsappText = `📝 *Monthly Progress Report* 📝\n\nDear *${student.parent_name}*,\nHere is the academic progress report for *${student.name}* (Class *${student.class_level}*, Roll *${student.roll_number}*) for *${currentMonthName}*:\n\n📊 *Academic Performance:*\n- Tests Conducted: *${testCount}*\n- Average Score: *${averagePercentage}%*\n\n📅 *Attendance Status:*\n- Attended: *${attended}* / *${totalClasses}* classes (${attendanceRate}%)\n- Compliance: *${attendanceRate >= 75 ? 'Yes' : 'Low Attendance Alert'}*\n\nPlease log in to the student portal to view detailed gradebooks and schedules.\nBest regards,\n*EduStride Academic Center*`;

      const numericPhone = student.primary_contact ? String(student.primary_contact).replace(/\D/g, '') : '';
      const whatsappLink = numericPhone.length >= 10
        ? `https://api.whatsapp.com/send?phone=${numericPhone.startsWith('91') || numericPhone.length > 10 ? numericPhone : '91' + numericPhone}&text=${encodeURIComponent(whatsappText)}`
        : '';

      logs.push({
        studentName: student.name,
        rollNumber: student.roll_number,
        parentName: student.parent_name,
        email: parentEmail,
        emailSent,
        phone: student.primary_contact || '',
        whatsappLink,
        averagePercentage,
        attendanceRate
      });
    });

    mailLog.info('Progress report dispatch complete', { sent: sentCount, skipped: skippedCount, failed: failedCount, total: recipients.length });

    res.json({
      success: true,
      message: `Progress Reports processed successfully. Emailed ${sentCount} of ${recipients.length} recipients.`,
      data: logs
    });
  } catch (error) {
    next(error);
  }
});

// @desc    Send custom announcement email class-wise or student-wise
// @route   POST /api/automations/send-custom-email
// @access  Private (SuperAdmin only)
router.post('/send-custom-email', protect, requireInstitution, authorize('SuperAdmin'), async (req, res, next) => {
  try {
    const instName = req.institution?.name || 'EduStride';
    const { target, class_level, student_id, subject, body } = req.body || {};

    if (typeof subject !== 'string' || !subject.trim() || typeof body !== 'string' || !body.trim()) {
      res.status(400);
      throw new Error('Please provide both subject and body for the email');
    }

    let recipients = [];
    let cleanClassLevel = '';
    const isAllCampus = target === 'all' || (target === 'class' && typeof class_level === 'string' && class_level.trim().toUpperCase() === 'ALL');

    if (isAllCampus) {
      cleanClassLevel = 'ALL';
      recipients = await Student.find({ institution: req.institutionId, status: 'Active', class_level: { $ne: 'GRADUATED' } });
      if (recipients.length === 0) {
        res.status(404);
        throw new Error('No active students found across campus');
      }
    } else if (target === 'class') {
      if (typeof class_level !== 'string' || !class_level.trim()) {
        res.status(400);
        throw new Error('Please specify a valid class_level');
      }
      cleanClassLevel = class_level.trim().toUpperCase();
      const students = await Student.find({ institution: req.institutionId, class_level: cleanClassLevel, status: 'Active' });
      if (students.length === 0) {
        res.status(404);
        throw new Error(`No active students found in Class ${cleanClassLevel}`);
      }
      recipients = students;
    } else if (target === 'student') {
      if (typeof student_id !== 'string' || !student_id.trim()) {
        res.status(400);
        throw new Error('Please specify a valid student_id');
      }
      const student = await Student.findOne({ _id: student_id, institution: req.institutionId });
      if (!student) {
        res.status(404);
        throw new Error('Student not found');
      }
      recipients = [student];
    } else {
      res.status(400);
      throw new Error('Invalid send target. Must be all, class, or student');
    }

    const userEmails = await batchFetchUserEmails(recipients.map(s => s._id), req.institutionId);
    const safeBodyHtml = escapeHtml(body);

    let sentCount = 0;
    let skippedCount = 0;
    let failedCount = 0;
    const sentList = [];

    await runWithConcurrency(recipients, 5, async (student) => {
      const parentEmail = resolveRecipientEmail(student, userEmails);
      if (!parentEmail) {
        skippedCount++;
        mailLog.warn('Custom email skipped: no email', { student: student.name });
        return;
      }

      const safeParentName = escapeHtml(student.parent_name);
      const safeStudentName = escapeHtml(student.name);

      try {
        await sendEmail({
          from: buildMailFrom(`${instName} Admin`),
          to: parentEmail,
          subject: subject.trim(),
          text: `Dear ${student.parent_name},\n\n${body}\n\nBest regards,\n${instName} Administration`,
          html: `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 12px; background-color: #ffffff; color: #1a202c;">
              <div style="text-align: center; border-bottom: 2px solid #6366f1; padding-bottom: 15px; margin-bottom: 20px;">
                <h2 style="color: #4f46e5; margin: 0; font-size: 22px;">${escapeHtml(instName)} Academic Announcement</h2>
              </div>
              
              <p>Dear <strong>${safeParentName}</strong> (Parent of ${safeStudentName}),</p>
              <div style="line-height: 1.6; margin: 20px 0; font-size: 14px; white-space: pre-line; color: #2d3748;">
                ${safeBodyHtml}
              </div>
              
              <p style="font-size: 13px; color: #4a5568; line-height: 1.5; margin-top: 20px; margin-bottom: 20px;">
                Please log in to the student portal (<a href="https://edustride.in" style="color: #4f46e5; text-decoration: none; font-weight: bold;">EduStride.in</a>) to view detailed gradebooks and schedules.
              </p>
              
              <div style="font-size: 11px; color: #a0aec0; text-align: center; border-top: 1px solid #edf2f7; padding-top: 15px; margin-top: 30px;">
                This is a direct administrative communication broadcasted from your school portal (<a href="https://edustride.in" style="color: #4f46e5; text-decoration: none; font-weight: bold;">edustride.in</a>).<br>
                Please do not reply directly to this email. For any queries, contact the administration.
              </div>
            </div>
          `
        });

        sentCount++;
        sentList.push({
          studentName: student.name,
          parentName: student.parent_name,
          email: parentEmail
        });
      } catch (mailErr) {
        failedCount++;
        mailLog.error('Custom email send failed', { student: student.name, to: parentEmail, err: mailErr });
      }
    });

    mailLog.info('Custom email dispatch complete', { target: isAllCampus ? 'all' : target, sent: sentCount, skipped: skippedCount, failed: failedCount, total: recipients.length });

    // Emit real-time notification socket event strictly inside caller's institution
    const noticePayload = {
      subject: subject.trim(),
      body,
      target: isAllCampus ? 'all' : target,
      class_level: isAllCampus ? 'ALL' : (target === 'class' ? cleanClassLevel : 'Personal'),
      timestamp: new Date()
    };
    if (isAllCampus) {
      emitToInstitutionRoom(req.institutionId, 'ALL', 'new_notice', noticePayload);
    } else if (target === 'class' && cleanClassLevel) {
      emitToInstitutionRoom(req.institutionId, cleanClassLevel, 'new_notice', noticePayload);
    } else if (target === 'student' && recipients[0]) {
      emitToInstitutionRoom(req.institutionId, `USER_${recipients[0]._id}`, 'new_notice', noticePayload);
    }

    res.json({
      success: true,
      message: `Custom email sent successfully to ${sentCount} recipient(s).`,
      data: sentList
    });
  } catch (error) {
    next(error);
  }
});

// @desc    External/Render Cron webhook trigger (idempotent via acquireCronLease)
// @route   POST /api/automations/cron-tick
// @access  CRON_SECRET header
router.post('/cron-tick', async (req, res, next) => {
  try {
    const configuredSecret = process.env.CRON_SECRET?.trim();
    if (!configuredSecret) {
      return res.status(503).json({
        success: false,
        message: 'CRON_SECRET is not configured on this server'
      });
    }

    const authHeader = typeof req.headers.authorization === 'string' && req.headers.authorization.startsWith('Bearer ')
      ? req.headers.authorization.slice(7).trim()
      : '';
    const provided = String(req.headers['x-cron-secret'] || authHeader || '').trim();

    const bufA = Buffer.from(provided, 'utf8');
    const bufB = Buffer.from(configuredSecret, 'utf8');
    if (bufA.length !== bufB.length || bufB.length === 0 || !crypto.timingSafeEqual(bufA, bufB)) {
      return res.status(401).json({ success: false, message: 'Invalid cron secret' });
    }

    const data = await runScheduledCatchUp();
    res.json({ success: true, data });
  } catch (error) {
    next(error);
  }
});

export default router;
