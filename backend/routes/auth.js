import express from 'express';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import User from '../models/User.js';
import Student from '../models/Student.js';
import SpecialBatch from '../models/SpecialBatch.js';
import Institution from '../models/Institution.js';
import { protect, authorize, requireInstitution, serializeInstitution } from '../middleware/auth.js';
import { uploadToCloud, deleteFromCloud } from '../services/cloudStorage.js';
import { disconnectUserSockets } from '../config/socket.js';
import { verifyFileMagicBytes } from '../utils/fileValidation.js';
import { createLogger, normalizeIp } from '../utils/logger.js';

const authLog = createLogger('AUTH');

const router = express.Router();

const ALLOWED_ROLES = ['PlatformAdmin', 'SuperAdmin', 'Teacher', 'Student'];
const ALLOWED_AVATAR_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/gif',
  'image/webp'
]);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const uploadDir = path.join(__dirname, '../uploads/avatars');

if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `avatar-${crypto.randomUUID()}${ext}`);
  }
});

const fileFilter = (req, file, cb) => {
  const allowedExtensions = ['.png', '.jpg', '.jpeg', '.gif', '.webp'];
  const ext = path.extname(file.originalname).toLowerCase();
  const mime = (file.mimetype || '').split(';')[0].trim().toLowerCase();
  if (allowedExtensions.includes(ext) && ALLOWED_AVATAR_MIMES.has(mime)) {
    cb(null, true);
  } else {
    const err = new Error('Only image files (.png, .jpg, .jpeg, .gif, .webp) are allowed');
    err.statusCode = 400;
    cb(err, false);
  }
};

const uploadAvatar = multer({
  storage,
  fileFilter,
  limits: { fileSize: 10 * 1024 * 1024 } // 10 MB limit for high resolution pictures
});

// Generate Token with tokenVersion and institution context
const generateToken = (id, tokenVersion = 0, institutionId = null) => {
  const payload = { id, tv: tokenVersion };
  if (institutionId) payload.inst = String(institutionId);
  return jwt.sign(payload, process.env.JWT_SECRET, {
    expiresIn: '30d'
  });
};

const formatUserResponse = (u) => ({
  id: u._id,
  email: u.email,
  role: u.role,
  institution: u.institution?._id ? String(u.institution._id) : (u.institution ? String(u.institution) : null),
  studentProfile: u.studentProfile || null,
  profile_pic: u.profile_pic || null,
  theme_color: u.theme_color || null
});

// @desc    Public institution branding lookup by code
// @route   GET /api/auth/institution/:code
// @access  Public
router.get('/institution/:code', async (req, res, next) => {
  try {
    const cleanCode = String(req.params.code || '').trim().toUpperCase();
    if (!cleanCode) {
      return res.status(400).json({ success: false, message: 'Institution code is required' });
    }
    const inst = await Institution.findOne({ code: cleanCode, status: 'Active' })
      .select('code name tagline logo_url theme_color status')
      .lean();
    if (!inst) {
      return res.status(404).json({ success: false, message: 'No active institution found for this code' });
    }
    res.json({
      success: true,
      institution: {
        id: String(inst._id),
        code: inst.code,
        name: inst.name,
        tagline: inst.tagline || 'Institutional Intranet Portal',
        logo_url: inst.logo_url || null,
        theme_color: inst.theme_color || 'indigo'
      }
    });
  } catch (error) {
    next(error);
  }
});

