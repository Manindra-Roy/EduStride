import express from 'express';
import crypto from 'crypto';
import fs from 'fs/promises';
import fsSync from 'fs';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import { protect, authorize, requireInstitution, serializeInstitution } from '../middleware/auth.js';
import Institution from '../models/Institution.js';
import SystemSetting from '../models/SystemSetting.js';
import User from '../models/User.js';
import { getStudentCallsEnabled, setStudentCallsEnabledCache } from '../config/socket.js';
import { getCampusBillingMode, setCampusBillingMode } from '../services/billingService.js';
import { uploadToCloud, deleteFromCloud } from '../services/cloudStorage.js';
import { verifyFileMagicBytes } from '../utils/fileValidation.js';

const router = express.Router();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const logoUploadDir = path.join(__dirname, '../uploads/institution_logos');
if (!fsSync.existsSync(logoUploadDir)) {
  fsSync.mkdirSync(logoUploadDir, { recursive: true });
}
const ALLOWED_LOGO_MIMES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/gif', 'image/webp']);
const ALLOWED_LOGO_EXTS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp']);
const ALLOWED_THEMES = ['indigo', 'emerald', 'amber', 'rose', 'violet', 'cyan'];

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

const resolveOptionalInstitutionId = async (req) => {
  const codeParam = typeof req.query?.code === 'string' ? req.query.code.trim().toUpperCase() : '';
  if (codeParam) {
    const inst = await Institution.findOne({ code: codeParam, status: 'Active' }).select('_id').lean();
    if (inst) return inst._id;
  }
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    try {
      const decoded = jwt.verify(authHeader.slice(7).trim(), process.env.JWT_SECRET);
      const user = await User.findById(decoded.id).select('role institution tokenVersion').lean();
      if (user && (decoded.tv ?? 0) === (user.tokenVersion || 0)) {
        if (user.role === 'PlatformAdmin') {
          const hdr = req.headers['x-institution-id'];
          if (typeof hdr === 'string' && /^[0-9a-fA-F]{24}$/.test(hdr.trim())) return hdr.trim();
          return null;
        }
        return user.institution || null;
      }
    } catch {
      return null;
    }
  }
  return null;
};

const fileExists = async (p) => {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
};

// @desc    Get latest Android app version metadata for In-App Updater
// @route   GET /api/system/app-version
// @access  Public
router.get('/app-version', async (req, res, next) => {
  try {
    const manifestPath = path.resolve(__dirname, '../../frontend/public/app-version.json');
    if (await fileExists(manifestPath)) {
      const raw = (await fs.readFile(manifestPath, 'utf8')).replace(/^\uFEFF/, '');
      const parsed = JSON.parse(raw);
      res.setHeader('Cache-Control', 'no-cache');
      return res.json({ success: true, ...parsed });
    }

    // Fallback: derive from appVersion.js + latest APK filename
    const versionJsPath = path.resolve(__dirname, '../../frontend/src/config/appVersion.js');
    let versionName = '1.0.0';
    let versionCode = 1;
    if (await fileExists(versionJsPath)) {
      const js = await fs.readFile(versionJsPath, 'utf8');
      const nameMatch = js.match(/APP_VERSION\s*=\s*['"]([^'"]+)['"]/);
      const codeMatch = js.match(/APP_VERSION_CODE\s*=\s*(\d+)/);
      if (nameMatch) versionName = nameMatch[1];
      if (codeMatch) versionCode = Number(codeMatch[1]);
    }
    const apkFilename = `EduStride-v${versionName}.apk`;
    res.setHeader('Cache-Control', 'no-cache');
    return res.json({
      success: true,
      versionName,
      versionCode,
      apkFilename,
      downloadUrl: `https://edustride.in/${apkFilename}`,
      fallbackDownloadUrl: `${req.protocol}://${req.get('host')}/api/system/download-apk`,
      releaseNotes: 'Performance improvements, UI refinements, and bug fixes.',
      forceUpdate: false,
      minSupportedVersionCode: 1
    });
  } catch (error) {
    next(error);
  }
});

