import express from 'express';
import mongoose from 'mongoose';
import ClassLevel from '../models/ClassLevel.js';
import Student from '../models/Student.js';
import Attendance from '../models/Attendance.js';
import Subject from '../models/Subject.js';
import StudyMaterial from '../models/StudyMaterial.js';
import Timetable from '../models/Timetable.js';
import ChatMessage from '../models/ChatMessage.js';
import User from '../models/User.js';
import { protect, authorize, requireInstitution } from '../middleware/auth.js';
import { invalidateTimetableCache } from '../services/attendanceSync.js';
import { deleteFromCloud } from '../services/cloudStorage.js';
import { disconnectUserSockets } from '../config/socket.js';
import { createLogger } from '../utils/logger.js';

const seedLog = createLogger('SEED');

const router = express.Router();

const RESERVED_CLASS_NAMES = new Set(['GRADUATED', 'ALL', 'GATE_MONITOR']);
const RESERVED_CLASS_PREFIXES = ['BATCH_', 'USER_', 'AUTH_USER_', 'AUTH_INST_', 'INST_'];

const isReservedClassName = (name) => {
  const upper = String(name || '').trim().toUpperCase();
  return RESERVED_CLASS_NAMES.has(upper) || RESERVED_CLASS_PREFIXES.some(p => upper.startsWith(p));
};

// All class endpoints are scoped to the authenticated institution
router.use(protect, requireInstitution);

// Safe idempotent seeding if institution has no classes yet (race-free via upsert)
const seedDefaultClasses = async (institutionId) => {
  const count = await ClassLevel.countDocuments({ institution: institutionId });
  if (count === 0) {
    const defaults = ['VII', 'VIII', 'IX', 'X'].map((name, index) => ({
      updateOne: {
        filter: { institution: institutionId, name },
        update: { $setOnInsert: { institution: institutionId, name, order: index } },
        upsert: true
      }
    }));
    await ClassLevel.bulkWrite(defaults, { ordered: false }).catch(err => {
      if (err?.code !== 11000) throw err;
    });
    seedLog.info('Dynamic ClassLevels seeded', { inst: String(institutionId), classes: 'VII, VIII, IX, X' });
  }
};

// @desc    Get all class levels for active institution
// @route   GET /api/classes
// @access  Private
router.get('/', async (req, res, next) => {
  try {
    await seedDefaultClasses(req.institutionId);
    const classes = await ClassLevel.find({ institution: req.institutionId });

    // Sort class levels. If order is set, sort by order. Otherwise fallback to alphabetical/roman sorting.
    const sortedClasses = classes.sort((a, b) => {
      const orderA = a.order !== undefined ? a.order : 0;
      const orderB = b.order !== undefined ? b.order : 0;

      if (orderA !== orderB) {
        return orderA - orderB;
      }

      const romanToVal = {
        'I': 1, 'II': 2, 'III': 3, 'IV': 4, 'V': 5,
        'VI': 6, 'VII': 7, 'VIII': 8, 'IX': 9, 'X': 10,
        'XI': 11, 'XII': 12, 'XIII': 13, 'XIV': 14, 'XV': 15,
        'XVI': 16, 'XVII': 17, 'XVIII': 18, 'XIX': 19, 'XX': 20
      };

      const cleanA = a.name.toUpperCase().trim();
      const cleanB = b.name.toUpperCase().trim();

      const valA = romanToVal[cleanA] !== undefined ? romanToVal[cleanA] : (parseInt(cleanA.replace(/\D/g, ''), 10) || cleanA);
      const valB = romanToVal[cleanB] !== undefined ? romanToVal[cleanB] : (parseInt(cleanB.replace(/\D/g, ''), 10) || cleanB);

      if (typeof valA === 'number' && typeof valB === 'number') {
        return valA - valB;
      }
      return String(valA).localeCompare(String(valB));
    });

    const sortedClassNames = sortedClasses.map(c => c.name);
    res.json({ success: true, data: sortedClassNames });
  } catch (error) {
    next(error);
  }
});

