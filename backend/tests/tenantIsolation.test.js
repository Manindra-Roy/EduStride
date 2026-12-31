import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

import { normalizeRoom, scopeRoom } from '../config/socket.js';
import { serializeInstitution, requireInstitution, authorize } from '../middleware/auth.js';
import { getCampusBillingMode, setCampusBillingMode } from '../services/billingService.js';
import { acquireCronLease, completeCronLease, releaseCronLease } from '../services/cron.js';
import { computeOutgoingFeeArrears } from '../services/promotionService.js';

import Institution from '../models/Institution.js';
import User from '../models/User.js';
import Student from '../models/Student.js';
import ClassLevel from '../models/ClassLevel.js';
import Attendance from '../models/Attendance.js';
import FeeLedger from '../models/FeeLedger.js';
import Subject from '../models/Subject.js';
import StudyMaterial from '../models/StudyMaterial.js';
import Timetable from '../models/Timetable.js';
import ChatMessage from '../models/ChatMessage.js';
import SpecialBatch from '../models/SpecialBatch.js';
import BiometricDevice from '../models/BiometricDevice.js';
import FingerprintTemplate from '../models/FingerprintTemplate.js';
import GateEntryLog from '../models/GateEntryLog.js';
import SystemSetting from '../models/SystemSetting.js';

const createMockRes = () => {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    }
  };
  return res;
};

test('scopeRoom isolates Socket.IO rooms across institutions', () => {
  const instA = '65f00000000000000000000a';
  const instB = '65f00000000000000000000b';
  const batchId = '65f111111111111111111111';
  const userId = '65f222222222222222222222';

  assert.equal(normalizeRoom('  x '), 'X');
  assert.equal(normalizeRoom(`batch_${batchId}`), `BATCH_${batchId}`);
  assert.equal(normalizeRoom(`user_${userId}`), `USER_${userId}`);

  for (const room of ['ALL', 'X', 'GATE_MONITOR', `BATCH_${batchId}`, `USER_${userId}`]) {
    const a = scopeRoom(instA, room);
    const b = scopeRoom(instB, room);
    assert.ok(a.startsWith(`INST_${instA}:`));
    assert.ok(b.startsWith(`INST_${instB}:`));
    assert.notEqual(a, b);
  }

  assert.equal(scopeRoom(null, 'ALL'), '');
  assert.equal(scopeRoom(instA, '   '), '');
});

test('billingService scopes getCampusBillingMode and setCampusBillingMode by institutionId', async () => {
  const instA = new mongoose.Types.ObjectId();
  let capturedFindFilter = null;
  const mode = await getCampusBillingMode(instA, {
    findOne(filter) {
      capturedFindFilter = filter;
      return { lean: async () => ({ key: 'fee_billing_mode', value: 'postpaid' }) };
    }
  });
  assert.equal(mode, 'postpaid');
  assert.equal(capturedFindFilter.institution, instA);
  assert.equal(capturedFindFilter.key, 'fee_billing_mode');

  let capturedUpdate = null;
  const saved = await setCampusBillingMode('postpaid', instA, {
    async findOneAndUpdate(filter, update) {
      capturedUpdate = { filter, update };
      return update.$set;
    }
  });
  assert.equal(saved, 'postpaid');
  assert.equal(capturedUpdate.filter.institution, instA);
  assert.equal(capturedUpdate.update.$set.institution, instA);
  assert.equal(capturedUpdate.update.$set.value, 'postpaid');
});

test('cron lease helpers scope queries by institutionId', async () => {
  const instA = new mongoose.Types.ObjectId();
  const seen = { findOneAndUpdate: null, updateOne: null, deleteOne: null };

  const mockModel = {
    async findOneAndUpdate(filter, update) {
      seen.findOneAndUpdate = { filter, update };
      return update.$set;
    },
    async updateOne(filter, update) {
      seen.updateOne = { filter, update };
    },
    async deleteOne(filter) {
      seen.deleteOne = filter;
    }
  };

  assert.equal(await acquireCronLease('fee_nag', '2026-12', 60000, mockModel, instA), true);
  assert.equal(seen.findOneAndUpdate.filter.institution, instA);
  assert.equal(seen.findOneAndUpdate.update.$set.institution, instA);

  await completeCronLease('fee_nag', '2026-12', mockModel, instA);
  assert.equal(seen.updateOne.filter.institution, instA);

  await releaseCronLease('fee_nag', '2026-12', mockModel, instA);
  assert.equal(seen.deleteOne.institution, instA);

  // Without institutionId, leases explicitly target global (institution: null)
  await releaseCronLease('fee_nag', '2026-12', mockModel, null);
  assert.equal(seen.deleteOne.institution, null);
});

