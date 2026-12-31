import test from 'node:test';
import assert from 'node:assert/strict';

import {
  computeOutgoingFeeArrears,
  isAlreadyPromotedForYear,
  sortPromotionMappingsTopDown,
  resolveStudentPromotionAction,
  buildGraduatedRollNumber,
  isSheetInCurrentSession
} from '../services/promotionService.js';
import { computeStudentProgressMetrics } from '../services/attendanceSync.js';
import { acquireCronLease, completeCronLease, shouldRunCatchUp } from '../services/cron.js';

test('computeStudentProgressMetrics prevents zero-test 100% attendance inflation', () => {
  const zeroTestStudent = {
    test_scores: [],
    attendance_history: [{ month: 'April', total_classes: 20, attended: 20 }]
  };
  const testedStudent = {
    test_scores: [{ marks_obtained: 80, total_marks: 100 }],
    attendance_history: [{ month: 'April', total_classes: 20, attended: 18 }]
  };

  const zeroMetrics = computeStudentProgressMetrics(zeroTestStudent);
  const testedMetrics = computeStudentProgressMetrics(testedStudent);

  assert.equal(zeroMetrics.testScorePercentage, 0);
  assert.equal(zeroMetrics.attendancePercentage, 100);
  assert.equal(zeroMetrics.progressScore, 20);
  assert.equal(testedMetrics.progressScore, 82);
  assert.ok(testedMetrics.progressScore > zeroMetrics.progressScore);
});

test('computeOutgoingFeeArrears sums unpaid/partial months plus pending prior arrears', () => {
  const freeStudent = { is_free_tier: true, monthly_fee: 1000 };
  const paidLedgerWithPendingArrears = {
    months: [{ month_name: 'January', status: 'Unpaid', amount_paid: 0 }],
    arrears_status: 'Pending',
    arrears_balance: 500,
    arrears_paid: 200
  };
  assert.equal(computeOutgoingFeeArrears(freeStudent, paidLedgerWithPendingArrears), 300);

  const payingStudent = { is_free_tier: false, monthly_fee: 1000 };
  const ledger = {
    months: [
      { month_name: 'January', status: 'Paid', amount_paid: 1000 },
      { month_name: 'February', status: 'Partial', amount_paid: 400 },
      { month_name: 'March', status: 'Unpaid', amount_paid: 0 }
    ],
    arrears_status: 'Pending',
    arrears_balance: 750,
    arrears_paid: 250
  };
  // 0 + 600 + 1000 + (750 - 250) = 2100
  assert.equal(computeOutgoingFeeArrears(payingStudent, ledger), 2100);

  const clearedLedger = {
    months: [{ month_name: 'January', status: 'Paid', amount_paid: 1000 }],
    arrears_status: 'Waived',
    arrears_balance: 500,
    arrears_paid: 0
  };
  assert.equal(computeOutgoingFeeArrears(payingStudent, clearedLedger), 0);

  // Mid-year August joiner should NOT be charged for pre-enrollment Jan-Jul unpaid months
  const augustJoiner = {
    is_free_tier: false,
    monthly_fee: 1000,
    joining_date: new Date('2026-08-05T00:00:00.000Z')
  };
  const midYearLedger = {
    year: 2026,
    months: [
      { month_name: 'July', status: 'Unpaid', amount_paid: 0 },
      { month_name: 'August', status: 'Paid', amount_paid: 1000 },
      { month_name: 'September', status: 'Unpaid', amount_paid: 0 }
    ]
  };
  assert.equal(computeOutgoingFeeArrears(augustJoiner, midYearLedger, { dateStr: '2026-12-15' }), 1000);

  // Feb joiner promoted on March 31 must NOT be billed for future Apr-Dec months
  const febJoiner = {
    is_free_tier: false,
    monthly_fee: 1000,
    fee_billing_mode: 'prepaid',
    joining_date: new Date('2026-02-05T00:00:00.000Z')
  };
  const sameYearLedger = {
    year: 2026,
    months: [
      { month_name: 'January', status: 'Unpaid', amount_paid: 0 },
      { month_name: 'February', status: 'Paid', amount_paid: 1000 },
      { month_name: 'March', status: 'Paid', amount_paid: 1000 },
      { month_name: 'April', status: 'Unpaid', amount_paid: 0 },
      { month_name: 'December', status: 'Unpaid', amount_paid: 0 }
    ]
  };
  assert.equal(computeOutgoingFeeArrears(febJoiner, sameYearLedger, { dateStr: '2026-03-31' }), 0);

  // Postpaid student promoted on March 31 skips running March as well as future months
  const febPostpaid = { ...febJoiner, fee_billing_mode: 'postpaid' };
  const postpaidLedger = {
    year: 2026,
    months: [
      { month_name: 'February', status: 'Paid', amount_paid: 1000 },
      { month_name: 'March', status: 'Unpaid', amount_paid: 0 },
      { month_name: 'April', status: 'Unpaid', amount_paid: 0 }
    ]
  };
  assert.equal(computeOutgoingFeeArrears(febPostpaid, postpaidLedger, { dateStr: '2026-03-31' }), 0);
});