// @desc    Register a new user (PlatformAdmin on empty DB, otherwise authenticated staff inside an institution)
// @route   POST /api/auth/register
// @access  Public (initial PlatformAdmin only) / Authenticated (subsequent users)
router.post('/register', async (req, res, next) => {
  try {
    const { email, password, role, class_level, roll_number, student_id } = req.body || {};

    if (typeof email !== 'string' || !email.trim()) {
      res.status(400);
      throw new Error('A valid email/login ID is required');
    }
    if (typeof password !== 'string' || password.length < 6 || password.trim().length < 6) {
      res.status(400);
      throw new Error('Password must be a string of at least 6 non-whitespace characters');
    }
    if (typeof role !== 'string' || !ALLOWED_ROLES.includes(role)) {
      res.status(400);
      throw new Error('Invalid user role');
    }

    const cleanEmail = email.trim().toLowerCase();
    const totalUsers = await User.countDocuments();
    let targetInstitution = null;

    if (totalUsers === 0) {
      if (role !== 'PlatformAdmin') {
        res.status(400);
        throw new Error('The first account registered in the system must be a PlatformAdmin');
      }
    } else {
      let token;
      if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
        token = req.headers.authorization.slice(7).trim();
      }

      if (!token) {
        res.status(401);
        throw new Error('Authentication token is required to create new user accounts');
      }

      let creator;
      try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        creator = await User.findById(decoded.id).populate('institution');
        if (creator && (decoded.tv ?? 0) !== (creator.tokenVersion || 0)) {
          creator = null;
        }
      } catch (err) {
        res.status(401);
        throw new Error('Not authorized, token failed');
      }

      if (!creator) {
        res.status(401);
        throw new Error('Authorized creator user not found');
      }

      if (role === 'PlatformAdmin') {
        res.status(403);
        throw new Error('Additional PlatformAdmin accounts cannot be created via this endpoint.');
      }

      if (creator.role === 'PlatformAdmin') {
        const rawInstHeader = req.headers['x-institution-id'];
        if (typeof rawInstHeader !== 'string' || !/^[0-9a-fA-F]{24}$/.test(rawInstHeader.trim())) {
          res.status(400);
          throw new Error('PlatformAdmin must specify a valid x-institution-id header.');
        }
        targetInstitution = await Institution.findById(rawInstHeader.trim());
        if (!targetInstitution) {
          res.status(404);
          throw new Error('Target institution not found.');
        }
      } else {
        targetInstitution = creator.institution;
        if (!targetInstitution || targetInstitution.status !== 'Active') {
          res.status(403);
          throw new Error('Institution is missing or suspended.');
        }
      }

      if (role === 'SuperAdmin') {
        if (creator.role !== 'PlatformAdmin') {
          res.status(403);
          throw new Error('Only a PlatformAdmin can create an institution SuperAdmin.');
        }
        const existingAdmin = await User.findOne({ institution: targetInstitution._id, role: 'SuperAdmin' });
        if (existingAdmin) {
          res.status(400);
          throw new Error('This institution already has a SuperAdmin account.');
        }
      }

      if (role === 'Teacher' && creator.role !== 'SuperAdmin' && creator.role !== 'PlatformAdmin') {
        res.status(403);
        throw new Error('Only a SuperAdmin can register Teacher accounts');
      }

      if (role === 'Student' && creator.role !== 'SuperAdmin' && creator.role !== 'Teacher' && creator.role !== 'PlatformAdmin') {
        res.status(403);
        throw new Error('Only a SuperAdmin or Teacher can register Student accounts');
      }

      if (role === 'Teacher') {
        const teacherCount = await User.countDocuments({ institution: targetInstitution._id, role: 'Teacher' });
        const maxTeachers = targetInstitution.limits?.max_teachers ?? 50;
        if (teacherCount >= maxTeachers) {
          res.status(403);
          throw new Error(`Teacher limit reached (${maxTeachers}) for ${targetInstitution.name}. Upgrade plan to add more.`);
        }
      }
    }

    const instId = targetInstitution ? targetInstitution._id : null;
    const userExists = await User.findOne({ institution: instId, email: cleanEmail });
    if (userExists) {
      res.status(400);
      throw new Error('User already exists in this institution');
    }

    let studentProfile = null;
    if (role === 'Student') {
      let student = null;
      const cleanStudentId = typeof student_id === 'string' ? student_id.trim() : '';
      if (cleanStudentId) {
        if (!/^[0-9a-fA-F]{24}$/.test(cleanStudentId)) {
          res.status(400);
          throw new Error('Invalid student_id provided for account binding');
        }
        student = await Student.findOne({ _id: cleanStudentId, institution: instId });
        if (!student) {
          res.status(400);
          throw new Error('Selected student profile was not found in this institution');
        }
        if (student.status !== 'Active') {
          res.status(400);
          throw new Error('Cannot bind login account to an inactive or graduated student profile');
        }
      } else {
        if (typeof class_level !== 'string' || !class_level.trim() || typeof roll_number !== 'string' || !roll_number.trim()) {
          res.status(400);
          throw new Error('Student account registration requires valid student_id or (class_level and roll_number)');
        }

        const cleanClass = class_level.trim().toUpperCase();
        const cleanRoll = roll_number.trim();

        student = await Student.findOne({ institution: instId, class_level: cleanClass, roll_number: cleanRoll });
        if (!student) {
          res.status(400);
          throw new Error(`No student profile found for Class ${cleanClass} and Roll No ${cleanRoll}. Please consult your Admin/Teacher.`);
        }
        if (student.status !== 'Active') {
          res.status(400);
          throw new Error('Cannot bind login account to an inactive or graduated student profile');
        }
      }

      const profileClaimed = await User.findOne({ studentProfile: student._id });
      if (profileClaimed) {
        res.status(400);
        throw new Error('This student profile is already registered to another user account');
      }
      studentProfile = student._id;
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    const user = await User.create({
      institution: instId,
      email: cleanEmail,
      password: hashedPassword,
      role,
      studentProfile
    });

    const populatedUser = await User.findById(user._id).populate('studentProfile').populate('institution');

    res.status(201).json({
      success: true,
      token: generateToken(user._id, user.tokenVersion || 0, instId),
      user: formatUserResponse(populatedUser),
      institution: serializeInstitution(targetInstitution)
    });
  } catch (error) {
    next(error);
  }
});

