import express from 'express';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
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
import { protect, authorize, serializeInstitution } from '../middleware/auth.js';
import {
  disconnectInstitutionSockets,
  disconnectUserSockets,
  setStudentCallsEnabledCache
} from '../config/socket.js';
import { uploadToCloud, deleteFromCloud } from '../services/cloudStorage.js';
import { verifyFileMagicBytes } from '../utils/fileValidation.js';

const router = express.Router();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const logoUploadDir = path.join(__dirname, '../uploads/institution_logos');
if (!fs.existsSync(logoUploadDir)) {
  fs.mkdirSync(logoUploadDir, { recursive: true });
}

const ALLOWED_LOGO_MIMES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/gif', 'image/webp']);
const ALLOWED_LOGO_EXTS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp']);
const ALLOWED_THEMES = new Set(['indigo', 'emerald', 'amber', 'rose', 'violet', 'cyan']);
const ALLOWED_PLANS = new Set(['Free', 'Pro', 'Enterprise']);
const ALLOWED_STATUSES = new Set(['Active', 'Suspended']);
const ALLOWED_BILLING_MODES = new Set(['prepaid', 'postpaid']);
const CODE_RE = /^[A-Z0-9][A-Z0-9_-]{1,23}$/;

const logoUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, logoUploadDir),
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      cb(null, `inst-${crypto.randomUUID()}${ext}`);
    }
  }),
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const mime = (file.mimetype || '').split(';')[0].trim().toLowerCase();
    if (ALLOWED_LOGO_EXTS.has(ext) && ALLOWED_LOGO_MIMES.has(mime)) {
      cb(null, true);
    } else {
      const err = new Error('Only image files (.png, .jpg, .jpeg, .gif, .webp) are allowed');
      err.statusCode = 400;
      cb(err, false);
    }
  },
  limits: { fileSize: 5 * 1024 * 1024 }
});

const DEFAULT_TIMETABLE_DATA = [
  { day: 'Monday', slots: [] },
  { day: 'Tuesday', slots: [] },
  { day: 'Wednesday', slots: [] },
  { day: 'Thursday', slots: [] },
  { day: 'Friday', slots: [] },
  { day: 'Saturday', slots: [] },
  { day: 'Sunday', slots: [] }
];

const clampLimit = (val, fallback, min = 0) => {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.floor(num));
};

const enrichInstitutionStats = async (instList) => {
  const ids = instList.map(i => i._id);
  if (ids.length === 0) return [];

  const [studentAgg, teacherAgg, deviceAgg, batchAgg, adminUsers] = await Promise.all([
    Student.aggregate([
      { $match: { institution: { $in: ids }, status: 'Active' } },
      { $group: { _id: '$institution', count: { $sum: 1 } } }
    ]),
    User.aggregate([
      { $match: { institution: { $in: ids }, role: 'Teacher' } },
      { $group: { _id: '$institution', count: { $sum: 1 } } }
    ]),
    BiometricDevice.aggregate([
      { $match: { institution: { $in: ids } } },
      { $group: { _id: '$institution', count: { $sum: 1 } } }
    ]),
    SpecialBatch.aggregate([
      { $match: { institution: { $in: ids } } },
      { $group: { _id: '$institution', count: { $sum: 1 } } }
    ]),
    User.find({ institution: { $in: ids }, role: 'SuperAdmin' }).select('institution email').lean()
  ]);

  const toMap = (rows) => new Map(rows.map(r => [String(r._id), r.count]));
  const studentMap = toMap(studentAgg);
  const teacherMap = toMap(teacherAgg);
  const deviceMap = toMap(deviceAgg);
  const batchMap = toMap(batchAgg);
  const adminMap = new Map(adminUsers.map(u => [String(u.institution), u.email]));

  return instList.map(inst => {
    const key = String(inst._id);
    return {
      ...serializeInstitution(inst),
      stats: {
        studentCount: studentMap.get(key) || 0,
        teacherCount: teacherMap.get(key) || 0,
        deviceCount: deviceMap.get(key) || 0,
        batchCount: batchMap.get(key) || 0
      },
      superAdminEmail: adminMap.get(key) || '',
      createdAt: inst.createdAt,
      updatedAt: inst.updatedAt
    };
  });
};

