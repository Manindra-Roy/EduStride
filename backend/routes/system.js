import express from 'express';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import { protect, authorize } from '../middleware/auth.js';
import SystemSetting from '../models/SystemSetting.js';
import { getStudentCallsEnabled, setStudentCallsEnabledCache } from '../config/socket.js';
import { getCampusBillingMode, setCampusBillingMode } from '../services/billingService.js';

const router = express.Router();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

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

// @desc    Get default system theme color
// @route   GET /api/system/theme
// @access  Public
router.get('/theme', async (req, res, next) => {
  try {
    const setting = await SystemSetting.findOne({ key: 'default_theme_color' });
    const defaultColor = setting ? setting.value : 'indigo';
    res.json({ success: true, theme_color: defaultColor });
  } catch (error) {
    next(error);
  }
});

// @desc    Set default system theme color
// @route   PUT /api/system/theme
// @access  Private (SuperAdmin or Teacher)
router.put('/theme', protect, authorize('SuperAdmin', 'Teacher'), async (req, res, next) => {
  try {
    const { theme_color } = req.body || {};
    if (!theme_color) {
      res.status(400);
      throw new Error('Theme color is required');
    }

    const allowedColors = ['indigo', 'emerald', 'amber', 'rose', 'violet', 'cyan'];
    if (!allowedColors.includes(theme_color)) {
      res.status(400);
      throw new Error('Invalid theme color');
    }

    const setting = await SystemSetting.findOneAndUpdate(
      { key: 'default_theme_color' },
      { $set: { value: theme_color } },
      { upsert: true, new: true }
    );

    res.json({
      success: true,
      message: 'Default system theme color updated successfully',
      theme_color: setting.value
    });
  } catch (error) {
    next(error);
  }
});

// @desc    Get voice call settings (whether students can initiate calls)
// @route   GET /api/system/call-settings
// @access  Public
router.get('/call-settings', async (req, res, next) => {
  try {
    const enabled = await getStudentCallsEnabled();
    res.json({ success: true, student_calls_enabled: enabled });
  } catch (error) {
    next(error);
  }
});

// @desc    Toggle student voice call initiation permission
// @route   PUT /api/system/call-settings
// @access  Private (SuperAdmin or Teacher)
router.put('/call-settings', protect, authorize('SuperAdmin', 'Teacher'), async (req, res, next) => {
  try {
    const { student_calls_enabled } = req.body || {};
    if (typeof student_calls_enabled !== 'boolean') {
      res.status(400);
      throw new Error('student_calls_enabled boolean is required');
    }

    const setting = await SystemSetting.findOneAndUpdate(
      { key: 'student_calls_enabled' },
      { $set: { value: student_calls_enabled } },
      { upsert: true, new: true }
    );

    setStudentCallsEnabledCache(Boolean(setting.value));

    res.json({
      success: true,
      message: setting.value ? 'Student voice calls enabled' : 'Student voice calls disabled',
      student_calls_enabled: Boolean(setting.value)
    });
  } catch (error) {
    next(error);
  }
});

// @desc    Get campus-wide default tuition fee billing mode ('prepaid' or 'postpaid')
// @route   GET /api/system/billing-mode
// @access  Private
router.get('/billing-mode', protect, async (req, res, next) => {
  try {
    const billing_mode = await getCampusBillingMode();
    res.json({ success: true, billing_mode });
  } catch (error) {
    next(error);
  }
});

// @desc    Update campus-wide default tuition fee billing mode
// @route   PUT /api/system/billing-mode
// @access  Private (SuperAdmin only)
router.put('/billing-mode', protect, authorize('SuperAdmin'), async (req, res, next) => {
  try {
    const billing_mode = await setCampusBillingMode(req.body?.billing_mode);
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