// @desc    Authenticate user & get token (supports optional institution_code disambiguation)
// @route   POST /api/auth/login
// @access  Public
router.post('/login', async (req, res, next) => {
  try {
    const { email, password, institution_code } = req.body || {};

    if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
      res.status(400);
      throw new Error('Please provide a valid email and password');
    }

    const cleanEmail = email.trim().toLowerCase();
    const cleanCode = typeof institution_code === 'string' ? institution_code.trim().toUpperCase() : '';

    let user = null;
    if (cleanCode === 'PLATFORM') {
      user = await User.findOne({ email: cleanEmail, role: 'PlatformAdmin' })
        .populate('studentProfile')
        .populate('institution');
    } else if (cleanCode) {
      const inst = await Institution.findOne({ code: cleanCode });
      if (!inst) {
        authLog.warn('Login failed: unknown institution code', { code: cleanCode, email: cleanEmail, ip: normalizeIp(req.ip) });
        res.status(401);
        throw new Error('Invalid institution code, email, or password');
      }
      user = await User.findOne({ email: cleanEmail, institution: inst._id })
        .populate('studentProfile')
        .populate('institution');
    } else {
      const candidates = await User.find({ email: cleanEmail })
        .populate('studentProfile')
        .populate('institution');

      if (candidates.length === 0) {
        authLog.warn('Login failed: unknown email', { email: cleanEmail, ip: normalizeIp(req.ip), reqId: req.requestId });
        res.status(401);
        throw new Error('Invalid email or password');
      }

      if (candidates.length === 1) {
        user = candidates[0];
      } else {
        // Verify which matching accounts share the supplied password before returning disambiguation options
        const matched = [];
        for (const cand of candidates) {
          if (await bcrypt.compare(password, cand.password)) {
            matched.push(cand);
          }
        }
        if (matched.length === 0) {
          authLog.warn('Login failed: wrong password (multi-match)', { email: cleanEmail, ip: normalizeIp(req.ip), reqId: req.requestId });
          res.status(401);
          throw new Error('Invalid email or password');
        }
        if (matched.length === 1) {
          user = matched[0];
        } else {
          const activeMatches = matched.filter(c => c.role === 'PlatformAdmin' || c.institution?.status === 'Active');
          if (activeMatches.length === 0) {
            res.status(403);
            throw new Error('This institution is currently suspended. Please contact platform support.');
          }
          if (activeMatches.length === 1) {
            user = activeMatches[0];
          } else {
            return res.status(409).json({
              success: false,
              requires_institution_code: true,
              message: 'Multiple institutions match this account. Please select your institution code.',
              institutions: activeMatches.map(c => (
                c.role === 'PlatformAdmin'
                  ? {
                      code: 'PLATFORM',
                      name: 'EduStride Platform Console',
                      logo_url: null,
                      theme_color: 'indigo'
                    }
                  : {
                      code: c.institution.code,
                      name: c.institution.name,
                      logo_url: c.institution.logo_url || null,
                      theme_color: c.institution.theme_color || 'indigo'
                    }
              ))
            });
          }
        }
      }
    }

    if (!user) {
      authLog.warn('Login failed: account not found', { email: cleanEmail, code: cleanCode || null, ip: normalizeIp(req.ip), reqId: req.requestId });
      res.status(401);
      throw new Error('Invalid email or password');
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      authLog.warn('Login failed: wrong password', { email: cleanEmail, role: user.role, ip: normalizeIp(req.ip), reqId: req.requestId });
      res.status(401);
      throw new Error('Invalid email or password');
    }

    if (user.role !== 'PlatformAdmin') {
      if (!user.institution) {
        res.status(403);
        throw new Error('Account is not linked to any institution. Please contact support.');
      }
      if (user.institution.status !== 'Active') {
        authLog.warn('Login blocked: suspended institution', { email: cleanEmail, inst: user.institution.code, ip: normalizeIp(req.ip) });
        res.status(403);
        throw new Error('This institution is currently suspended. Please contact platform support.');
      }
    }

    if (user.role === 'Student' && (!user.studentProfile || user.studentProfile.status !== 'Active')) {
      authLog.warn('Login blocked: inactive or unlinked student', { email: cleanEmail, ip: normalizeIp(req.ip), reqId: req.requestId });
      res.status(403);
      throw new Error('This student account is inactive or graduated. Please contact administration.');
    }

    authLog.info('Login success', {
      email: user.email,
      role: user.role,
      inst: user.institution?.code || 'PLATFORM',
      ip: normalizeIp(req.ip)
    });

    res.json({
      success: true,
      token: generateToken(user._id, user.tokenVersion || 0, user.institution?._id || null),
      user: formatUserResponse(user),
      institution: serializeInstitution(user.institution)
    });
  } catch (error) {
    next(error);
  }
});