// @desc    Create a new class level
// @route   POST /api/classes
// @access  Private (SuperAdmin only)
router.post('/', authorize('SuperAdmin'), async (req, res, next) => {
  try {
    const { name } = req.body || {};
    if (typeof name !== 'string' || !name.trim()) {
      res.status(400);
      throw new Error('Please provide class name');
    }

    const cleanName = name.toUpperCase().trim();
    if (isReservedClassName(cleanName)) {
      res.status(400);
      throw new Error(`Class name '${cleanName}' is reserved by system routing`);
    }
    const exists = await ClassLevel.findOne({ institution: req.institutionId, name: cleanName });
    if (exists) {
      res.status(400);
      throw new Error('Class level already exists');
    }

    const highest = await ClassLevel.findOne({ institution: req.institutionId }).sort({ order: -1 }).select('order').lean();
    const nextOrder = highest && typeof highest.order === 'number' ? highest.order + 1 : 0;

    const newClass = await ClassLevel.create({ institution: req.institutionId, name: cleanName, order: nextOrder });
    res.status(201).json({ success: true, data: newClass.name });
  } catch (error) {
    next(error);
  }
});

// @desc    Update order of class levels
// @route   PUT /api/classes/order
// @access  Private (SuperAdmin only)
router.put('/order', authorize('SuperAdmin'), async (req, res, next) => {
  try {
    const { order } = req.body || {};
    if (!order || !Array.isArray(order) || !order.every(item => typeof item === 'string' && item.trim())) {
      res.status(400);
      throw new Error('Please provide an order array of non-empty class names');
    }

    const bulkOps = order.map((name, index) => ({
      updateOne: {
        filter: { institution: req.institutionId, name: name.toUpperCase().trim() },
        update: { $set: { order: index } }
      }
    }));

    if (bulkOps.length > 0) {
      await ClassLevel.bulkWrite(bulkOps);
    }

    res.json({ success: true, message: 'Class order updated successfully' });
  } catch (error) {
    next(error);
  }
});

// @desc    Update a class level
// @route   PUT /api/classes/:name
// @access  Private (SuperAdmin only)
router.put('/:name', authorize('SuperAdmin'), async (req, res, next) => {
  try {
    const oldName = req.params.name.toUpperCase().trim();
    const { newName } = req.body || {};
    if (typeof newName !== 'string' || !newName.trim()) {
      res.status(400);
      throw new Error('Please provide the new class name');
    }

    const cleanNewName = newName.toUpperCase().trim();
    if (isReservedClassName(cleanNewName)) {
      res.status(400);
      throw new Error(`Class name '${cleanNewName}' is reserved by system routing`);
    }
    if (oldName === cleanNewName) {
      return res.json({ success: true, message: 'Class name is already the same.' });
    }

    const classExists = await ClassLevel.findOne({ institution: req.institutionId, name: oldName });
    if (!classExists) {
      res.status(404);
      throw new Error('Class level not found');
    }

    const exists = await ClassLevel.findOne({ institution: req.institutionId, name: cleanNewName });
    if (exists) {
      res.status(400);
      throw new Error('New class name already exists');
    }

    const [targetAttendanceCount, targetSubjectCount] = await Promise.all([
      Attendance.countDocuments({ institution: req.institutionId, class_level: cleanNewName }),
      Subject.countDocuments({ institution: req.institutionId, class_level: cleanNewName })
    ]);
    if (targetAttendanceCount > 0 || targetSubjectCount > 0) {
      res.status(409);
      throw new Error(`Cannot rename to "${cleanNewName}" because orphaned attendance or subject records already exist for that name.`);
    }

    const escapedOld = oldName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const oldClassChatRegex = new RegExp(`^${escapedOld}$`, 'i');

    const applyRenameCascade = async (session = null) => {
      const opts = session ? { session } : {};
      await ClassLevel.updateOne({ _id: classExists._id, institution: req.institutionId }, { $set: { name: cleanNewName } }, opts);
      await Student.updateMany({ institution: req.institutionId, class_level: oldName }, { $set: { class_level: cleanNewName } }, opts);
      await Attendance.updateMany({ institution: req.institutionId, class_level: oldName }, { $set: { class_level: cleanNewName } }, opts);
      await Subject.updateMany({ institution: req.institutionId, class_level: oldName }, { $set: { class_level: cleanNewName } }, opts);
      await StudyMaterial.updateMany({ institution: req.institutionId, class_level: oldName }, { $set: { class_level: cleanNewName } }, opts);
      await ChatMessage.updateMany({ institution: req.institutionId, class_level: oldClassChatRegex }, { $set: { class_level: cleanNewName } }, opts);
    };

    let session = null;
    try {
      session = await mongoose.startSession();
      await session.withTransaction(async () => {
        await applyRenameCascade(session);
      });
    } catch (txErr) {
      const isStandaloneUnsupported =
        txErr?.code === 20 ||
        /Transaction numbers are only allowed on a replica set/i.test(txErr?.message || '');
      if (!isStandaloneUnsupported) throw txErr;
      await applyRenameCascade(null);
    } finally {
      if (session) await session.endSession().catch(() => {});
    }

    const timetable = await Timetable.findOne({ institution: req.institutionId });
    if (timetable && Array.isArray(timetable.data)) {
      let updated = false;
      const updatedData = timetable.data.map(dayObj => {
        const slots = Array.isArray(dayObj.slots)
          ? dayObj.slots.map(slot => {
              if (slot.grade?.toUpperCase().trim() === oldName) {
                updated = true;
                return { ...slot, grade: cleanNewName };
              }
              return slot;
            })
          : [];
        return { ...dayObj, slots };
      });
      if (updated) {
        timetable.data = updatedData;
        timetable.markModified('data');
        await timetable.save();
        invalidateTimetableCache(req.institutionId);
      }
    }

    const renamedStudents = await Student.find({ institution: req.institutionId, class_level: cleanNewName }).select('_id').lean();
    if (renamedStudents.length > 0) {
      const linkedUsers = await User.find({
        institution: req.institutionId,
        studentProfile: { $in: renamedStudents.map(s => s._id) }
      }).select('_id').lean();
      for (const u of linkedUsers) {
        disconnectUserSockets(String(u._id));
      }
    }

    res.json({ success: true, message: `Class ${oldName} renamed to ${cleanNewName} successfully` });
  } catch (error) {
    next(error);
  }
});

