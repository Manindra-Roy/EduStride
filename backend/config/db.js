import mongoose from 'mongoose';
import { createLogger } from '../utils/logger.js';

const dbLog = createLogger('DB');
let listenersAttached = false;

const attachConnectionListeners = () => {
  if (listenersAttached) return;
  listenersAttached = true;

  mongoose.connection.on('disconnected', () => {
    dbLog.warn('MongoDB disconnected');
  });

  mongoose.connection.on('reconnected', () => {
    dbLog.info('MongoDB reconnected', {
      host: mongoose.connection.host,
      db: mongoose.connection.name
    });
  });

  mongoose.connection.on('error', (err) => {
    dbLog.error('MongoDB connection error', { err });
  });
};

const connectDB = async () => {
  attachConnectionListeners();
  try {
    const conn = await mongoose.connect(process.env.MONGO_URI || 'mongodb://localhost:27017/student_erp', {
      serverSelectionTimeoutMS: 10000,
      socketTimeoutMS: 45000
    });
    dbLog.info('MongoDB connected', {
      host: conn.connection.host,
      db: conn.connection.name
    });
  } catch (error) {
    dbLog.error('Initial MongoDB connection failed', { err: error });
    process.exit(1);
  }
};

export default connectDB;
