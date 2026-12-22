import express from 'express';
import Timetable from '../models/Timetable.js';
import { protect, authorize } from '../middleware/auth.js';
import { invalidateTimetableCache } from '../services/attendanceSync.js';
import { createLogger } from '../utils/logger.js';

const seedLog = createLogger('SEED');

const router = express.Router();

const defaultTimetable = [
  { day: 'Monday', slots: [
    { time: '09:00 AM', subject: 'Mathematics', teacher: 'Prof. Vance', grade: 'VIII' },
    { time: '11:00 AM', subject: 'Science', teacher: 'Dr. Carter', grade: 'X' },
    { time: '01:30 PM', subject: 'English', teacher: 'Mrs. Gable', grade: 'VII' }
  ]},
  { day: 'Tuesday', slots: [
    { time: '09:00 AM', subject: 'Science', teacher: 'Dr. Carter', grade: 'IX' },
    { time: '11:00 AM', subject: 'History', teacher: 'Mr. Ross', grade: 'VIII' },
    { time: '01:30 PM', subject: 'Mathematics', teacher: 'Prof. Vance', grade: 'X' }
  ]},
  { day: 'Wednesday', slots: [
    { time: '09:00 AM', subject: 'Geography', teacher: 'Mr. Ross', grade: 'VII' },
    { time: '11:00 AM', subject: 'English', teacher: 'Mrs. Gable', grade: 'IX' },
    { time: '01:30 PM', subject: 'Science', teacher: 'Dr. Carter', grade: 'VIII' }
  ]},
  { day: 'Thursday', slots: [
    { time: '09:00 AM', subject: 'Mathematics', teacher: 'Prof. Vance', grade: 'IX' },
    { time: '11:00 AM', subject: 'History', teacher: 'Mr. Ross', grade: 'X' },
    { time: '01:30 PM', subject: 'English', teacher: 'Mrs. Gable', grade: 'VIII' }
  ]},
  { day: 'Friday', slots: [
    { time: '09:00 AM', subject: 'Geography', teacher: 'Mr. Ross', grade: 'X' },
    { time: '11:00 AM', subject: 'Science', teacher: 'Dr. Carter', grade: 'VII' },
    { time: '01:30 PM', subject: 'Mathematics', teacher: 'Prof. Vance', grade: 'IX' }
  ]},
  { day: 'Saturday', slots: [] },
  { day: 'Sunday', slots: [] }
];

// Serialize singleton seed/update to avoid duplicate timetable documents under concurrent boot requests
let timetableInitPromise = null;

const getOrCreateTimetable = async () => {
  const existing = await Timetable.findOne();
  if (existing) return existing;

  if (!timetableInitPromise) {
    timetableInitPromise = (async () => {
      try {
        const recheck = await Timetable.findOne();
        if (recheck) return recheck;
        const created = await Timetable.create({ data: defaultTimetable });
        seedLog.info('Default weekly timetable seeded');
        return created;
      } finally {
        timetableInitPromise = null;
      }
    })();
  }
  return timetableInitPromise;
};

// @desc    Get timetable structure
// @route   GET /api/timetable
// @access  Private
router.get('/', protect, async (req, res, next) => {
  try {
    const timetable = await getOrCreateTimetable();
    if (Array.isArray(timetable.data) && timetable.data.length < 7) {
      // Dynamic migration to add Saturday/Sunday if they are missing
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
      invalidateTimetableCache();
      seedLog.info('Timetable upgraded to 7-day schedule');
    }
    res.json({ success: true, data: timetable.data });
  } catch (error) {
    next(error);
  }
});

// @desc    Update timetable structure
// @route   PUT /api/timetable
// @access  Private (Admin & Teacher only)
router.put('/', protect, authorize('SuperAdmin', 'Teacher'), async (req, res, next) => {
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
      {},
      { $set: { data } },
      { upsert: true, new: true }
    );

    invalidateTimetableCache();
    res.json({ success: true, data: timetable.data });
  } catch (error) {
    next(error);
  }
});

export default router;
