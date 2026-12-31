import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import Student from '../models/Student.js';
import Institution from '../models/Institution.js';

export const serializeInstitution = (inst) => {
  if (!inst) return null;
  const doc = inst.toObject ? inst.toObject() : inst;
  return {
    id: String(doc._id || doc.id),
    code: doc.code,
    name: doc.name,
    tagline: doc.tagline || 'Institutional Intranet Portal',
    logo_url: doc.logo_url || null,
    theme_color: doc.theme_color || 'indigo',
    contact_email: doc.contact_email || '',
    contact_phone: doc.contact_phone || '',
    address: doc.address || '',
    status: doc.status || 'Active',
    plan: doc.plan || 'Pro',
    limits: {
      max_students: doc.limits?.max_students ?? 500,
      max_teachers: doc.limits?.max_teachers ?? 50,
      max_devices: doc.limits?.max_devices ?? 5,
      max_batches: doc.limits?.max_batches ?? 20
    },
    settings: {
      fee_billing_mode: doc.settings?.fee_billing_mode === 'postpaid' ? 'postpaid' : 'prepaid',
      student_calls_enabled: doc.settings?.student_calls_enabled !== false
    }
  };
};

export const protect = async (req, res, next) => {
  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
    try {
      const token = req.headers.authorization.slice(7).trim();
      const decoded = jwt.verify(token, process.env.JWT_SECRET);

      req.user = await User.findById(decoded.id).select('-password').populate('institution');
      if (!req.user) {
        return res.status(401).json({ success: false, message: 'User not found, unauthorized' });
      }
      if ((decoded.tv ?? 0) !== (req.user.tokenVersion || 0)) {
        return res.status(401).json({ success: false, message: 'Session expired or invalidated. Please log in again.' });
      }

      if (req.user.role === 'PlatformAdmin') {
        req.isPlatformAdmin = true;
        const rawInstHeader = req.headers['x-institution-id'];
        if (typeof rawInstHeader === 'string' && rawInstHeader.trim()) {
          const cleanInstId = rawInstHeader.trim();
          if (!/^[0-9a-fA-F]{24}$/.test(cleanInstId)) {
            return res.status(400).json({ success: false, message: 'Invalid x-institution-id header' });
          }
          const targetInst = await Institution.findById(cleanInstId);
          if (!targetInst) {
            return res.status(404).json({ success: false, message: 'Target institution not found' });
          }
          req.institution = targetInst;
          req.institutionId = targetInst._id;
        } else {
          req.institution = null;
          req.institutionId = null;
        }
        return next();
      }

      req.isPlatformAdmin = false;
      const userInst = req.user.institution;
      if (!userInst || !userInst._id) {
        return res.status(403).json({
          success: false,
          message: 'Account is not linked to an active institution. Please contact platform support.'
        });
      }
      if (userInst.status !== 'Active') {
        return res.status(403).json({
          success: false,
          message: 'This institution is currently suspended. Please contact platform support.'
        });
      }

      req.institution = userInst;
      req.institutionId = userInst._id;

      if (req.user.role === 'Student') {
        const studentDoc = req.user.studentProfile
          ? await Student.findById(req.user.studentProfile).select('status institution').lean()
          : null;
        if (!studentDoc || studentDoc.status !== 'Active') {
          return res.status(403).json({
            success: false,
            message: 'This student account is inactive or graduated. Please contact administration.'
          });
        }
        if (String(studentDoc.institution) !== String(req.institutionId)) {
          return res.status(403).json({
            success: false,
            message: 'Student profile does not belong to this institution.'
          });
        }
      }
      return next();
    } catch (error) {
      return res.status(401).json({ success: false, message: 'Not authorized, token failed' });
    }
  }

  return res.status(401).json({ success: false, message: 'Not authorized, no token provided' });
};

export const requireInstitution = (req, res, next) => {
  if (!req.institutionId) {
    return res.status(400).json({
      success: false,
      message: 'Institution context required. Platform admins must select an institution (x-institution-id).'
    });
  }
  next();
};

export const authorize = (...roles) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(403).json({
        success: false,
        message: 'Role Guest is not authorized to access this route'
      });
    }
    if (roles.includes(req.user.role)) {
      return next();
    }
    // Allow PlatformAdmin to access any SuperAdmin-scoped route ONLY when explicitly operating inside an institution
    if (
      req.user.role === 'PlatformAdmin' &&
      roles.includes('SuperAdmin') &&
      !roles.includes('PlatformAdmin') &&
      req.institutionId
    ) {
      return next();
    }
    return res.status(403).json({
      success: false,
      message: `Role ${req.user.role} is not authorized to access this route`
    });
  };
};
