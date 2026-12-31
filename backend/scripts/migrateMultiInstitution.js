import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../.env') });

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

const TENANT_MODELS = [
  { name: 'User', model: User, filter: { role: { $ne: 'PlatformAdmin' } }, exemptUniqueKeys: ['studentProfile'] },
  { name: 'Student', model: Student, filter: {}, exemptUniqueKeys: [] },
  { name: 'ClassLevel', model: ClassLevel, filter: {}, exemptUniqueKeys: [] },
  { name: 'Attendance', model: Attendance, filter: {}, exemptUniqueKeys: [] },
  { name: 'FeeLedger', model: FeeLedger, filter: {}, exemptUniqueKeys: [] },
  { name: 'Subject', model: Subject, filter: {}, exemptUniqueKeys: [] },
  { name: 'StudyMaterial', model: StudyMaterial, filter: {}, exemptUniqueKeys: [] },
  { name: 'Timetable', model: Timetable, filter: {}, exemptUniqueKeys: [] },
  { name: 'ChatMessage', model: ChatMessage, filter: {}, exemptUniqueKeys: [] },
  { name: 'SpecialBatch', model: SpecialBatch, filter: {}, exemptUniqueKeys: [] },
  { name: 'BiometricDevice', model: BiometricDevice, filter: {}, exemptUniqueKeys: ['device_id'] },
  { name: 'FingerprintTemplate', model: FingerprintTemplate, filter: {}, exemptUniqueKeys: ['device_id'] },
  { name: 'GateEntryLog', model: GateEntryLog, filter: {}, exemptUniqueKeys: ['scan_id'] },
  {
    name: 'SystemSetting',
    model: SystemSetting,
    filter: { key: { $not: /^(cron_lease_|platform_)/ } },
    exemptUniqueKeys: []
  }
];

const parseArgs = (argv) => {
  const args = {
    apply: false,
    code: 'MAIN',
    name: 'EduStride Campus',
    platformAdminEmail: '',
    platformAdminPassword: ''
  };

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === '--apply') {
      args.apply = true;
    } else if (token === '--dry-run') {
      args.apply = false;
    } else if (token === '--code' && argv[i + 1]) {
      args.code = String(argv[++i]).trim().toUpperCase();
    } else if (token === '--name' && argv[i + 1]) {
      args.name = String(argv[++i]).trim();
    } else if (token === '--platform-admin-email' && argv[i + 1]) {
      args.platformAdminEmail = String(argv[++i]).trim().toLowerCase();
    } else if (token === '--platform-admin-password' && argv[i + 1]) {
      args.platformAdminPassword = String(argv[++i]);
    } else if (token === '--help' || token === '-h') {
      args.help = true;
    } else {
      throw new Error(`Unknown or incomplete argument: ${token}`);
    }
  }

  return args;
};

const printUsage = () => {
  console.log([
    'Usage: node scripts/migrateMultiInstitution.js [options]',
    '',
    'Options:',
    '  --dry-run                         Inspect counts without modifying DB (default)',
    '  --apply                           Apply migration, drop obsolete unique indexes, backfill institution, sync indexes',
    '  --code <CODE>                     Default institution code (default: MAIN)',
    '  --name <NAME>                     Default institution display name (default: "EduStride Campus")',
    '  --platform-admin-email <EMAIL>    Optional PlatformAdmin email to create/ensure (requires password for new user)',
    '  --platform-admin-password <PASS>  Optional PlatformAdmin password (min 8 chars)'
  ].join('\n'));
};

const missingInstitutionQuery = (extraFilter = {}) => ({
  ...extraFilter,
  $or: [{ institution: { $exists: false } }, { institution: null }]
});

const dropObsoleteUniqueIndexes = async (model, exemptUniqueKeys = []) => {
  const dropped = [];
  let indexes = [];
  try {
    indexes = await model.collection.indexes();
  } catch (err) {
    if (err?.code === 26 || err?.codeName === 'NamespaceNotFound') {
      return dropped;
    }
    throw err;
  }

  for (const idx of indexes) {
    if (!idx.unique || idx.name === '_id_') continue;
    const keys = Object.keys(idx.key || {});
    if (keys.includes('institution')) continue;
    if (keys.some((k) => exemptUniqueKeys.includes(k))) continue;

    try {
      await model.collection.dropIndex(idx.name);
      dropped.push(idx.name);
    } catch (err) {
      if (err?.code === 27 || err?.codeName === 'IndexNotFound') {
        continue;
      }
      throw err;
    }
  }
  return dropped;
};

const resolveLegacySettings = async () => {
  const docs = await SystemSetting.find({
    key: { $in: ['default_theme_color', 'fee_billing_mode', 'student_calls_enabled'] },
    $or: [{ institution: { $exists: false } }, { institution: null }]
  }).lean();

  const map = new Map(docs.map((d) => [d.key, d.value]));
  const theme = ['indigo', 'emerald', 'amber', 'rose', 'violet', 'cyan'].includes(map.get('default_theme_color'))
    ? map.get('default_theme_color')
    : 'indigo';
  const feeBillingMode = map.get('fee_billing_mode') === 'postpaid' ? 'postpaid' : 'prepaid';
  const studentCallsEnabled = map.has('student_calls_enabled') ? Boolean(map.get('student_calls_enabled')) : true;
  return { theme, feeBillingMode, studentCallsEnabled };
};

