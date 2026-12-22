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
import { protect, authorize } from '../middleware/auth.js';
import { uploadToCloud, deleteFromCloud } from '../services/cloudStorage.js';
import { disconnectUserSockets } from '../config/socket.js';
import { verifyFileMagicBytes } from '../utils/fileValidation.js';
import { createLogger, normalizeIp } from '../utils/logger.js';

const authLog = createLogger('AUTH');

const router = express.Router();

const ALLOWED_ROLES = ['SuperAdmin', 'Teacher', 'Student'];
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

// Generate Token with tokenVersion for immediate revocation on password changes
const generateToken = (id, tokenVersion = 0) => {
  return jwt.sign({ id, tv: tokenVersion }, process.env.JWT_SECRET, {
    expiresIn: '30d'
  });
};

// @desc    Register a new user
// @route   POST /api/auth/register
// @access  Public (initial SuperAdmin) / Authenticated (subsequent users)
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

    if (totalUsers === 0) {
      // System Initialization: Only the first SuperAdmin can register
      if (role !== 'SuperAdmin') {
        res.status(400);
        throw new Error('The first account registered in the system must be a SuperAdmin');
      }
    } else {
      // Enforce creation permissions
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
        creator = await User.findById(decoded.id);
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

      // Enforce single SuperAdmin rule
      if (role === 'SuperAdmin') {
        res.status(400);
        throw new Error('A SuperAdmin account has already been registered. Only one SuperAdmin is allowed in this system.');
      }

      // SuperAdmin only can make Teacher accounts
      if (role === 'Teacher' && creator.role !== 'SuperAdmin') {
        res.status(403);
        throw new Error('Only a SuperAdmin can register Teacher accounts');
      }

      // SuperAdmin and Teacher can make Student accounts
      if (role === 'Student' && creator.role !== 'SuperAdmin' && creator.role !== 'Teacher') {
        res.status(403);
        throw new Error('Only a SuperAdmin or Teacher can register Student accounts');
      }
    }

    // Check if user exists
    const userExists = await User.findOne({ email: cleanEmail });
    if (userExists) {
      res.status(400);
      throw new Error('User already exists');
    }

    let studentProfile = null;

    // If student, link to existing profile by student_id (preferred) or (class_level, roll_number)
    if (role === 'Student') {
      let student = null;
      const cleanStudentId = typeof student_id === 'string' ? student_id.trim() : '';
      if (cleanStudentId) {
        if (!/^[0-9a-fA-F]{24}$/.test(cleanStudentId)) {
          res.status(400);
          throw new Error('Invalid student_id provided for account binding');
        }
        student = await Student.findById(cleanStudentId);
        if (!student) {
          res.status(400);
          throw new Error('Selected student profile was not found');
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

        student = await Student.findOne({ class_level: cleanClass, roll_number: cleanRoll });
        if (!student) {
          res.status(400);
          throw new Error(`No student profile found for Class ${cleanClass} and Roll No ${cleanRoll}. Please consult your Admin/Teacher.`);
        }
        if (student.status !== 'Active') {
          res.status(400);
          throw new Error('Cannot bind login account to an inactive or graduated student profile');
        }
      }

      // Check if profile is already claimed
      const profileClaimed = await User.findOne({ studentProfile: student._id });
      if (profileClaimed) {
        res.status(400);
        throw new Error('This student profile is already registered to another user account');
      }
      studentProfile = student._id;
    }

    // Hash password
    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    // Create user
    const user = await User.create({
      email: cleanEmail,
      password: hashedPassword,
      role,
      studentProfile
    });

    const populatedUser = await User.findById(user._id).populate('studentProfile');

    res.status(201).json({
      success: true,
      token: generateToken(user._id, user.tokenVersion || 0),
      user: {
        id: populatedUser._id,
        email: populatedUser.email,
        role: populatedUser.role,
        studentProfile: populatedUser.studentProfile,
        profile_pic: populatedUser.profile_pic,
        theme_color: populatedUser.theme_color
      }
    });
  } catch (error) {
    next(error);
  }
});

