import { v2 as cloudinary } from 'cloudinary';
import dotenv from 'dotenv';
import { createLogger } from '../utils/logger.js';

dotenv.config();

const cloudLog = createLogger('CLOUD');

const isConfigured = !!(
  process.env.CLOUDINARY_CLOUD_NAME &&
  process.env.CLOUDINARY_API_KEY &&
  process.env.CLOUDINARY_API_SECRET
);

if (isConfigured) {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET
  });
  cloudLog.debug('Cloudinary storage configured');
} else {
  cloudLog.warn('Cloudinary env vars missing; falling back to local /uploads storage');
}

export { cloudinary, isConfigured };