// @desc    Download updated EduStride Android App (APK)
// @route   GET /api/system/download-apk
// @access  Public
router.get('/download-apk', async (req, res, next) => {
  try {
    // Collect versioned EduStride-v*.apk across ALL searchDirs and pick highest semver
    const searchDirs = [
      path.resolve(__dirname, '../../frontend/public'),
      path.resolve(__dirname, '../../android/releases'),
      path.resolve(__dirname, '../../android')
    ];

    const candidates = [];

    for (const dir of searchDirs) {
      let entries;
      try {
        entries = await fs.readdir(dir);
      } catch {
        continue;
      }

      for (const file of entries) {
        const match = file.match(/^EduStride-v(\d+)\.(\d+)\.(\d+)\.apk$/i);
        if (match) {
          candidates.push({
            filename: file,
            fullPath: path.join(dir, file),
            version: [Number(match[1]), Number(match[2]), Number(match[3])]
          });
        }
      }
    }

    candidates.sort((a, b) => {
      for (let i = 0; i < 3; i++) {
        if (b.version[i] !== a.version[i]) return b.version[i] - a.version[i];
      }
      return 0;
    });

    let apkPath = candidates.length > 0 ? candidates[0].fullPath : null;
    let apkFilename = candidates.length > 0 ? candidates[0].filename : 'EduStride.apk';

    if (!apkPath) {
      const fallbacks = [
        path.resolve(__dirname, '../../android/EduStride.apk'),
        path.resolve(__dirname, '../../frontend/public/EduStride.apk')
      ];
      for (const p of fallbacks) {
        if (await fileExists(p)) {
          apkPath = p;
          break;
        }
      }
    }

    if (!apkPath) {
      return res.status(404).json({ success: false, message: 'APK file not found' });
    }

    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('Content-Disposition', `attachment; filename="${apkFilename}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(apkPath, (err) => {
      if (err && !res.headersSent) {
        next(err);
      }
    });
  } catch (error) {
    next(error);
  }
});

// @desc    Get active institution profile
// @route   GET /api/system/institution
// @access  Private
router.get('/institution', protect, requireInstitution, async (req, res, next) => {
  try {
    const inst = await Institution.findById(req.institutionId);
    if (!inst) {
      res.status(404);
      throw new Error('Institution not found');
    }
    res.json({ success: true, institution: serializeInstitution(inst) });
  } catch (error) {
    next(error);
  }
});

// @desc    Update active institution branding/contact profile
// @route   PUT /api/system/institution
// @access  Private (SuperAdmin only)
router.put('/institution', protect, requireInstitution, authorize('SuperAdmin'), async (req, res, next) => {
  try {
    const inst = await Institution.findById(req.institutionId);
    if (!inst) {
      res.status(404);
      throw new Error('Institution not found');
    }
    const { name, tagline, theme_color, contact_email, contact_phone, address } = req.body || {};
    if (typeof name === 'string' && name.trim()) inst.name = name.trim();
    if (typeof tagline === 'string') inst.tagline = tagline.trim() || 'Institutional Intranet Portal';
    if (typeof contact_email === 'string') inst.contact_email = contact_email.trim().toLowerCase();
    if (typeof contact_phone === 'string') inst.contact_phone = contact_phone.trim();
    if (typeof address === 'string') inst.address = address.trim();
    if (typeof theme_color === 'string' && ALLOWED_THEMES.includes(theme_color)) {
      inst.theme_color = theme_color;
      await SystemSetting.findOneAndUpdate(
        { institution: inst._id, key: 'default_theme_color' },
        { $set: { value: theme_color } },
        { upsert: true }
      );
    }
    await inst.save();
    res.json({
      success: true,
      message: 'Institution profile updated successfully',
      institution: serializeInstitution(inst)
    });
  } catch (error) {
    next(error);
  }
});

// @desc    Upload active institution logo
// @route   POST /api/system/institution/logo
// @access  Private (SuperAdmin only)
router.post('/institution/logo', protect, requireInstitution, authorize('SuperAdmin'), logoUpload.single('logo'), async (req, res, next) => {
  try {
    if (!req.file) {
      res.status(400);
      throw new Error('Please upload an image file');
    }
    if (!verifyFileMagicBytes(req.file.path, req.file.originalname)) {
      if (fsSync.existsSync(req.file.path)) fsSync.unlinkSync(req.file.path);
      res.status(400);
      throw new Error('Uploaded file content does not match a valid image signature');
    }
    const inst = await Institution.findById(req.institutionId);
    if (!inst) {
      if (fsSync.existsSync(req.file.path)) fsSync.unlinkSync(req.file.path);
      res.status(404);
      throw new Error('Institution not found');
    }
    const oldLogo = inst.logo_url;
    const uploadedUrl = await uploadToCloud(req.file.path, 'institution_logos');
    inst.logo_url = uploadedUrl;
    await inst.save();
    if (oldLogo) {
      deleteFromCloud(oldLogo, { allowedLocalSubdir: 'institution_logos' }).catch(() => {});
    }
    res.json({
      success: true,
      logo_url: uploadedUrl,
      institution: serializeInstitution(inst)
    });
  } catch (error) {
    if (req.file?.path && fsSync.existsSync(req.file.path)) {
      try { fsSync.unlinkSync(req.file.path); } catch { /* ignore */ }
    }
    next(error);
  }
});

// @desc    Get default system theme color (scoped to caller's institution or ?code=XXX)
// @route   GET /api/system/theme
// @access  Public
router.get('/theme', async (req, res, next) => {
  try {
    const instId = await resolveOptionalInstitutionId(req);
    if (instId) {
      const setting = await SystemSetting.findOne({ institution: instId, key: 'default_theme_color' }).lean();
      if (setting?.value) {
        return res.json({ success: true, theme_color: setting.value });
      }
      const inst = await Institution.findById(instId).select('theme_color').lean();
      return res.json({ success: true, theme_color: inst?.theme_color || 'indigo' });
    }
    res.json({ success: true, theme_color: 'indigo' });
  } catch (error) {
    next(error);
  }
});

// @desc    Set default institution theme color
// @route   PUT /api/system/theme
// @access  Private (SuperAdmin or Teacher)
router.put('/theme', protect, requireInstitution, authorize('SuperAdmin', 'Teacher'), async (req, res, next) => {
  try {
    const { theme_color } = req.body || {};
    if (!theme_color) {
      res.status(400);
      throw new Error('Theme color is required');
    }
    if (!ALLOWED_THEMES.includes(theme_color)) {
      res.status(400);
      throw new Error('Invalid theme color');
    }

    const [setting] = await Promise.all([
      SystemSetting.findOneAndUpdate(
        { institution: req.institutionId, key: 'default_theme_color' },
        { $set: { value: theme_color } },
        { upsert: true, new: true }
      ),
      Institution.updateOne({ _id: req.institutionId }, { $set: { theme_color } })
    ]);

    res.json({
      success: true,
      message: 'Default institution theme color updated successfully',
      theme_color: setting.value
    });
  } catch (error) {
    next(error);
  }
});

// @desc    Get voice call settings (scoped to caller's institution)
// @route   GET /api/system/call-settings
// @access  Public
router.get('/call-settings', async (req, res, next) => {
  try {
    const instId = await resolveOptionalInstitutionId(req);
    const enabled = instId ? await getStudentCallsEnabled(instId) : true;
    res.json({ success: true, student_calls_enabled: enabled });
  } catch (error) {
    next(error);
  }
});

// @desc    Toggle student voice call initiation permission for caller's institution
// @route   PUT /api/system/call-settings
// @access  Private (SuperAdmin or Teacher)
router.put('/call-settings', protect, requireInstitution, authorize('SuperAdmin', 'Teacher'), async (req, res, next) => {
  try {
    const { student_calls_enabled } = req.body || {};
    if (typeof student_calls_enabled !== 'boolean') {
      res.status(400);
      throw new Error('student_calls_enabled boolean is required');
    }

    const [setting] = await Promise.all([
      SystemSetting.findOneAndUpdate(
        { institution: req.institutionId, key: 'student_calls_enabled' },
        { $set: { value: student_calls_enabled } },
        { upsert: true, new: true }
      ),
      Institution.updateOne({ _id: req.institutionId }, { $set: { 'settings.student_calls_enabled': student_calls_enabled } })
    ]);

    setStudentCallsEnabledCache(req.institutionId, Boolean(setting.value));

    res.json({
      success: true,
      message: setting.value ? 'Student voice calls enabled' : 'Student voice calls disabled',
      student_calls_enabled: Boolean(setting.value)
    });
  } catch (error) {
    next(error);
  }
});

// @desc    Get institution-wide default tuition fee billing mode ('prepaid' or 'postpaid')
// @route   GET /api/system/billing-mode
// @access  Private
router.get('/billing-mode', protect, requireInstitution, async (req, res, next) => {
  try {
    const billing_mode = await getCampusBillingMode(req.institutionId);
    res.json({ success: true, billing_mode });
  } catch (error) {
    next(error);
  }
});

// @desc    Update institution-wide default tuition fee billing mode
// @route   PUT /api/system/billing-mode
// @access  Private (SuperAdmin only)
router.put('/billing-mode', protect, requireInstitution, authorize('SuperAdmin'), async (req, res, next) => {
  try {
    const billing_mode = await setCampusBillingMode(req.body?.billing_mode, req.institutionId);
    await Institution.updateOne({ _id: req.institutionId }, { $set: { 'settings.fee_billing_mode': billing_mode } });
    res.json({
      success: true,
      billing_mode,
      message: `Campus fee billing mode updated to ${billing_mode.toUpperCase()}`
    });
  } catch (error) {
    next(error);
  }
});

export default router;