test('isAlreadyPromotedForYear enforces exact promoted_to_year idempotency and legacy fallback', () => {
  const freshStudent = { academic_history: [] };
  assert.equal(isAlreadyPromotedForYear(freshStudent, { year: 2026 }, 2027), false);

  // Even when ledger year lagged behind (e.g. 2024 ledger promoted to 2027), promoted_to_year catches duplicates
  const studentWithTaggedHistory = {
    academic_history: [{ academic_year: 2024, promoted_to_year: 2027 }]
  };
  assert.equal(isAlreadyPromotedForYear(studentWithTaggedHistory, { year: 2024 }, 2027), true);
  assert.equal(isAlreadyPromotedForYear(studentWithTaggedHistory, { year: 2027 }, 2028), false);

  // Pre-2.0 legacy record without promoted_to_year falls back to ledger.year === targetYear check
  const legacyStudent = {
    academic_history: [{ academic_year: 2025 }]
  };
  assert.equal(isAlreadyPromotedForYear(legacyStudent, { year: 2026 }, 2026), true);
  assert.equal(isAlreadyPromotedForYear(legacyStudent, { year: 2025 }, 2026), false);
});

test('sortPromotionMappingsTopDown sorts highest class first and validates inputs', () => {
  const orderMap = new Map([
    ['VII', 1],
    ['VIII', 2],
    ['IX', 3],
    ['X', 4]
  ]);

  const sorted = sortPromotionMappingsTopDown(
    [
      { sourceClass: 'vii', targetClass: 'viii' },
      { sourceClass: 'ix', targetClass: 'x', newMonthlyFee: 1500 },
      { sourceClass: 'x', targetClass: 'graduated' },
      { sourceClass: 'viii', targetClass: 'ix' }
    ],
    orderMap
  );

  assert.deepEqual(
    sorted.map(m => [m.sourceClass, m.targetClass, m.promotionStatus]),
    [
      ['X', 'GRADUATED', 'Graduated'],
      ['IX', 'X', 'Promoted'],
      ['VIII', 'IX', 'Promoted'],
      ['VII', 'VIII', 'Promoted']
    ]
  );
  assert.equal(sorted[1].newMonthlyFee, 1500);

  assert.throws(
    () =>
      sortPromotionMappingsTopDown([
        { sourceClass: 'VII', targetClass: 'VIII' },
        { sourceClass: 'vii', targetClass: 'IX' }
      ]),
    err => err.statusCode === 400
  );

  assert.throws(
    () => sortPromotionMappingsTopDown([{ sourceClass: 'VII', targetClass: 'VIII', newMonthlyFee: -50 }]),
    err => err.statusCode === 400
  );
});

test('resolveStudentPromotionAction applies perStudentDecisions and blocks invalid same-class promotion', () => {
  const student = { _id: 'stu-42', name: 'Riya', class_level: 'VIII' };

  assert.deepEqual(
    resolveStudentPromotionAction({
      student,
      defaultTargetClass: 'IX',
      defaultStatus: 'Promoted',
      perStudentDecisions: { 'stu-42': 'Retained' }
    }),
    { effectiveStatus: 'Retained', effectiveTargetClass: 'VIII' }
  );

  assert.deepEqual(
    resolveStudentPromotionAction({
      student,
      defaultTargetClass: 'IX',
      defaultStatus: 'Promoted',
      perStudentDecisions: { 'stu-42': 'Graduated' }
    }),
    { effectiveStatus: 'Graduated', effectiveTargetClass: 'GRADUATED' }
  );

  assert.throws(
    () =>
      resolveStudentPromotionAction({
        student,
        defaultTargetClass: 'VIII',
        defaultStatus: 'Promoted'
      }),
    err => err.statusCode === 400
  );
});