// @desc    Delete a class level
// @route   DELETE /api/classes/:name
// @access  Private (SuperAdmin only)
router.delete('/:name', authorize('SuperAdmin'), async (req, res, next) => {
  try {
    const name = req.params.name.toUpperCase().trim();

    const classExists = await ClassLevel.findOne({ institution: req.institutionId, name });
    if (!classExists) {
      res.status(404);
      throw new Error('Class level not found');
    }

    const studentCount = await Student.countDocuments({ institution: req.institutionId, class_level: name });
    if (studentCount > 0) {
      res.status(400);
      throw new Error(`Cannot delete Class ${name} because there are active student profiles bound to it.`);
    }

    const materialsCount = await StudyMaterial.countDocuments({ institution: req.institutionId, class_level: name });
    if (materialsCount > 0) {
      res.status(400);
      throw new Error(`Cannot delete Class ${name} because there are study materials bound to it.`);
    }

    await ClassLevel.deleteOne({ institution: req.institutionId, name });

    const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const chatRegex = new RegExp(`^${escapedName}$`, 'i');
    const chatAttachments = await ChatMessage.find({
      institution: req.institutionId,
      class_level: chatRegex,
      message_text: /"isAttachment":true/
    }).select('message_text').lean();
    const attachmentUrls = [];
    for (const msg of chatAttachments) {
      try {
        const parsed = JSON.parse(msg.message_text);
        const content = parsed?.isAttachment === true ? String(parsed.content || '').trim() : '';
        if (content.startsWith('/uploads/chat/') || (content.includes('res.cloudinary.com/') && content.includes('chat_attachments'))) {
          attachmentUrls.push(content);
        }
      } catch {
        // ignore non-JSON
      }
    }

    await Promise.all([
      Subject.deleteMany({ institution: req.institutionId, class_level: name }),
      Attendance.deleteMany({ institution: req.institutionId, class_level: name }),
      ChatMessage.deleteMany({ institution: req.institutionId, class_level: chatRegex })
    ]);

    for (const fileUrl of attachmentUrls) {
      await deleteFromCloud(fileUrl).catch(() => {});
    }

    const timetable = await Timetable.findOne({ institution: req.institutionId });
    if (timetable && Array.isArray(timetable.data)) {
      let changed = false;
      const updatedData = timetable.data.map(dayObj => {
        const origSlots = Array.isArray(dayObj.slots) ? dayObj.slots : [];
        const filtered = origSlots.filter(slot => slot.grade?.toUpperCase().trim() !== name);
        if (filtered.length !== origSlots.length) changed = true;
        return { ...dayObj, slots: filtered };
      });
      if (changed) {
        timetable.data = updatedData;
        timetable.markModified('data');
        await timetable.save();
        invalidateTimetableCache(req.institutionId);
      }
    }

    res.json({ success: true, message: `Class ${name} deleted successfully` });
  } catch (error) {
    next(error);
  }
});

export default router;