// @desc    Logout current user and revoke active tokens/sockets
// @route   POST /api/auth/logout
// @access  Private
router.post('/logout', protect, async (req, res, next) => {
  try {
    await User.findByIdAndUpdate(req.user.id, { $inc: { tokenVersion: 1 } });
    disconnectUserSockets(req.user.id);
    authLog.info('Logout', { email: req.user.email, role: req.user.role });
    res.json({ success: true, message: 'Logged out and session revoked successfully' });
  } catch (error) {
    next(error);
  }
});

// @desc    Get current user profile (+ active institution context)
// @route   GET /api/auth/me
// @access  Private
router.get('/me', protect, async (req, res, next) => {
  try {
    const user = await User.findById(req.user.id).populate('studentProfile').populate('institution');
    if (!user) {
      res.status(404);
      throw new Error('User not found');
    }
    res.json({
      success: true,
      user: formatUserResponse(user),
      institution: serializeInstitution(req.institution || user.institution)
    });
  } catch (error) {
    next(error);
  }
});

// @desc    Check if system has been initialized
// @route   GET /api/auth/init-status
// @access  Public
router.get('/init-status', async (req, res, next) => {
  try {
    const [totalUsers, hasPlatformAdmin] = await Promise.all([
      User.countDocuments(),
      User.exists({ role: 'PlatformAdmin' })
    ]);
    res.json({
      success: true,
      initialized: totalUsers > 0,
      hasPlatformAdmin: Boolean(hasPlatformAdmin)
    });
  } catch (error) {
    next(error);
  }
});

// @desc    Upload profile picture
// @route   PUT /api/auth/profile-pic
// @access  Private
router.put('/profile-pic', protect, uploadAvatar.single('avatar'), async (req, res, next) => {
  let uploadedCloudUrl = null;
  try {
    if (!req.file) {
      res.status(400);
      throw new Error('Please upload an image file');
    }

    if (!verifyFileMagicBytes(req.file.path, req.file.originalname)) {
      res.status(400);
      throw new Error('Uploaded file content does not match a valid image signature');
    }

    const user = await User.findById(req.user.id);
    if (!user) {
      if (fs.existsSync(req.file.path)) {
        fs.unlinkSync(req.file.path);
      }
      res.status(404);
      throw new Error('User not found');
    }

    const oldProfilePic = user.profile_pic;
    uploadedCloudUrl = await uploadToCloud(req.file.path, 'avatars');
    user.profile_pic = uploadedCloudUrl;
    await user.save();

    // Only delete old profile picture after DB save succeeds
    if (oldProfilePic && oldProfilePic !== uploadedCloudUrl) {
      await deleteFromCloud(oldProfilePic);
    }

    res.json({
      success: true,
      message: 'Profile picture updated successfully',
      profile_pic: user.profile_pic
    });
  } catch (error) {
    // Clean up newly uploaded asset if save failed
    if (uploadedCloudUrl) {
      await deleteFromCloud(uploadedCloudUrl).catch(() => {});
    } else if (req.file && fs.existsSync(req.file.path)) {
      try { fs.unlinkSync(req.file.path); } catch { /* ignore */ }
    }
    next(error);
  }
});