// All routes in this router are exclusive to PlatformAdmin
router.use(protect, authorize('PlatformAdmin'));

// @desc    Platform overview metrics
// @route   GET /api/platform/overview
router.get('/overview', async (req, res, next) => {
  try {
    const [
      totalInstitutions,
      activeInstitutions,
      suspendedInstitutions,
      totalStudents,
      totalTeachers,
      totalDevices,
      totalBatches,
      recentDocs
    ] = await Promise.all([
      Institution.countDocuments(),
      Institution.countDocuments({ status: 'Active' }),
      Institution.countDocuments({ status: 'Suspended' }),
      Student.countDocuments({ status: 'Active' }),
      User.countDocuments({ role: 'Teacher' }),
      BiometricDevice.countDocuments(),
      SpecialBatch.countDocuments(),
      Institution.find().sort({ createdAt: -1 }).limit(10).lean()
    ]);

    const recentInstitutions = await enrichInstitutionStats(recentDocs);

    res.json({
      success: true,
      data: {
        totalInstitutions,
        activeInstitutions,
        suspendedInstitutions,
        totalStudents,
        totalTeachers,
        totalDevices,
        totalBatches,
        recentInstitutions
      }
    });
  } catch (error) {
    next(error);
  }
});

// @desc    List all institutions with usage counts
// @route   GET /api/platform/institutions
router.get('/institutions', async (req, res, next) => {
  try {
    const docs = await Institution.find().sort({ createdAt: -1 }).lean();
    const enriched = await enrichInstitutionStats(docs);
    res.json({ success: true, count: enriched.length, data: enriched });
  } catch (error) {
    next(error);
  }
});

