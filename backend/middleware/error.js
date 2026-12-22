import { createLogger, sanitizeUrlPath } from '../utils/logger.js';

const errLog = createLogger('ERROR');

const errorHandler = (err, req, res, next) => {
  if (res.headersSent) {
    return next(err);
  }

  let error = { ...err };
  error.message = err.message;

  // Mongoose bad ObjectId / invalid cast value
  if (err.name === 'CastError') {
    if (err.path === '_id') {
      error = new Error('Resource not found for the requested identifier.');
      res.status(404);
    } else {
      error = new Error(`Invalid value provided for field "${err.path || 'parameter'}".`);
      res.status(400);
    }
  }

  // Mongoose duplicate key
  if (err.code === 11000) {
    const field = err.keyValue ? Object.keys(err.keyValue)[0] : 'field';
    const message = `Duplicate field value entered for ${field}. Value must be unique.`;
    error = new Error(message);
    res.status(400);
  }

  // Multer upload errors
  if (err.name === 'MulterError') {
    if (err.code === 'LIMIT_FILE_SIZE') {
      error = new Error('Uploaded file exceeds maximum allowed size.');
      res.status(413);
    } else {
      error = new Error(err.message || 'File upload failed.');
      res.status(400);
    }
  }

  // Mongoose validation error
  if (err.name === 'ValidationError') {
    const message = Object.values(err.errors).map(val => val.message).join(', ');
    error = new Error(message);
    res.status(400);
  }

  const errStatus = Number(err.status || err.statusCode);
  let statusCode = res.statusCode && res.statusCode !== 200 ? res.statusCode : 500;
  if (statusCode === 500 && Number.isInteger(errStatus) && errStatus >= 400 && errStatus < 600) {
    statusCode = errStatus;
  }

  // Log for developer with request correlation
  const reqMeta = {
    status: statusCode,
    ...(req?.method ? { method: req.method } : {}),
    ...(req?.originalUrl || req?.url ? { path: sanitizeUrlPath(req.originalUrl || req.url) } : {}),
    ...(req?.requestId ? { reqId: req.requestId } : {}),
    ...(req?.user?.email ? { user: `${req.user.email} (${req.user.role || 'User'})` } : {})
  };
  if (statusCode >= 500) {
    errLog.error(error.message || 'Server Error', { ...reqMeta, err });
  } else {
    errLog.warn(error.message || 'Client Error', reqMeta);
  }

  const isProd = process.env.NODE_ENV === 'production';
  const safeMessage = (statusCode >= 500 && isProd)
    ? 'Internal Server Error'
    : (error.message || 'Server Error');

  const responsePayload = {
    success: false,
    message: safeMessage
  };
  if (req?.requestId) {
    responsePayload.requestId = req.requestId;
  }
  if (process.env.NODE_ENV === 'development') {
    responsePayload.stack = err.stack;
  }

  res.status(statusCode).json(responsePayload);
};

export default errorHandler;
