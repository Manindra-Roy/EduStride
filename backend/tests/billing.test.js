import test from 'node:test';
import assert from 'node:assert/strict';

import {
  getCampusBillingMode,
  setCampusBillingMode,
  resolveEffectiveBillingMode,
  getBillingContext,
  hasStudentCompletedMonth,
  evaluateStudentCurrentFeeStatus,
  resolveLedgerMonthYear,
  classifyLedgerMonthBillingState
} from '../services/billingService.js';

test('getCampusBillingMode and setCampusBillingMode validate and normalize modes', async () => {
  const defaultMode = await getCampusBillingMode({
    findOne: () => ({ lean: async () => null })
  });
  assert.equal(defaultMode, 'prepaid');

  const postpaidMode = await getCampusBillingMode({
    findOne: () => ({ lean: async () => ({ key: 'fee_billing_mode', value: 'postpaid' }) })
  });
  assert.equal(postpaidMode, 'postpaid');

  let persisted = null;
  const saved = await setCampusBillingMode(' PostPaid ', {
    async findOneAndUpdate(filter, update) {
      persisted = { filter, update };
      return update.$set;
    }
  });
  assert.equal(saved, 'postpaid');
  assert.equal(persisted.update.$set.value, 'postpaid');

  await assert.rejects(
    () => setCampusBillingMode('weekly', { async findOneAndUpdate() {} }),
    err => err.statusCode === 400
  );
});

test('resolveEffectiveBillingMode honors per-student overrides over campus default', () => {
  assert.equal(resolveEffectiveBillingMode({ fee_billing_mode: 'inherit' }, 'postpaid'), 'postpaid');
  assert.equal(resolveEffectiveBillingMode({ fee_billing_mode: 'prepaid' }, 'postpaid'), 'prepaid');
  assert.equal(resolveEffectiveBillingMode({ fee_billing_mode: 'postpaid' }, 'prepaid'), 'postpaid');
  assert.equal(resolveEffectiveBillingMode({}, 'prepaid'), 'prepaid');
});

test('getBillingContext targets current month for prepaid and previous completed month for postpaid including Jan -> Dec wrap', () => {
  const janIst = { dateStr: '2026-01-05' };
  const decIst = { dateStr: '2026-12-15' };

  const preJan = getBillingContext('prepaid', janIst);
  assert.equal(preJan.targetMonthName, 'January');
  assert.equal(preJan.targetYear, 2026);

  const postJan = getBillingContext('postpaid', janIst);
  assert.equal(postJan.targetMonthName, 'December');
  assert.equal(postJan.targetYear, 2025);

  const postDec = getBillingContext('postpaid', decIst);
  assert.equal(postDec.targetMonthName, 'November');
  assert.equal(postDec.targetYear, 2026);
});

test('hasStudentCompletedMonth compares IST enrollment month cleanly', () => {
  const decJoiner = { joining_date: new Date('2026-12-03T10:00:00.000Z') };
  assert.equal(hasStudentCompletedMonth(decJoiner, 2026, 10), false); // Nov (index 10)
  assert.equal(hasStudentCompletedMonth(decJoiner, 2026, 11), true);  // Dec (index 11)

  const novJoiner = { current_session_start: new Date('2026-11-15T00:00:00.000Z') };
  assert.equal(hasStudentCompletedMonth(novJoiner, 2026, 10), true);
});

test('evaluateStudentCurrentFeeStatus distinguishes Exempt, Not Due Yet, Paid, and Unpaid across modes', () => {
  const decIst = { dateStr: '2026-12-15' };

  const freeStudent = { is_free_tier: true, fee_billing_mode: 'postpaid' };
  assert.equal(evaluateStudentCurrentFeeStatus(freeStudent, null, 'postpaid', decIst).feeStatus, 'Exempt');

  // Postpaid student joined in Dec: Nov hasn't happened for them yet -> Not Due Yet
  const freshPostpaid = {
    is_free_tier: false,
    fee_billing_mode: 'postpaid',
    joining_date: new Date('2026-12-02T00:00:00.000Z')
  };
  const freshEval = evaluateStudentCurrentFeeStatus(freshPostpaid, { months: [] }, 'prepaid', decIst);
  assert.equal(freshEval.feeStatus, 'Not Due Yet');
  assert.equal(freshEval.isBillableNow, false);
  assert.equal(freshEval.activeBillingMonth, 'December');

  // Postpaid veteran enrolled since Oct: Nov is Paid while Dec is still Unpaid -> Paid (Dec not due yet)
  const veteranPostpaid = {
    is_free_tier: false,
    fee_billing_mode: 'inherit',
    joining_date: new Date('2026-10-01T00:00:00.000Z')
  };
  const veteranLedger = {
    months: [
      { month_name: 'November', status: 'Paid', amount_paid: 1200 },
      { month_name: 'December', status: 'Unpaid', amount_paid: 0 }
    ]
  };
  const vetEval = evaluateStudentCurrentFeeStatus(veteranPostpaid, veteranLedger, 'postpaid', decIst);
  assert.equal(vetEval.feeStatus, 'Paid');
  assert.equal(vetEval.activeBillingMonth, 'November');
  assert.equal(vetEval.isBillableNow, true);

  // Same veteran in Prepaid mode checks December -> Unpaid
  const preOverrideStudent = { ...veteranPostpaid, fee_billing_mode: 'prepaid' };
  const preEval = evaluateStudentCurrentFeeStatus(preOverrideStudent, veteranLedger, 'postpaid', decIst);
  assert.equal(preEval.feeStatus, 'Unpaid');
  assert.equal(preEval.activeBillingMonth, 'December');
  assert.equal(preEval.isBillableNow, true);
});