// @desc    Provision a new institution + initial SuperAdmin account
// @route   POST /api/platform/institutions
router.post('/institutions', async (req, res, next) => {
  let createdInstitution = null;
  try {
    const {
      code,
      name,
      tagline,
      theme_color,
      contact_email,
      contact_phone,
      address,
      plan,
      limits,
      settings,
      admin_email,
      admin_password,
      starter_classes
    } = req.body || {};

    const cleanCode = typeof code === 'string' ? code.trim().toUpperCase() : '';
    const cleanName = typeof name === 'string' ? name.trim() : '';
    const cleanAdminEmail = typeof admin_email === 'string' ? admin_email.trim().toLowerCase() : '';
    const cleanAdminPass = typeof admin_password === 'string' ? admin_password : '';

    if (!CODE_RE.test(cleanCode)) {
      res.status(400);
      throw new Error('Institution code must be 2-24 chars (A-Z, 0-9, _, -) starting with a letter or digit.');
    }
    if (!cleanName) {
      res.status(400);
      throw new Error('Institution name is required.');
    }
    if (!cleanAdminEmail || !cleanAdminEmail.includes('@')) {
      res.status(400);
      throw new Error('A valid initial SuperAdmin email is required.');
    }
    if (cleanAdminPass.trim().length < 6) {
      res.status(400);
      throw new Error('Initial SuperAdmin password must be at least 6 non-whitespace characters.');
    }

    const exists = await Institution.findOne({ code: cleanCode }).lean();
    if (exists) {
      res.status(409);
      throw new Error(`Institution code '${cleanCode}' is already in use.`);
    }

    const resolvedTheme = ALLOWED_THEMES.has(theme_color) ? theme_color : 'indigo';
    const resolvedPlan = ALLOWED_PLANS.has(plan) ? plan : 'Pro';
    const resolvedBilling = ALLOWED_BILLING_MODES.has(settings?.fee_billing_mode)
      ? settings.fee_billing_mode
      : 'prepaid';
    const resolvedCalls = settings?.student_calls_enabled !== false;

    createdInstitution = await Institution.create({
      code: cleanCode,
      name: cleanName,
      tagline: typeof tagline === 'string' && tagline.trim() ? tagline.trim() : 'Institutional Intranet Portal',
      theme_color: resolvedTheme,
      contact_email: typeof contact_email === 'string' ? contact_email.trim().toLowerCase() : '',
      contact_phone: typeof contact_phone === 'string' ? contact_phone.trim() : '',
      address: typeof address === 'string' ? address.trim() : '',
      status: 'Active',
      plan: resolvedPlan,
      limits: {
        max_students: clampLimit(limits?.max_students, 500, 1),
        max_teachers: clampLimit(limits?.max_teachers, 50, 1),
        max_devices: clampLimit(limits?.max_devices, 5, 0),
        max_batches: clampLimit(limits?.max_batches, 20, 0)
      },
      settings: {
        fee_billing_mode: resolvedBilling,
        student_calls_enabled: resolvedCalls
      },
      created_by: req.user._id
    });

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(cleanAdminPass, salt);

    await User.create({
      institution: createdInstitution._id,
      email: cleanAdminEmail,
      password: hashedPassword,
      role: 'SuperAdmin'
    });

    await Promise.all([
      Timetable.create({ institution: createdInstitution._id, data: DEFAULT_TIMETABLE_DATA }),
      SystemSetting.insertMany([
        { institution: createdInstitution._id, key: 'default_theme_color', value: resolvedTheme },
        { institution: createdInstitution._id, key: 'fee_billing_mode', value: resolvedBilling },
        { institution: createdInstitution._id, key: 'student_calls_enabled', value: resolvedCalls }
      ])
    ]);

    if (Array.isArray(starter_classes) && starter_classes.length > 0) {
      const seen = new Set();
      const classDocs = [];
      for (const rawCls of starter_classes) {
        if (typeof rawCls !== 'string') continue;
        const cleanCls = rawCls.trim().toUpperCase();
        if (!cleanCls || seen.has(cleanCls)) continue;
        seen.add(cleanCls);
        classDocs.push({ institution: createdInstitution._id, name: cleanCls, order: classDocs.length });
      }
      if (classDocs.length > 0) {
        await ClassLevel.insertMany(classDocs);
      }
    }

    const [enriched] = await enrichInstitutionStats([createdInstitution]);
    res.status(201).json({
      success: true,
      message: `Institution '${cleanName}' (${cleanCode}) provisioned successfully.`,
      data: enriched
    });
  } catch (error) {
    if (createdInstitution?._id) {
      const instId = createdInstitution._id;
      await Promise.allSettled([
        User.deleteMany({ institution: instId }),
        Timetable.deleteMany({ institution: instId }),
        SystemSetting.deleteMany({ institution: instId }),
        ClassLevel.deleteMany({ institution: instId }),
        Institution.deleteOne({ _id: instId })
      ]);
    }
    next(error);
  }
});

// @desc    Get single institution detail
// @route   GET /api/platform/institutions/:id
router.get('/institutions/:id', async (req, res, next) => {
  try {
    if (!/^[0-9a-fA-F]{24}$/.test(req.params.id)) {
      res.status(400);
      throw new Error('Invalid institution ID');
    }
    const inst = await Institution.findById(req.params.id).lean();
    if (!inst) {
      res.status(404);
      throw new Error('Institution not found');
    }
    const [enriched] = await enrichInstitutionStats([inst]);
    res.json({ success: true, data: enriched });
  } catch (error) {
    next(error);
  }
});