test('buildGraduatedRollNumber and isSheetInCurrentSession behave deterministically across UTC/IST boundaries', () => {
  assert.equal(
    buildGraduatedRollNumber(2026, ' 07 ', '65f1a2b3c4d5e6f70809abcd'),
    'GRAD-2026-07-ABCD'
  );

  const sessionStart = new Date('2026-04-01T00:00:00.000Z');
  assert.equal(isSheetInCurrentSession(new Date('2026-03-31T00:00:00.000Z'), sessionStart), false);
  assert.equal(isSheetInCurrentSession(new Date('2026-04-01T00:00:00.000Z'), sessionStart), true);
  assert.equal(isSheetInCurrentSession(new Date('2026-05-10T00:00:00.000Z'), sessionStart), true);
  assert.equal(isSheetInCurrentSession(new Date('2025-12-15T00:00:00.000Z'), null), true);
});

test('acquireCronLease returns true when lease acquired and false on duplicate-key race', async () => {
  let lastFilter = null;
  let lastUpdate = null;
  const acquired = await acquireCronLease('fee_nag', '2026-04-05', 60_000, {
    async findOneAndUpdate(filter, update) {
      lastFilter = filter;
      lastUpdate = update;
      return { key: 'cron_lease_fee_nag_2026-04-05' };
    }
  });
  assert.equal(acquired, true);
  assert.equal(lastUpdate.$set.value.status, 'running');
  assert.equal(
    lastFilter.$or.some(clause => clause['value.status'] === 'running' && clause['value.expiresAt']),
    true
  );
  assert.equal(
    lastFilter.$or.some(clause => clause['value.status'] === 'completed'),
    false
  );

  const raced = await acquireCronLease('fee_nag', '2026-04-05', 60_000, {
    async findOneAndUpdate() {
      const err = new Error('E11000 duplicate key error');
      err.code = 11000;
      throw err;
    }
  });
  assert.equal(raced, false);

  let completedFilter = null;
  let completedUpdate = null;
  await completeCronLease('fee_nag', '2026-04-05', {
    async updateOne(filter, update) {
      completedFilter = filter;
      completedUpdate = update;
    }
  });
  assert.equal(completedFilter.key, 'cron_lease_fee_nag_2026-04-05');
  assert.equal(completedUpdate.$set['value.status'], 'completed');
  assert.equal(typeof completedUpdate.$set['value.completedAt'], 'number');
});

test('shouldRunCatchUp triggers only inside overdue fee-nag and Sunday attendance windows', () => {
  assert.deepEqual(
    shouldRunCatchUp({ dateStr: '2026-04-04', hours24: 10, dayOfWeekName: 'Saturday' }),
    { feeNagDue: false, lowAttendanceDue: false }
  );
  assert.deepEqual(
    shouldRunCatchUp({ dateStr: '2026-04-05', hours24: 7, dayOfWeekName: 'Sunday' }),
    { feeNagDue: false, lowAttendanceDue: false }
  );
  assert.deepEqual(
    shouldRunCatchUp({ dateStr: '2026-04-05', hours24: 9, dayOfWeekName: 'Sunday' }),
    { feeNagDue: true, lowAttendanceDue: true }
  );
  assert.deepEqual(
    shouldRunCatchUp({ dateStr: '2026-04-07', hours24: 1, dayOfWeekName: 'Tuesday' }),
    { feeNagDue: true, lowAttendanceDue: false }
  );
  assert.deepEqual(
    shouldRunCatchUp({ dateStr: '2026-04-08', hours24: 10, dayOfWeekName: 'Wednesday' }),
    { feeNagDue: false, lowAttendanceDue: false }
  );
});