const run = async () => {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printUsage();
    return;
  }

  if (!/^[A-Z0-9][A-Z0-9_-]{1,23}$/.test(args.code)) {
    throw new Error('Institution --code must be 2-24 chars using A-Z, 0-9, _, -');
  }
  if ((args.platformAdminEmail && !args.platformAdminPassword) || (!args.platformAdminEmail && args.platformAdminPassword)) {
    throw new Error('Both --platform-admin-email and --platform-admin-password must be provided together');
  }
  if (args.platformAdminPassword && args.platformAdminPassword.length < 8) {
    throw new Error('--platform-admin-password must be at least 8 characters');
  }
  if (!process.env.MONGO_URI) {
    throw new Error('MONGO_URI is not set in environment');
  }

  const modeLabel = args.apply ? 'APPLY' : 'DRY-RUN';
  console.log(`=== EduStride Multi-Institution Migration (${modeLabel}) ===`);
  console.log(`Default institution: ${args.code} (${args.name})`);

  await mongoose.connect(process.env.MONGO_URI);
  try {
    const existingInst = await Institution.findOne({ code: args.code }).lean();
    const legacySettings = await resolveLegacySettings();
    const existingPlatformAdmin = await User.findOne({ role: 'PlatformAdmin' }).select('email').lean();

    console.log(`Existing institution [${args.code}]: ${existingInst ? String(existingInst._id) : 'NONE (will create on --apply)'}`);
    console.log(`Existing PlatformAdmin: ${existingPlatformAdmin ? existingPlatformAdmin.email : 'NONE'}`);
    console.log(`Legacy defaults detected: theme=${legacySettings.theme}, fee_billing_mode=${legacySettings.feeBillingMode}, student_calls_enabled=${legacySettings.studentCallsEnabled}`);

    let targetInst = existingInst;
    if (args.apply) {
      // Drop obsolete unique indexes first so backfilling / new docs never collide
      for (const entry of TENANT_MODELS) {
        const dropped = await dropObsoleteUniqueIndexes(entry.model, entry.exemptUniqueKeys);
        if (dropped.length > 0) {
          console.log(`  Dropped obsolete unique index(es) on ${entry.name}: ${dropped.join(', ')}`);
        }
      }

      if (!targetInst) {
        targetInst = await Institution.create({
          code: args.code,
          name: args.name,
          tagline: 'Institutional Intranet Portal',
          theme_color: legacySettings.theme,
          status: 'Active',
          plan: 'Enterprise',
          limits: {
            max_students: 5000,
            max_teachers: 250,
            max_devices: 25,
            max_batches: 200
          },
          settings: {
            fee_billing_mode: legacySettings.feeBillingMode,
            student_calls_enabled: legacySettings.studentCallsEnabled
          }
        });
        console.log(`Created default institution [${args.code}] -> ${targetInst._id}`);
      } else {
        console.log(`Reusing existing institution [${args.code}] -> ${targetInst._id}`);
      }
    }

    const summaryRows = [];
    for (const entry of TENANT_MODELS) {
      const total = await entry.model.countDocuments(entry.filter);
      const pending = await entry.model.countDocuments(missingInstitutionQuery(entry.filter));
      let modified = 0;

      if (args.apply && pending > 0) {
        const res = await entry.model.updateMany(
          missingInstitutionQuery(entry.filter),
          { $set: { institution: targetInst._id } }
        );
        modified = res.modifiedCount || 0;
      }

      summaryRows.push({ collection: entry.name, total, missing_before: pending, migrated: modified });
    }

    console.log('');
    console.table(summaryRows);

    if (args.apply) {
      if (args.platformAdminEmail) {
        const existingByEmail = await User.findOne({ role: 'PlatformAdmin', email: args.platformAdminEmail });
        if (existingByEmail) {
          console.log(`PlatformAdmin already exists for email: ${args.platformAdminEmail} (password unchanged)`);
        } else {
          const hashedPassword = await bcrypt.hash(args.platformAdminPassword, 10);
          const created = await User.create({
            institution: null,
            email: args.platformAdminEmail,
            password: hashedPassword,
            role: 'PlatformAdmin'
          });
          console.log(`Created PlatformAdmin: ${created.email} (${created._id})`);
        }
      }

      console.log('Syncing Mongoose indexes on all models...');
      await Institution.syncIndexes();
      for (const entry of TENANT_MODELS) {
        await entry.model.syncIndexes();
      }
      console.log('Index sync completed.');
    } else {
      console.log('Dry-run complete. Re-run with --apply to commit changes.');
    }
  } finally {
    await mongoose.disconnect();
  }
};

run().catch((err) => {
  console.error('Migration failed:', err.message);
  process.exitCode = 1;
});
