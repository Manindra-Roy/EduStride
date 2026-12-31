import express from 'express';
import crypto from 'crypto';
import FeeLedger from '../models/FeeLedger.js';
import Student from '../models/Student.js';
import { protect, authorize, requireInstitution } from '../middleware/auth.js';
import {
  getCampusBillingMode,
  resolveEffectiveBillingMode,
  evaluateStudentCurrentFeeStatus,
  classifyLedgerMonthBillingState
} from '../services/billingService.js';
import { getISTParts } from '../services/attendanceSync.js';
import { createLogger } from '../utils/logger.js';

const feeLog = createLogger('FEES');

const router = express.Router();

const ALLOWED_FEE_STATUSES = ['Paid', 'Unpaid', 'Partial/Pending'];
const WEBHOOK_REPLAY_WINDOW_MS = 5 * 60 * 1000;

const generateReceiptId = (prefix = 'REC') =>
  `${prefix}-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

const verifyWebhookSignature = (rawBody, providedSig, secret) => {
  if (!providedSig || typeof providedSig !== 'string' || !secret) return false;
  const cleanedSig = providedSig.trim().replace(/^sha256=/i, '');
  const expected = crypto
    .createHmac('sha256', secret)
    .update(rawBody)
    .digest('hex');

  const bufProvided = Buffer.from(cleanedSig, 'utf8');
  const bufExpected = Buffer.from(expected, 'utf8');
  if (bufProvided.length !== bufExpected.length || bufExpected.length === 0) {
    return false;
  }
  return crypto.timingSafeEqual(bufProvided, bufExpected);
};

router.get('/stats', protect, requireInstitution, authorize('SuperAdmin'), async (req, res, next) => {
  try {
    const ist = getISTParts();
    const [ledgers, activeStudents, campusBillingMode] = await Promise.all([
      FeeLedger.find({ institution: req.institutionId })
        .select('student_id year months arrears_balance arrears_paid arrears_status')
        .populate('student_id', 'status is_free_tier monthly_fee fee_billing_mode joining_date current_session_start')
        .lean(),
      Student.find({ institution: req.institutionId, status: 'Active' })
        .select('is_free_tier monthly_fee fee_billing_mode')
        .lean(),
      getCampusBillingMode(req.institutionId)
    ]);
    let totalExpectedRevenue = activeStudents.reduce((sum, s) => sum + ((s.is_free_tier ? 0 : (s.monthly_fee || 0)) * 12), 0);

    let prepaidStudentsCount = 0;
    let postpaidStudentsCount = 0;
    for (const s of activeStudents) {
      if (s.is_free_tier) continue;
      if (resolveEffectiveBillingMode(s, campusBillingMode) === 'postpaid') {
        postpaidStudentsCount++;
      } else {
        prepaidStudentsCount++;
      }
    }

    let actualCollectedRevenue = 0;
    let paidMonthsCount = 0;
    let unpaidMonthsCount = 0;
    let partialMonthsCount = 0;
    let notDueMonthsCount = 0;
    let totalArrearsDue = 0;
    let dueNowCount = 0;
    let notDueYetCount = 0;

    ledgers.forEach(ledger => {
      if (ledger.student_id && ledger.student_id.status === 'Active') {
        if (ledger.arrears_status === 'Pending' || ledger.arrears_status === 'Cleared') {
          const arrearTotal = Number(ledger.arrears_balance) || 0;
          const arrearPaid = Number(ledger.arrears_paid) || 0;
          totalExpectedRevenue += arrearTotal;
          actualCollectedRevenue += arrearPaid;
          if (ledger.arrears_status === 'Pending') {
            totalArrearsDue += Math.max(0, arrearTotal - arrearPaid);
          }
        }

        if (ledger.student_id.is_free_tier) return;

        const effMode = resolveEffectiveBillingMode(ledger.student_id, campusBillingMode);
        const evalRes = evaluateStudentCurrentFeeStatus(ledger.student_id, ledger, campusBillingMode, ist);
        if (!evalRes.isBillableNow) {
          notDueYetCount++;
        } else if (evalRes.feeStatus === 'Unpaid' || evalRes.feeStatus === 'Partial/Pending') {
          dueNowCount++;
        }

        (ledger.months || []).forEach(m => {
          actualCollectedRevenue += m.amount_paid || 0;
          const mState = classifyLedgerMonthBillingState(m.month_name, m, effMode, ledger.year, ledger.student_id, ist);
          if (mState === 'Paid') paidMonthsCount++;
          else if (mState === 'Partial/Pending') partialMonthsCount++;
          else if (mState === 'Running' || mState === 'Upcoming' || mState === 'Not Applicable') notDueMonthsCount++;
          else unpaidMonthsCount++;
        });
      }
    });

    const outstandingBalance = Math.max(0, totalExpectedRevenue - actualCollectedRevenue);

    res.json({
      success: true,
      data: {
        totalExpectedRevenue,
        actualCollectedRevenue,
        outstandingBalance,
        totalArrearsDue,
        campusBillingMode,
        prepaidStudentsCount,
        postpaidStudentsCount,
        dueNowCount,
        notDueYetCount,
        breakdown: {
          paid_months: paidMonthsCount,
          unpaid_months: unpaidMonthsCount,
          partial_months: partialMonthsCount,
          not_due_months: notDueMonthsCount,
          arrears_due: totalArrearsDue
        }
      }
    });
  } catch (error) {
    next(error);
  }
});

// @desc    Get ledger by student ID
// @route   GET /api/fees/ledger/:student_id
// @access  Private
router.get('/ledger/:student_id', protect, requireInstitution, async (req, res, next) => {
  try {
    if (req.user.role === 'Student' && req.user.studentProfile?.toString() !== req.params.student_id) {
      res.status(403);
      throw new Error('Not authorized to access other student fee records');
    }

    const [ledger, campusBillingMode] = await Promise.all([
      FeeLedger.findOne({ institution: req.institutionId, student_id: req.params.student_id }).populate('student_id'),
      getCampusBillingMode(req.institutionId)
    ]);
    if (!ledger) {
      res.status(404);
      throw new Error('Fee ledger not found for this student');
    }

    const evalRes = evaluateStudentCurrentFeeStatus(ledger.student_id, ledger, campusBillingMode);

    res.json({
      success: true,
      data: ledger,
      billing_meta: {
        campus_billing_mode: campusBillingMode,
        student_billing_mode: ledger.student_id?.fee_billing_mode || 'inherit',
        effective_billing_mode: evalRes.effectiveBillingMode,
        active_billing_month: evalRes.activeBillingMonth,
        active_billing_year: evalRes.activeBillingYear,
        fee_status: evalRes.feeStatus
      }
    });
  } catch (error) {
    next(error);
  }
});

// @desc    Manual payment override/update (atomic per-month update — zero cross-month overwrite race)
// @route   PUT /api/fees/manual
// @access  Private (SuperAdmin/Teacher)
router.put('/manual', protect, requireInstitution, authorize('SuperAdmin', 'Teacher'), async (req, res, next) => {
  try {
    const { student_id, month_name, status, amount_paid, transaction_method, receipt_id } = req.body || {};

    if (typeof student_id !== 'string' || typeof month_name !== 'string' || typeof status !== 'string') {
      res.status(400);
      throw new Error('Please provide valid student_id, month_name, and status');
    }

    if (!ALLOWED_FEE_STATUSES.includes(status)) {
      res.status(400);
      throw new Error('Invalid fee status');
    }

    const existingLedger = await FeeLedger.findOne(
      { institution: req.institutionId, student_id },
      { months: { $elemMatch: { month_name } } }
    ).lean();
    if (!existingLedger) {
      res.status(404);
      throw new Error('Ledger not found');
    }

    const existingMonth = Array.isArray(existingLedger.months) ? existingLedger.months[0] : null;
    if (!existingMonth) {
      res.status(400);
      throw new Error('Invalid month name');
    }

    let updateFields;
    if (status === 'Unpaid') {
      updateFields = {
        'months.$.status': 'Unpaid',
        'months.$.payment_date': null,
        'months.$.amount_paid': 0,
        'months.$.receipt_id': null,
        'months.$.transaction_method': null,
        'months.$.transactions': []
      };
    } else {
      const parsedAmount = amount_paid === undefined || amount_paid === null || amount_paid === ''
        ? 0
        : Number(amount_paid);
      if (!Number.isFinite(parsedAmount) || parsedAmount < 0) {
        res.status(400);
        throw new Error('amount_paid must be a non-negative finite number');
      }

      const paymentDate = status === 'Paid'
        ? new Date()
        : (parsedAmount > 0 ? new Date() : null);

      updateFields = {
        'months.$.status': status,
        'months.$.amount_paid': parsedAmount,
        'months.$.payment_date': paymentDate,
        'months.$.receipt_id': receipt_id ? String(receipt_id).trim() : (existingMonth.receipt_id || generateReceiptId('REC')),
        'months.$.transaction_method': transaction_method ? String(transaction_method).trim() : (existingMonth.transaction_method || 'Manual Cash/Bank')
      };
    }

    const populatedLedger = await FeeLedger.findOneAndUpdate(
      { institution: req.institutionId, student_id, 'months.month_name': month_name },
      { $set: updateFields },
      { new: true }
    ).populate('student_id');

    feeLog.info('Manual fee update', {
      studentId: student_id,
      month: month_name,
      status,
      amount: status === 'Unpaid' ? 0 : updateFields['months.$.amount_paid'],
      by: req.user?.email
    });

    res.json({ success: true, data: populatedLedger });
  } catch (error) {
    next(error);
  }
});

// @desc    Pay, adjust, or waive carried-forward prior-session arrears
// @route   PUT /api/fees/arrears
// @access  Private (SuperAdmin/Teacher)
router.put('/arrears', protect, requireInstitution, authorize('SuperAdmin', 'Teacher'), async (req, res, next) => {
  try {
    const { student_id, action = 'pay', amount, transaction_method, receipt_id } = req.body || {};

    if (typeof student_id !== 'string' || !student_id.trim()) {
      res.status(400);
      throw new Error('Valid student_id is required');
    }

    if (!['pay', 'waive', 'adjust'].includes(action)) {
      res.status(400);
      throw new Error('action must be one of: pay, waive, adjust');
    }

    let updatedLedger = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      const ledger = await FeeLedger.findOne({ institution: req.institutionId, student_id: student_id.trim() });
      if (!ledger) {
        res.status(404);
        throw new Error('Fee ledger not found for this student');
      }

      const patch = {};
      if (action === 'waive') {
        patch.arrears_status = 'Waived';
        patch.arrears_balance = 0;
        patch.arrears_paid = 0;
        patch.arrears_payment_date = new Date();
        patch.arrears_transaction_method = 'Waived by Admin';
      } else if (action === 'adjust') {
        const parsedAmount = Number(amount);
        if (!Number.isFinite(parsedAmount) || parsedAmount < 0) {
          res.status(400);
          throw new Error('amount must be a non-negative finite number');
        }
        patch.arrears_balance = parsedAmount;
        const alreadyPaid = Number(ledger.arrears_paid) || 0;
        if (parsedAmount === 0) {
          patch.arrears_status = 'None';
          patch.arrears_paid = 0;
        } else {
          patch.arrears_status = alreadyPaid >= parsedAmount ? 'Cleared' : 'Pending';
        }
      } else {
        const currentBalance = Number(ledger.arrears_balance) || 0;
        const currentPaid = Number(ledger.arrears_paid) || 0;
        const remaining = Math.max(0, currentBalance - currentPaid);
        if (ledger.arrears_status !== 'Pending' || remaining <= 0) {
          res.status(400);
          throw new Error('No pending arrears balance to pay');
        }
        const parsedAmount = amount === undefined || amount === null || amount === ''
          ? remaining
          : Number(amount);

        if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
          res.status(400);
          throw new Error('Payment amount must be a positive finite number');
        }

        const nextPaid = Math.min(currentBalance, currentPaid + parsedAmount);
        patch.arrears_paid = nextPaid;
        patch.arrears_status = nextPaid >= currentBalance ? 'Cleared' : 'Pending';
        patch.arrears_payment_date = new Date();
        patch.arrears_receipt_id = receipt_id ? String(receipt_id).trim() : (ledger.arrears_receipt_id || generateReceiptId('ARR'));
        patch.arrears_transaction_method = transaction_method ? String(transaction_method).trim() : (ledger.arrears_transaction_method || 'Manual Cash/Bank');
      }

      updatedLedger = await FeeLedger.findOneAndUpdate(
        {
          _id: ledger._id,
          institution: req.institutionId,
          arrears_status: ledger.arrears_status,
          arrears_balance: ledger.arrears_balance,
          arrears_paid: ledger.arrears_paid
        },
        { $set: patch },
        { new: true }
      );
      if (updatedLedger) break;
    }

    if (!updatedLedger) {
      res.status(409);
      throw new Error('Concurrent arrears update detected. Please retry.');
    }

    feeLog.info('Arrears updated', {
      studentId: student_id.trim(),
      action,
      balance: updatedLedger.arrears_balance,
      paid: updatedLedger.arrears_paid,
      status: updatedLedger.arrears_status,
      by: req.user?.email
    });
    const populatedLedger = await FeeLedger.findById(updatedLedger._id).populate('student_id');
    res.json({ success: true, data: populatedLedger });
  } catch (error) {
    next(error);
  }
});

// @desc    Webhook receiver for external payment gateways (HMAC-SHA256 + atomic idempotency + amount validation)
// @route   POST /api/fees/webhook
// @access  Signed Webhook
router.post('/webhook', async (req, res, next) => {
  try {
    const webhookSecret = process.env.PAYMENT_WEBHOOK_SECRET;
    if (!webhookSecret || !webhookSecret.trim()) {
      return res.status(503).json({
        success: false,
        message: 'Payment webhook endpoint is disabled because PAYMENT_WEBHOOK_SECRET is not configured'
      });
    }

    const providedSignature = req.headers['x-webhook-signature'] || req.headers['x-razorpay-signature'];
    const rawPayload = req.rawBody || Buffer.from(JSON.stringify(req.body || {}), 'utf8');
    const secret = webhookSecret.trim();

    // Replay-window check (mandatory in production, validated whenever provided)
    const headerTs = req.headers['x-webhook-timestamp'];
    const bodyTs = req.body?.timestamp;
    const hasHeaderTs = headerTs !== undefined && headerTs !== null && String(headerTs).trim() !== '';
    const hasBodyTs = bodyTs !== undefined && bodyTs !== null && String(bodyTs).trim() !== '';
    const rawTs = hasHeaderTs ? headerTs : bodyTs;
    const hasTs = hasHeaderTs || hasBodyTs;

    if (!hasTs && process.env.NODE_ENV === 'production') {
      return res.status(400).json({ success: false, message: 'Missing required x-webhook-timestamp header' });
    }

    // Bind x-webhook-timestamp into the HMAC check so unsigned header swaps cannot bypass replay protection
    let sigValid = false;
    if (hasHeaderTs) {
      const signedWithTs = Buffer.from(`${String(headerTs).trim()}.${rawPayload.toString('utf8')}`, 'utf8');
      sigValid = verifyWebhookSignature(signedWithTs, providedSignature, secret);
      if (!sigValid && hasBodyTs && String(bodyTs).trim() === String(headerTs).trim()) {
        sigValid = verifyWebhookSignature(rawPayload, providedSignature, secret);
      }
    } else {
      sigValid = verifyWebhookSignature(rawPayload, providedSignature, secret);
    }

    if (!sigValid) {
      feeLog.warn('Webhook rejected: invalid signature', { ip: req.ip, reqId: req.requestId });
      return res.status(401).json({ success: false, message: 'Invalid webhook signature' });
    }

    if (hasTs) {
      const numericTs = Number(rawTs);
      const tsMs = numericTs > 1e12 ? numericTs : numericTs * 1000;
      if (!Number.isFinite(tsMs) || Math.abs(Date.now() - tsMs) > WEBHOOK_REPLAY_WINDOW_MS) {
        return res.status(400).json({ success: false, message: 'Webhook timestamp expired or outside allowed window' });
      }
    }

    const { student_id, month_name, amount, payment_method, receipt_id } = req.body || {};

    const parsedAmount = Number(amount);
    const cleanReceiptId = typeof receipt_id === 'string' ? receipt_id.trim() : '';
    if (
      typeof student_id !== 'string' ||
      typeof month_name !== 'string' ||
      !cleanReceiptId ||
      !Number.isFinite(parsedAmount) ||
      parsedAmount <= 0
    ) {
      return res.status(400).json({
        success: false,
        message: 'Invalid payment hook payload (student_id, month_name, receipt_id, and positive amount are required)'
      });
    }

    const student = await Student.findById(student_id).select('institution monthly_fee is_free_tier').lean();
    if (!student || !student.institution) {
      return res.status(404).json({ success: false, message: 'Student ledger not found' });
    }
    const ledger = await FeeLedger.findOne({ institution: student.institution, student_id }).lean();
    if (!ledger) {
      return res.status(404).json({ success: false, message: 'Student ledger not found' });
    }

    const hasReceipt = (m) =>
      m.receipt_id === cleanReceiptId ||
      (Array.isArray(m.transactions) && m.transactions.some(t => t.receipt_id === cleanReceiptId));

    const existingReceipt = (ledger.months || []).find(hasReceipt);
    if (existingReceipt) {
      feeLog.info('Webhook duplicate skipped', { studentId: student_id, month: month_name, receiptId: cleanReceiptId });
      return res.status(200).json({
        success: true,
        duplicate: true,
        message: `Webhook receipt ${cleanReceiptId} was already processed`,
        data: existingReceipt
      });
    }

    const monthObj = (ledger.months || []).find(m => m.month_name === month_name);
    if (!monthObj) {
      return res.status(400).json({ success: false, message: 'Invalid month in webhook payload' });
    }

    const now = new Date();
    const methodLabel = payment_method ? String(payment_method).trim() : 'Online Gateway';

    // Atomic $inc + $push with arrayFilters prevents positional-$ misbinding, lost updates, AND duplicate retry double-credits
    const updatedLedger = await FeeLedger.findOneAndUpdate(
      {
        institution: student.institution,
        student_id,
        months: { $elemMatch: { month_name } },
        'months.receipt_id': { $ne: cleanReceiptId },
        'months.transactions.receipt_id': { $ne: cleanReceiptId }
      },
      {
        $inc: { 'months.$[m].amount_paid': parsedAmount },
        $set: {
          'months.$[m].payment_date': now,
          'months.$[m].receipt_id': cleanReceiptId,
          'months.$[m].transaction_method': methodLabel
        },
        $push: {
          'months.$[m].transactions': {
            receipt_id: cleanReceiptId,
            amount: parsedAmount,
            payment_date: now,
            transaction_method: methodLabel
          }
        }
      },
      {
        new: true,
        arrayFilters: [{ 'm.month_name': month_name }]
      }
    ).lean();

    if (!updatedLedger) {
      const latest = await FeeLedger.findOne({ institution: student.institution, student_id }).lean();
      const dup = (latest?.months || []).find(hasReceipt);
      return res.status(200).json({
        success: true,
        duplicate: true,
        message: `Webhook receipt ${cleanReceiptId} was already processed`,
        data: dup || null
      });
    }

    let updatedMonth = (updatedLedger.months || []).find(m => m.month_name === month_name);
    const expectedMonthlyFee = student.is_free_tier ? 0 : (Number(student.monthly_fee) || 0);
    const computedStatus = (expectedMonthlyFee <= 0 || (Number(updatedMonth?.amount_paid) || 0) >= expectedMonthlyFee)
      ? 'Paid'
      : 'Partial/Pending';

    if (updatedMonth && updatedMonth.status !== computedStatus) {
      const statusElemMatch = computedStatus === 'Paid'
        ? (expectedMonthlyFee <= 0 ? { month_name } : { month_name, amount_paid: { $gte: expectedMonthlyFee } })
        : { month_name, amount_paid: { $lt: expectedMonthlyFee }, status: { $ne: 'Paid' } };

      const statusUpdated = await FeeLedger.findOneAndUpdate(
        { institution: student.institution, student_id, months: { $elemMatch: statusElemMatch } },
        { $set: { 'months.$[m].status': computedStatus } },
        {
          new: true,
          arrayFilters: [{ 'm.month_name': month_name }]
        }
      ).lean();
      updatedMonth = (statusUpdated?.months || []).find(m => m.month_name === month_name) || updatedMonth;
    }

    feeLog.info('Webhook payment processed', {
      studentId: student_id,
      month: month_name,
      amount: parsedAmount,
      receiptId: cleanReceiptId,
      status: updatedMonth?.status
    });

    res.status(200).json({
      success: true,
      message: `Webhook transaction processed successfully for student ID ${student_id}, Month: ${month_name}`,
      data: updatedMonth
    });
  } catch (error) {
    next(error);
  }
});

export default router;