// @desc    Update institution metadata, branding, status, plan, limits, settings
// @route   PUT /api/platform/institutions/:id
router.put('/institutions/:id', async (req, res, next) => {
  try {
    if (!/^[0-9a-fA-F]{24}$/.test(req.params.id)) {
      res.status(400);
      throw new Error('Invalid institution ID');
    }
    const inst = await Institution.findById(req.params.id);
    if (!inst) {
      res.status(404);
      throw new Error('Institution not found');
    }

    const {
      name,
      tagline,
      theme_color,
      contact_email,
      contact_phone,
      address,
      status,
      plan,
      limits,
      settings
    } = req.body || {};

    const prevStatus = inst.status;
    if (typeof name === 'string' && name.trim()) inst.name = name.trim();
    if (typeof tagline === 'string') inst.tagline = tagline.trim() || 'Institutional Intranet Portal';
    if (typeof theme_color === 'string' && ALLOWED_THEMES.has(theme_color)) {
      inst.theme_color = theme_color;
      await SystemSetting.findOneAndUpdate(
        { institution: inst._id, key: 'default_theme_color' },
        { $set: { value: theme_color } },
        { upsert: true }
      );
    }
    if (typeof contact_email === 'string') inst.contact_email = contact_email.trim().toLowerCase();
    if (typeof contact_phone === 'string') inst.contact_phone = contact_phone.trim();
    if (typeof address === 'string') inst.address = address.trim();
    if (typeof status === 'string' && ALLOWED_STATUSES.has(status)) inst.status = status;
    if (typeof plan === 'string' && ALLOWED_PLANS.has(plan)) inst.plan = plan;

    if (limits && typeof limits === 'object') {
      inst.limits = {
        max_students: clampLimit(limits.max_students, inst.limits.max_students, 1),
        max_teachers: clampLimit(limits.max_teachers, inst.limits.max_teachers, 1),
        max_devices: clampLimit(limits.max_devices, inst.limits.max_devices, 0),
        max_batches: clampLimit(limits.max_batches, inst.limits.max_batches, 0)
      };
    }

    if (settings && typeof settings === 'object') {
      if (typeof settings.fee_billing_mode === 'string' && ALLOWED_BILLING_MODES.has(settings.fee_billing_mode)) {
        inst.settings.fee_billing_mode = settings.fee_billing_mode;
        await SystemSetting.findOneAndUpdate(
          { institution: inst._id, key: 'fee_billing_mode' },
          { $set: { value: settings.fee_billing_mode } },
          { upsert: true }
        );
      }
      if (settings.student_calls_enabled !== undefined) {
        const enabled = Boolean(settings.student_calls_enabled);
        inst.settings.student_calls_enabled = enabled;
        await SystemSetting.findOneAndUpdate(
          { institution: inst._id, key: 'student_calls_enabled' },
          { $set: { value: enabled } },
          { upsert: true }
        );
        setStudentCallsEnabledCache(inst._id, enabled);
      }
    }

    await inst.save();

    if (prevStatus !== 'Suspended' && inst.status === 'Suspended') {
      disconnectInstitutionSockets(inst._id);
    }

    const [enriched] = await enrichInstitutionStats([inst]);
    res.json({ success: true, message: 'Institution updated successfully.', data: enriched });
  } catch (error) {
    next(error);
  }
});