// @desc    Authenticate user & get token
// @route   POST /api/auth/login
// @access  Public
router.post('/login', async (req, res, next) => {
  try {
    const { email, password } = req.body || {};

    if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
      res.status(400);
      throw new Error('Please provide a valid email and password');
    }

    const cleanEmail = email.trim().toLowerCase();
    const user = await User.findOne({ email: cleanEmail }).populate('studentProfile');
    if (!user) {
      authLog.warn('Login failed: unknown email', { email: cleanEmail, ip: normalizeIp(req.ip), reqId: req.requestId });
      res.status(401);
      throw new Error('Invalid email or password');
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      authLog.warn('Login failed: wrong password', { email: cleanEmail, role: user.role, ip: normalizeIp(req.ip), reqId: req.requestId });
      res.status(401);
      throw new Error('Invalid email or password');
    }

    if (user.role === 'Student' && (!user.studentProfile || user.studentProfile.status !== 'Active')) {
      authLog.warn('Login blocked: inactive or unlinked student', { email: cleanEmail, ip: normalizeIp(req.ip), reqId: req.requestId });
      res.status(403);
      throw new Error('This student account is inactive or graduated. Please contact administration.');
    }

    authLog.info('Login success', { email: user.email, role: user.role, ip: normalizeIp(req.ip) });

    res.json({
      success: true,
      token: generateToken(user._id, user.tokenVersion || 0),
      user: {
        id: user._id,
        email: user.email,
        role: user.role,
        studentProfile: user.studentProfile,
        profile_pic: user.profile_pic,
        theme_color: user.theme_color
      }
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

// @desc    Get current user profile
// @route   GET /api/auth/me
// @access  Private
router.get('/me', protect, async (req, res, next) => {
  try {
    const user = await User.findById(req.user.id).populate('studentProfile');
    if (!user) {
      res.status(404);
      throw new Error('User not found');
    }
    res.json({
      success: true,
      user: {
        id: user._id,
        email: user.email,
        role: user.role,
        studentProfile: user.studentProfile,
        profile_pic: user.profile_pic,
        theme_color: user.theme_color
      }
    });
  } catch (error) {
    next(error);
  }
});

// @desc    Check if system has been initialized with a SuperAdmin
// @route   GET /api/auth/init-status
// @access  Public
router.get('/init-status', async (req, res, next) => {
  try {
    const superAdminExists = await User.findOne({ role: 'SuperAdmin' });
    res.json({
      success: true,
      initialized: !!superAdminExists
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
      token: generateToken(user._id, user.tokenVersion)
    });
  } catch (error) {
    next(error);
  }
});

// @desc    Get all teachers
// @route   GET /api/auth/teachers
// @access  Private (SuperAdmin only)
router.get('/teachers', protect, authorize('SuperAdmin'), async (req, res, next) => {
  try {
    const teachers = await User.find({ role: 'Teacher' }).select('-password');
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
router.delete('/teachers/:id', protect, authorize('SuperAdmin'), async (req, res, next) => {
  try {
    const teacher = await User.findById(req.params.id);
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
      instructor: teacher._id,
      status: 'Active'
    });
    if (activeBatchCount > 0) {
      res.status(400);
      throw new Error(`Cannot delete teacher because they are assigned as instructor for ${activeBatchCount} active special batch(es). Please reassign or archive those batches first.`);
    }

    const oldPic = teacher.profile_pic;
    await User.findByIdAndDelete(req.params.id);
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
router.get('/students', protect, authorize('SuperAdmin', 'Teacher'), async (req, res, next) => {
  try {
    const students = await User.find({ role: 'Student' })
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
router.delete('/students/:id', protect, authorize('SuperAdmin', 'Teacher'), async (req, res, next) => {
  try {
    const studentUser = await User.findById(req.params.id);
    if (!studentUser) {
      res.status(404);
      throw new Error('Student account not found');
    }
    if (studentUser.role !== 'Student') {
      res.status(400);
      throw new Error('User is not a student');
    }
    const oldPic = studentUser.profile_pic;
    await User.findByIdAndDelete(req.params.id);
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
router.put('/students/:id/email', protect, authorize('SuperAdmin', 'Teacher'), async (req, res, next) => {
  try {
    const { email } = req.body || {};
    if (typeof email !== 'string' || !email.trim()) {
      res.status(400);
      throw new Error('Valid Email/Login ID is required');
    }

    const cleanEmail = email.trim().toLowerCase();

    const studentUser = await User.findById(req.params.id);
    if (!studentUser) {
      res.status(404);
      throw new Error('Student account not found');
    }
    if (studentUser.role !== 'Student') {
      res.status(400);
      throw new Error('User is not a student');
    }

    // Check if email is already taken
    const existingUser = await User.findOne({ email: cleanEmail });
    if (existingUser && existingUser._id.toString() !== req.params.id) {
      res.status(400);
      throw new Error('Email is already in use by another user');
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

    const targetUser = await User.findById(req.params.id);
    if (!targetUser) {
      res.status(404);
      throw new Error('Target user account not found');
    }

    // Role-based authorization check:
    // SuperAdmin can reset password for any user.
    // Teacher can only reset password for Student users.
    if (req.user.role !== 'SuperAdmin') {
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

router.put('/users/:id/reset-password', protect, authorize('SuperAdmin', 'Teacher'), handleAdminResetPassword);
router.put('/reset-password/:id', protect, authorize('SuperAdmin', 'Teacher'), handleAdminResetPassword);

export default router;