test('requireInstitution and authorize enforce PlatformAdmin vs tenant role boundaries', () => {
  const instId = new mongoose.Types.ObjectId();

  // requireInstitution blocks missing context
  const r1 = createMockRes();
  let next1 = false;
  requireInstitution({ institutionId: null }, r1, () => { next1 = true; });
  assert.equal(next1, false);
  assert.equal(r1.statusCode, 400);

  // requireInstitution passes with context
  const r2 = createMockRes();
  let next2 = false;
  requireInstitution({ institutionId: instId }, r2, () => { next2 = true; });
  assert.equal(next2, true);

  // PlatformAdmin can hit PlatformAdmin route without institution context
  const r3 = createMockRes();
  let next3 = false;
  authorize('PlatformAdmin')({ user: { role: 'PlatformAdmin' }, institutionId: null }, r3, () => { next3 = true; });
  assert.equal(next3, true);

  // PlatformAdmin cannot hit SuperAdmin route without x-institution-id
  const r4 = createMockRes();
  let next4 = false;
  authorize('SuperAdmin')({ user: { role: 'PlatformAdmin' }, institutionId: null }, r4, () => { next4 = true; });
  assert.equal(next4, false);
  assert.equal(r4.statusCode, 403);

  // PlatformAdmin can hit SuperAdmin route when operating inside an institution
  const r5 = createMockRes();
  let next5 = false;
  authorize('SuperAdmin')({ user: { role: 'PlatformAdmin' }, institutionId: instId }, r5, () => { next5 = true; });
  assert.equal(next5, true);

  // SuperAdmin cannot hit PlatformAdmin-only route
  const r6 = createMockRes();
  let next6 = false;
  authorize('PlatformAdmin')({ user: { role: 'SuperAdmin' }, institutionId: instId }, r6, () => { next6 = true; });
  assert.equal(next6, false);
  assert.equal(r6.statusCode, 403);

  // Teacher cannot hit SuperAdmin route
  const r7 = createMockRes();
  let next7 = false;
  authorize('SuperAdmin')({ user: { role: 'Teacher' }, institutionId: instId }, r7, () => { next7 = true; });
  assert.equal(next7, false);
  assert.equal(r7.statusCode, 403);
});

test('serializeInstitution formats defaults safely', () => {
  const id = new mongoose.Types.ObjectId();
  const out = serializeInstitution({ _id: id, code: 'ALPHA', name: 'Alpha Academy' });
  assert.equal(out.id, String(id));
  assert.equal(out.code, 'ALPHA');
  assert.equal(out.name, 'Alpha Academy');
  assert.equal(out.theme_color, 'indigo');
  assert.equal(out.status, 'Active');
  assert.equal(out.settings.fee_billing_mode, 'prepaid');
  assert.equal(out.settings.student_calls_enabled, true);
  assert.equal(serializeInstitution(null), null);
});

test('all tenant Mongoose schemas define institution ref and expected compound unique indexes', async () => {
  const models = [
    User, Student, ClassLevel, Attendance, FeeLedger, Subject,
    StudyMaterial, Timetable, ChatMessage, SpecialBatch,
    BiometricDevice, FingerprintTemplate, GateEntryLog, SystemSetting
  ];

  for (const model of models) {
    assert.ok(model.schema.path('institution'), `${model.modelName} must define institution path`);
  }

  assert.ok(Institution.schema.path('code')?.options?.unique, 'Institution.code must be unique');
  assert.ok(Timetable.schema.path('institution')?.options?.unique, 'Timetable.institution must be unique');
  assert.ok(BiometricDevice.schema.path('device_id')?.options?.unique, 'BiometricDevice.device_id stays globally unique');

  const hasUniqueIndex = (model, keys) =>
    model.schema.indexes().some(([spec, opts]) => {
      if (!opts?.unique) return false;
      const specKeys = Object.keys(spec);
      return specKeys.length === keys.length && keys.every((k) => specKeys.includes(k));
    });

  assert.ok(hasUniqueIndex(User, ['institution', 'email']), 'User unique (institution, email)');
  assert.ok(hasUniqueIndex(User, ['institution', 'role']), 'User partial unique (institution, role) for SuperAdmin');
  assert.ok(hasUniqueIndex(Student, ['institution', 'class_level', 'roll_number']), 'Student unique (institution, class_level, roll_number)');
  assert.ok(hasUniqueIndex(ClassLevel, ['institution', 'name']), 'ClassLevel unique (institution, name)');
  assert.ok(hasUniqueIndex(Attendance, ['institution', 'class_level', 'date', 'session_name']), 'Attendance compound unique');
  assert.ok(hasUniqueIndex(FeeLedger, ['institution', 'student_id']), 'FeeLedger unique (institution, student_id)');
  assert.ok(hasUniqueIndex(GateEntryLog, ['institution', 'scan_id']), 'GateEntryLog unique (institution, scan_id)');
  assert.ok(hasUniqueIndex(Subject, ['institution', 'name', 'class_level']), 'Subject unique (institution, name, class_level)');
  assert.ok(hasUniqueIndex(SystemSetting, ['institution', 'key']), 'SystemSetting unique (institution, key)');

  // Role validation enforces PlatformAdmin => null, others => required
  const invalidAdmin = new User({ email: 'a@b.com', password: 'secret', role: 'SuperAdmin', institution: null });
  const adminErr = invalidAdmin.validateSync();
  assert.ok(adminErr?.errors?.institution, 'SuperAdmin without institution must fail validation');

  const validPlatform = new User({ email: 'owner@edustride.in', password: 'secret', role: 'PlatformAdmin', institution: new mongoose.Types.ObjectId() });
  await validPlatform.validate();
  assert.equal(validPlatform.institution, null, 'PlatformAdmin institution must be forced to null');
});

test('computeOutgoingFeeArrears respects postpaid campus billing mode', () => {
  const istDec = { dateStr: '2026-12-15' };
  const student = {
    is_free_tier: false,
    monthly_fee: 1000,
    fee_billing_mode: 'inherit',
    joining_date: new Date('2026-10-01T00:00:00.000Z')
  };
  const ledger = {
    year: 2026,
    arrears_status: 'None',
    months: [
      { month_name: 'October', status: 'Paid', amount_paid: 1000 },
      { month_name: 'November', status: 'Unpaid', amount_paid: 0 },
      { month_name: 'December', status: 'Unpaid', amount_paid: 0 }
    ]
  };
  assert.equal(computeOutgoingFeeArrears(student, ledger, istDec, 'prepaid'), 2000);
  assert.equal(computeOutgoingFeeArrears(student, ledger, istDec, 'postpaid'), 1000);
});