// @desc    Update a user's theme color preference
// @route   PUT /api/auth/theme
// @access  Private
router.put('/theme', protect, async (req, res, next) => {
  try {
    const { theme_color } = req.body || {};
    if (theme_color === undefined) {
      res.status(400);
      throw new Error('Theme color preference is required');
    }

    if (theme_color !== null) {
      const allowedColors = ['indigo', 'emerald', 'amber', 'rose', 'violet', 'cyan'];
      if (!allowedColors.includes(theme_color)) {
        res.status(400);
        throw new Error('Invalid theme color selection');
      }
    }

    const userObj = await User.findById(req.user.id);
    if (!userObj) {
      res.status(404);
      throw new Error('User account not found');
    }

    userObj.theme_color = theme_color;
    await userObj.save();

    res.json({
      success: true,
      message: 'User color theme preference updated successfully',
      theme_color: userObj.theme_color
    });
  } catch (error) {
    next(error);
  }
});

// @desc    Change user password
// @route   PUT /api/auth/change-password
// @access  Private
router.put('/change-password', protect, async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    if (typeof currentPassword !== 'string' || typeof newPassword !== 'string' || !currentPassword || !newPassword) {
      res.status(400);
      throw new Error('Please provide both current and new passwords');
    }

    if (newPassword.length < 6 || newPassword.trim().length < 6) {
      res.status(400);
      throw new Error('New password must be at least 6 non-whitespace characters long');
    }

    const user = await User.findById(req.user.id);
    if (!user) {
      res.status(404);
      throw new Error('User not found');
    }

    // Check current password
    const isMatch = await bcrypt.compare(currentPassword, user.password);
    if (!isMatch) {
      res.status(401);
      throw new Error('Current password is incorrect');
    }

    // Hash new password and invalidate all older sessions (including active WebSockets)
    const salt = await bcrypt.genSalt(10);
    user.password = await bcrypt.hash(newPassword, salt);
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    await user.save();
    disconnectUserSockets(user._id);
    authLog.info('Password changed', { email: user.email, role: user.role });

    res.json({
      success: true,
      message: 'Password changed successfully',
      token: generateToken(user._id, user.tokenVersion, user.institution || null)
    });
  } catch (error) {
    next(error);
  }
});

// @desc    Get all teachers
// @route   GET /api/auth/teachers
// @access  Private (SuperAdmin only)
router.get('/teachers', protect, requireInstitution, authorize('SuperAdmin'), async (req, res, next) => {
  try {
    const teachers = await User.find({ institution: req.institutionId, role: 'Teacher' }).select('-password');
    res.json({
      success: true,
      data: teachers
    });
  } catch (error) {
    next(error);
  }
});

// @desc    Delete a teacher
// @route   DELETE /api/auth/teachers/:id
// @access  Private (SuperAdmin only)
router.delete('/teachers/:id', protect, requireInstitution, authorize('SuperAdmin'), async (req, res, next) => {
  try {
    const teacher = await User.findOne({ _id: req.params.id, institution: req.institutionId });
    if (!teacher) {
      res.status(404);
      throw new Error('Teacher not found');
    }
    if (teacher.role !== 'Teacher') {
      res.status(400);
      throw new Error('User is not a teacher');
    }

    // Prevent deleting a teacher who owns active SpecialBatch records
    const activeBatchCount = await SpecialBatch.countDocuments({
      institution: req.institutionId,
      instructor: teacher._id,
      status: 'Active'
    });
    if (activeBatchCount > 0) {
      res.status(400);
      throw new Error(`Cannot delete teacher because they are assigned as instructor for ${activeBatchCount} active special batch(es). Please reassign or archive those batches first.`);
    }

    const oldPic = teacher.profile_pic;
    await User.findOneAndDelete({ _id: req.params.id, institution: req.institutionId });
    disconnectUserSockets(req.params.id);
    if (oldPic) {
      await deleteFromCloud(oldPic).catch(() => {});
    }
    res.json({
      success: true,
      message: 'Teacher deleted successfully'
    });
  } catch (error) {
    next(error);
  }
});

// @desc    Get all student user accounts
// @route   GET /api/auth/students
// @access  Private (SuperAdmin & Teacher)
router.get('/students', protect, requireInstitution, authorize('SuperAdmin', 'Teacher'), async (req, res, next) => {
  try {
    const students = await User.find({ institution: req.institutionId, role: 'Student' })
      .populate('studentProfile')
      .select('-password');
    res.json({
      success: true,
      data: students
    });
  } catch (error) {
    next(error);
  }
});

