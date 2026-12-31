import express from 'express';
import crypto from 'crypto';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import StudyMaterial from '../models/StudyMaterial.js';
import Student from '../models/Student.js';
import { protect, authorize, requireInstitution } from '../middleware/auth.js';
import { uploadToCloud, deleteFromCloud } from '../services/cloudStorage.js';
import { emitToInstitutionRoom } from '../config/socket.js';
import { verifyFileMagicBytes } from '../utils/fileValidation.js';

const router = express.Router();

router.use(protect, requireInstitution);

const ALLOWED_MATERIAL_MIMES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
  'image/png',
  'image/jpeg',
  'image/jpg'
]);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Ensure uploads directory exists
const uploadDir = path.join(__dirname, '../uploads');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

// Multer Storage Configuration
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${file.fieldname}-${crypto.randomUUID()}${ext}`);
  }
});

// File filter (accept PDF, Word, images, text — validates both extension & MIME type)
const fileFilter = (req, file, cb) => {
  const allowedExtensions = ['.pdf', '.doc', '.docx', '.txt', '.png', '.jpg', '.jpeg'];
  const ext = path.extname(file.originalname).toLowerCase();
  const mime = (file.mimetype || '').split(';')[0].trim().toLowerCase();
  if (allowedExtensions.includes(ext) && ALLOWED_MATERIAL_MIMES.has(mime)) {
    cb(null, true);
  } else {
    const err = new Error('Only document files (.pdf, .doc, .docx, .txt) and images are allowed');
    err.statusCode = 400;
    cb(err, false);
  }
};

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: 10 * 1024 * 1024 } // 10 MB limit
});

// @desc    Get study materials (with filters for student/class)
// @route   GET /api/study-materials
// @access  Private
router.get('/', async (req, res, next) => {
  try {
    const { class_level, subject } = req.query;
    const query = { institution: req.institutionId };

    if (req.user.role === 'Student') {
      query.status = { $ne: 'Drafting' };
      if (req.user.studentProfile) {
        const student = await Student.findOne({ _id: req.user.studentProfile, institution: req.institutionId });
        if (student) {
          query.class_level = student.class_level;
        } else {
          return res.json({ success: true, data: [] });
        }
      } else {
        return res.json({ success: true, data: [] });
      }
    } else if (typeof class_level === 'string' && class_level.trim() && class_level.trim().toUpperCase() !== 'ALL') {
      query.class_level = class_level.trim().toUpperCase();
    }

    if (typeof subject === 'string' && subject.trim()) {
      query.subject = subject.trim();
    }

    const materials = await StudyMaterial.find(query).sort({ uploaded_at: -1 });
    res.json({ success: true, data: materials });
  } catch (error) {
    next(error);
  }
});

// @desc    Upload new study material
// @route   POST /api/study-materials/upload
// @access  Private (Admin/Teacher)
router.post('/upload', authorize('SuperAdmin', 'Teacher'), upload.single('file'), async (req, res, next) => {
  let uploadedFileUrl = null;
  try {
    if (!req.file) {
      res.status(400);
      throw new Error('Please upload a file');
    }

    if (!verifyFileMagicBytes(req.file.path, req.file.originalname)) {
      res.status(400);
      throw new Error('Uploaded file content does not match its declared file type');
    }

    const { class_level, subject, chapter_name, status } = req.body || {};
    if (
      typeof class_level !== 'string' || !class_level.trim() ||
      typeof subject !== 'string' || !subject.trim() ||
      typeof chapter_name !== 'string' || !chapter_name.trim()
    ) {
      if (fs.existsSync(req.file.path)) {
        fs.unlinkSync(req.file.path);
      }
      res.status(400);
      throw new Error('Please provide class_level, subject, and chapter_name');
    }

    const cleanClass = class_level.trim().toUpperCase();
    const cleanSubject = subject.trim();
    const cleanChapter = chapter_name.trim();

    uploadedFileUrl = await uploadToCloud(req.file.path, 'handouts');

    const material = await StudyMaterial.create({
      institution: req.institutionId,
      class_level: cleanClass,
      subject: cleanSubject,
      chapter_name: cleanChapter,
      status: typeof status === 'string' && status.trim() ? status.trim() : 'Drafting',
      file_url: uploadedFileUrl,
      file_name: req.file.originalname
    });

    if (material.status !== 'Drafting') {
      emitToInstitutionRoom(req.institutionId, cleanClass, 'new_study_material', {
        class_level: cleanClass,
        subject: cleanSubject,
        chapter_name: cleanChapter,
        file_name: req.file.originalname,
        material
      });
    }

    res.status(201).json({
      success: true,
      data: material
    });
  } catch (error) {
    if (uploadedFileUrl) {
      await deleteFromCloud(uploadedFileUrl).catch(() => {});
    } else if (req.file && fs.existsSync(req.file.path)) {
      try { fs.unlinkSync(req.file.path); } catch { /* ignore */ }
    }
    next(error);
  }
});

// @desc    Update study material (e.g., status/chapter) — whitelisted fields only
// @route   PUT /api/study-materials/:id
// @access  Private (Admin/Teacher)
router.put('/:id', authorize('SuperAdmin', 'Teacher'), async (req, res, next) => {
  try {
    const material = await StudyMaterial.findOne({ _id: req.params.id, institution: req.institutionId });
    if (!material) {
      res.status(404);
      throw new Error('Study material not found');
    }

    const oldStatus = material.status;
    const { class_level, subject, chapter_name, status } = req.body || {};

    const updateFields = {};
    if (typeof class_level === 'string' && class_level.trim()) {
      updateFields.class_level = class_level.trim().toUpperCase();
    }
    if (typeof subject === 'string' && subject.trim()) {
      updateFields.subject = subject.trim();
    }
    if (typeof chapter_name === 'string' && chapter_name.trim()) {
      updateFields.chapter_name = chapter_name.trim();
    }
    if (typeof status === 'string' && status.trim()) {
      updateFields.status = status.trim();
    }

    const updated = await StudyMaterial.findOneAndUpdate(
      { _id: req.params.id, institution: req.institutionId },
      { $set: updateFields },
      { new: true, runValidators: true }
    );

    if (updateFields.status && updateFields.status !== 'Drafting' && oldStatus !== updateFields.status) {
      emitToInstitutionRoom(req.institutionId, updated.class_level, 'new_study_material', {
        class_level: updated.class_level,
        subject: updated.subject,
        chapter_name: updated.chapter_name,
        file_name: updated.file_name,
        material: updated,
        isUpdate: true
      });
    }

    res.json({ success: true, data: updated });
  } catch (error) {
    next(error);
  }
});

// @desc    Delete study material
// @route   DELETE /api/study-materials/:id
// @access  Private (Admin/Teacher)
router.delete('/:id', authorize('SuperAdmin', 'Teacher'), async (req, res, next) => {
  try {
    const material = await StudyMaterial.findOne({ _id: req.params.id, institution: req.institutionId });
    if (!material) {
      res.status(404);
      throw new Error('Study material not found');
    }

    const fileUrl = material.file_url;
    await StudyMaterial.findOneAndDelete({ _id: req.params.id, institution: req.institutionId });
    if (fileUrl) {
      await deleteFromCloud(fileUrl).catch(() => {});
    }

    res.json({ success: true, message: 'Study material deleted successfully' });
  } catch (error) {
    next(error);
  }
});

export default router;
