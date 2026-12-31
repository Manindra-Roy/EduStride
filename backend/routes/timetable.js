import express from 'express';
import Timetable from '../models/Timetable.js';
import { protect, authorize, requireInstitution } from '../middleware/auth.js';
import { invalidateTimetableCache } from '../services/attendanceSync.js';
import { createLogger } from '../utils/logger.js';

const seedLog = createLogger('SEED');

const router = express.Router();

router.use(protect, requireInstitution);

const defaultTimetable = [
  { day: 'Monday', slots: [] },
  { day: 'Tuesday', slots: [] },
  { day: 'Wednesday', slots: [] },
  { day: 'Thursday', slots: [] },
  { day: 'Friday', slots: [] },
  { day: 'Saturday', slots: [] },
  { day: 'Sunday', slots: [] }
];

const getOrCreateTimetable = async (institutionId) => {
  const existing = await Timetable.findOne({ institution: institutionId });
  if (existing) return existing;
  try {
    const created = await Timetable.create({ institution: institutionId, data: defaultTimetable });
    seedLog.info('Default weekly timetable seeded', { inst: String(institutionId) });
    return created;
  } catch (err) {
    if (err?.code === 11000) {
      return Timetable.findOne({ institution: institutionId });
    }
    throw err;
  }
};

// @desc    Get timetable structure for active institution
// @route   GET /api/timetable
// @access  Private
router.get('/', async (req, res, next) => {
  try {
    const timetable = await getOrCreateTimetable(req.institutionId);
    if (Array.isArray(timetable.data) && timetable.data.length < 7) {
      const existingDays = timetable.data.map(d => d.day);
      const migratedData = [...timetable.data];
      if (!existingDays.includes('Saturday')) {
        migratedData.push({ day: 'Saturday', slots: [] });
      }
      if (!existingDays.includes('Sunday')) {
        migratedData.push({ day: 'Sunday', slots: [] });
      }
      timetable.data = migratedData;
      timetable.markModified('data');
      await timetable.save();
      invalidateTimetableCache(req.institutionId);
      seedLog.info('Timetable upgraded to 7-day schedule', { inst: String(req.institutionId) });
    }
    res.json({ success: true, data: timetable.data });
  } catch (error) {
    next(error);
  }
});

// @desc    Update timetable structure for active institution
// @route   PUT /api/timetable
// @access  Private (Admin & Teacher only)
router.put('/', authorize('SuperAdmin', 'Teacher'), async (req, res, next) => {
  try {
    const { data } = req.body || {};
    if (!Array.isArray(data)) {
      res.status(400);
      throw new Error('Please provide a valid timetable data array');
    }

    for (const entry of data) {
      if (
        !entry ||
        typeof entry !== 'object' ||
        typeof entry.day !== 'string' ||
        !entry.day.trim() ||
        !Array.isArray(entry.slots)
      ) {
        res.status(400);
        throw new Error('Each timetable entry must include a non-empty string day and a slots array');
      }
      for (const slot of entry.slots) {
        if (
          !slot ||
          typeof slot !== 'object' ||
          typeof slot.time !== 'string' || !slot.time.trim() ||
          typeof slot.subject !== 'string' || !slot.subject.trim() ||
          typeof slot.grade !== 'string' || !slot.grade.trim()
        ) {
          res.status(400);
          throw new Error(`Invalid slot entry in ${entry.day}: time, subject, and grade are required strings`);
        }
      }
    }

    const timetable = await Timetable.findOneAndUpdate(
      { institution: req.institutionId },
      { $set: { data } },
      { upsert: true, new: true }
    );

    invalidateTimetableCache(req.institutionId);
    res.json({ success: true, data: timetable.data });
  } catch (error) {
    next(error);
  }
});

export default router;