// @desc    Delete a student user account
// @route   DELETE /api/auth/students/:id
// @access  Private (SuperAdmin & Teacher)
router.delete('/students/:id', protect, requireInstitution, authorize('SuperAdmin', 'Teacher'), async (req, res, next) => {
  try {
    const studentUser = await User.findOne({ _id: req.params.id, institution: req.institutionId });
    if (!studentUser) {
      res.status(404);
      throw new Error('Student account not found');
    }
    if (studentUser.role !== 'Student') {
      res.status(400);
      throw new Error('User is not a student');
    }
    const oldPic = studentUser.profile_pic;
    await User.findOneAndDelete({ _id: req.params.id, institution: req.institutionId });
    disconnectUserSockets(req.params.id);
    if (oldPic) {
      await deleteFromCloud(oldPic).catch(() => {});
    }
    res.json({
      success: true,
      message: 'Student account deleted successfully'
    });
  } catch (error) {
    next(error);
  }
});

// @desc    Update a student's email/login ID
// @route   PUT /api/auth/students/:id/email
// @access  Private (SuperAdmin & Teacher)
router.put('/students/:id/email', protect, requireInstitution, authorize('SuperAdmin', 'Teacher'), async (req, res, next) => {
  try {
    const { email } = req.body || {};
    if (typeof email !== 'string' || !email.trim()) {
      res.status(400);
      throw new Error('Valid Email/Login ID is required');
    }

    const cleanEmail = email.trim().toLowerCase();

    const studentUser = await User.findOne({ _id: req.params.id, institution: req.institutionId });
    if (!studentUser) {
      res.status(404);
      throw new Error('Student account not found');
    }
    if (studentUser.role !== 'Student') {
      res.status(400);
      throw new Error('User is not a student');
    }

    // Check if email is already taken within this institution
    const existingUser = await User.findOne({ institution: req.institutionId, email: cleanEmail });
    if (existingUser && existingUser._id.toString() !== req.params.id) {
      res.status(400);
      throw new Error('Email is already in use by another user in this institution');
    }

    studentUser.email = cleanEmail;
    studentUser.tokenVersion = (studentUser.tokenVersion || 0) + 1;
    await studentUser.save();
    disconnectUserSockets(studentUser._id);

    res.json({
      success: true,
      message: 'Student login ID/email updated successfully',
      data: {
        id: studentUser._id,
        email: studentUser.email
      }
    });
  } catch (error) {
    next(error);
  }
});

// @desc    Reset password of any user by Admin (without needing old password)
// @route   PUT /api/auth/users/:id/reset-password
// @access  Private (SuperAdmin & Teacher)
const handleAdminResetPassword = async (req, res, next) => {
  try {
    const { newPassword } = req.body || {};

    if (typeof newPassword !== 'string' || newPassword.length < 6 || newPassword.trim().length < 6) {
      res.status(400);
      throw new Error('New password must be at least 6 non-whitespace characters long');
    }

    const targetUser = await User.findOne({ _id: req.params.id, institution: req.institutionId });
    if (!targetUser) {
      res.status(404);
      throw new Error('Target user account not found');
    }

    // Role-based authorization check:
    // SuperAdmin / PlatformAdmin can reset password for any user inside the institution.
    // Teacher can only reset password for Student users.
    if (req.user.role !== 'SuperAdmin' && req.user.role !== 'PlatformAdmin') {
      if (targetUser.role !== 'Student') {
        res.status(403);
        throw new Error('Teachers are only permitted to reset passwords for Student accounts');
      }
    }

    // Hash the new password and immediately invalidate existing tokens & live sockets
    const salt = await bcrypt.genSalt(10);
    targetUser.password = await bcrypt.hash(newPassword, salt);
    targetUser.tokenVersion = (targetUser.tokenVersion || 0) + 1;
    await targetUser.save();
    disconnectUserSockets(targetUser._id);
    authLog.info('Admin password reset', { target: targetUser.email, targetRole: targetUser.role, by: req.user.email });

    res.json({
      success: true,
      message: `Password for ${targetUser.email} reset successfully`
    });
  } catch (error) {
    next(error);
  }
};

router.put('/users/:id/reset-password', protect, requireInstitution, authorize('SuperAdmin', 'Teacher'), handleAdminResetPassword);
router.put('/reset-password/:id', protect, requireInstitution, authorize('SuperAdmin', 'Teacher'), handleAdminResetPassword);

export default router;