// @desc    Upload institution logo
// @route   POST /api/platform/institutions/:id/logo
router.post('/institutions/:id/logo', logoUpload.single('logo'), async (req, res, next) => {
  try {
    if (!/^[0-9a-fA-F]{24}$/.test(req.params.id)) {
      if (req.file?.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
      res.status(400);
      throw new Error('Invalid institution ID');
    }
    const inst = await Institution.findById(req.params.id);
    if (!inst) {
      if (req.file?.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
      res.status(404);
      throw new Error('Institution not found');
    }
    if (!req.file) {
      res.status(400);
      throw new Error('No logo image uploaded');
    }
    if (!verifyFileMagicBytes(req.file.path, req.file.originalname)) {
      if (fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
      res.status(400);
      throw new Error('Uploaded file content does not match its declared image type');
    }

    const oldLogo = inst.logo_url;
    const uploadedUrl = await uploadToCloud(req.file.path, 'institution_logos');
    inst.logo_url = uploadedUrl;
    await inst.save();

    if (oldLogo) {
      deleteFromCloud(oldLogo, { allowedLocalSubdir: 'institution_logos' }).catch(() => {});
    }

    res.json({ success: true, logo_url: uploadedUrl, data: serializeInstitution(inst) });
  } catch (error) {
    if (req.file?.path && fs.existsSync(req.file.path)) {
      try { fs.unlinkSync(req.file.path); } catch { /* ignore */ }
    }
    next(error);
  }
});

// @desc    Reset an institution's SuperAdmin password
// @route   POST /api/platform/institutions/:id/reset-admin-password
router.post('/institutions/:id/reset-admin-password', async (req, res, next) => {
  try {
    if (!/^[0-9a-fA-F]{24}$/.test(req.params.id)) {
      res.status(400);
      throw new Error('Invalid institution ID');
    }
    const { new_password } = req.body || {};
    if (typeof new_password !== 'string' || new_password.trim().length < 6) {
      res.status(400);
      throw new Error('New password must be at least 6 non-whitespace characters.');
    }

    const adminUser = await User.findOne({ institution: req.params.id, role: 'SuperAdmin' });
    if (!adminUser) {
      res.status(404);
      throw new Error('No SuperAdmin account found for this institution.');
    }

    const salt = await bcrypt.genSalt(10);
    adminUser.password = await bcrypt.hash(new_password, salt);
    adminUser.tokenVersion = (adminUser.tokenVersion || 0) + 1;
    await adminUser.save();

    disconnectUserSockets(adminUser._id);

    res.json({
      success: true,
      message: `Password reset for ${adminUser.email}. Existing sessions invalidated.`
    });
  } catch (error) {
    next(error);
  }
});

// @desc    Permanently delete an institution and all tenant records (confirm_code required)
// @route   DELETE /api/platform/institutions/:id
router.delete('/institutions/:id', async (req, res, next) => {
  try {
    if (!/^[0-9a-fA-F]{24}$/.test(req.params.id)) {
      res.status(400);
      throw new Error('Invalid institution ID');
    }
    const inst = await Institution.findById(req.params.id);
    if (!inst) {
      res.status(404);
      throw new Error('Institution not found');
    }
    const confirmCode = String(req.body?.confirm_code || req.query?.confirm_code || '').trim().toUpperCase();
    if (confirmCode !== inst.code) {
      res.status(400);
      throw new Error(`Confirmation code mismatch. Send confirm_code='${inst.code}' to permanently delete.`);
    }

    const instId = inst._id;
    disconnectInstitutionSockets(instId);

    await Promise.all([
      GateEntryLog.deleteMany({ institution: instId }),
      FingerprintTemplate.deleteMany({ institution: instId }),
      BiometricDevice.deleteMany({ institution: instId }),
      ChatMessage.deleteMany({ institution: instId }),
      SpecialBatch.deleteMany({ institution: instId }),
      StudyMaterial.deleteMany({ institution: instId }),
      Subject.deleteMany({ institution: instId }),
      FeeLedger.deleteMany({ institution: instId }),
      Attendance.deleteMany({ institution: instId }),
      Timetable.deleteMany({ institution: instId }),
      ClassLevel.deleteMany({ institution: instId }),
      Student.deleteMany({ institution: instId }),
      User.deleteMany({ institution: instId }),
      SystemSetting.deleteMany({ institution: instId })
    ]);

    if (inst.logo_url) {
      deleteFromCloud(inst.logo_url, { allowedLocalSubdir: 'institution_logos' }).catch(() => {});
    }
    await Institution.deleteOne({ _id: instId });

    res.json({
      success: true,
      message: `Institution '${inst.name}' (${inst.code}) and all associated records deleted permanently.`
    });
  } catch (error) {
    next(error);
  }
});

export default router;