test('classifyLedgerMonthBillingState marks current unpaid month Running in postpaid and Due in prepaid', () => {
  const octIst = { dateStr: '2026-10-12' };
  const veteran = { joining_date: new Date('2026-08-01T00:00:00.000Z') };

  assert.equal(
    classifyLedgerMonthBillingState('October', { status: 'Unpaid' }, 'postpaid', 2026, veteran, octIst),
    'Running'
  );
  assert.equal(
    classifyLedgerMonthBillingState('November', { status: 'Unpaid' }, 'postpaid', 2026, veteran, octIst),
    'Upcoming'
  );
  assert.equal(
    classifyLedgerMonthBillingState('September', { status: 'Unpaid' }, 'postpaid', 2026, veteran, octIst),
    'Due'
  );
  assert.equal(
    classifyLedgerMonthBillingState('August', { status: 'Unpaid' }, 'postpaid', 2026, { joining_date: new Date('2026-09-01T00:00:00.000Z') }, octIst),
    'Not Applicable'
  );
  assert.equal(
    classifyLedgerMonthBillingState('October', { status: 'Unpaid' }, 'prepaid', 2026, veteran, octIst),
    'Due'
  );
});

test('resolveLedgerMonthYear and classifyLedgerMonthBillingState handle Jan-Mar rolling academic years', () => {
  const jan2027Ist = { dateStr: '2027-01-10' };
  const enrolledStudent = { joining_date: new Date('2026-04-01T00:00:00.000Z') };

  // A 2026-27 rolling ledger still has ledger.year = 2026 in January 2027
  assert.equal(resolveLedgerMonthYear(0, 2026, 2027, 0), 2027); // January -> 2027
  assert.equal(resolveLedgerMonthYear(1, 2026, 2027, 0), 2027); // February -> 2027
  assert.equal(resolveLedgerMonthYear(11, 2026, 2027, 0), 2026); // December -> 2026

  assert.equal(
    classifyLedgerMonthBillingState('January', { status: 'Unpaid' }, 'postpaid', 2026, enrolledStudent, jan2027Ist),
    'Running'
  );
  assert.equal(
    classifyLedgerMonthBillingState('February', { status: 'Unpaid' }, 'postpaid', 2026, enrolledStudent, jan2027Ist),
    'Upcoming'
  );
  assert.equal(
    classifyLedgerMonthBillingState('December', { status: 'Unpaid' }, 'postpaid', 2026, enrolledStudent, jan2027Ist),
    'Due'
  );

  // Regression: after April 1 (2027-04-05), Jan-Mar of a 2026-27 rolling ledger must still resolve to 2027
  const apr2027Ist = { dateStr: '2027-04-05' };
  assert.equal(resolveLedgerMonthYear(0, 2026, 2027, 3), 2027);
  assert.equal(resolveLedgerMonthYear(2, 2026, 2027, 3), 2027);
  assert.equal(
    classifyLedgerMonthBillingState('March', { status: 'Unpaid' }, 'postpaid', 2026, enrolledStudent, apr2027Ist),
    'Due'
  );
});

test('classifyLedgerMonthBillingState marks pre-enrollment months Not Applicable in prepaid mode', () => {
  const octIst = { dateStr: '2026-10-12' };
  const augJoiner = { joining_date: new Date('2026-08-05T00:00:00.000Z') };

  assert.equal(
    classifyLedgerMonthBillingState('July', { status: 'Unpaid' }, 'prepaid', 2026, augJoiner, octIst),
    'Not Applicable'
  );
  assert.equal(
    classifyLedgerMonthBillingState('August', { status: 'Unpaid' }, 'prepaid', 2026, augJoiner, octIst),
    'Due'
  );
  assert.equal(
    classifyLedgerMonthBillingState('November', { status: 'Unpaid' }, 'prepaid', 2026, augJoiner, octIst),
    'Upcoming'
  );
});
