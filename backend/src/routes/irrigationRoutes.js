import express from 'express';
import mongoose from 'mongoose';
import { authenticate, hasTenantAccess, requireRoles } from '../middleware/auth.js';
import { IrrigationSchedule } from '../models/IrrigationSchedule.js';
import { recordAudit } from '../services/auditService.js';

const router = express.Router();
const managers = ['SUPER_ADMIN', 'ORGANIZATION_ADMIN', 'SUB_ADMIN'];
router.use(authenticate);

function scope(user, requested) {
  if (user.role === 'SUPER_ADMIN') return requested ? { organizationId: requested } : {};
  return { organizationId: user.organizationId };
}

function canSchedule(user) {
  return user.role === 'SUPER_ADMIN' || user.role === 'ORGANIZATION_ADMIN'
    || (user.role === 'SUB_ADMIN' && (user.permissions || []).some((p) => ['irrigation:schedule', 'manage_irrigation', 'irrigation'].includes(p)));
}

router.get('/schedules', async (req, res, next) => {
  try {
    const filter = scope(req.user, req.query.organizationId);
    if (req.query.zone?.trim()) filter.zoneName = { $regex: req.query.zone.trim(), $options: 'i' };
    if (req.query.status && ['SCHEDULED', 'CANCELLED', 'COMPLETED'].includes(req.query.status)) filter.status = req.query.status;
    const schedules = await IrrigationSchedule.find(filter).sort({ startAt: 1 }).limit(500).populate('createdBy', 'firstname lastname email').lean();
    res.json({ success: true, schedules });
  } catch (error) { next(error); }
});

router.post('/schedules', requireRoles(...managers), async (req, res, next) => {
  try {
    if (!canSchedule(req.user)) return res.status(403).json({ success: false, message: 'Irrigation schedule permission is required.' });
    const organizationId = req.user.role === 'SUPER_ADMIN' ? req.body.organizationId : req.user.organizationId;
    if (!organizationId || !mongoose.isValidObjectId(organizationId) || !hasTenantAccess(req.user, String(organizationId))) {
      return res.status(403).json({ success: false, message: 'Organization access denied.' });
    }
    const startAt = new Date(req.body.startAt);
    const endAt = new Date(req.body.endAt);
    const zoneName = String(req.body.zoneName || '').trim();
    const targetName = String(req.body.targetName || '').trim();
    const frequency = ['ONCE', 'DAILY', 'WEEKLY'].includes(req.body.frequency) ? req.body.frequency : 'ONCE';
    const weekdays = Array.isArray(req.body.weekdays) ? [...new Set(req.body.weekdays.map(Number))] : [];
    if (!zoneName || !targetName || Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime()) || startAt <= new Date() || endAt <= startAt) {
      return res.status(400).json({ success: false, message: 'Provide a zone, target, a future start time, and an end time after the start.' });
    }
    if (weekdays.some((day) => !Number.isInteger(day) || day < 0 || day > 6)) return res.status(400).json({ success: false, message: 'Weekdays must be values from 0 (Sunday) to 6 (Saturday).' });
    if (frequency === 'WEEKLY' && weekdays.length === 0) return res.status(400).json({ success: false, message: 'Select at least one weekday for a weekly schedule.' });
    const schedule = await IrrigationSchedule.create({ organizationId, zoneName, targetName, startAt, endAt, frequency, weekdays, createdBy: req.user.id });
    await recordAudit({ actorUserId: req.user.id, action: 'IRRIGATION_SCHEDULE_CREATED', resourceType: 'IrrigationSchedule', resourceId: schedule.id, organizationId, metadata: { zoneName, targetName, startAt, endAt }, ipAddress: req.ip });
    res.status(201).json({ success: true, schedule });
  } catch (error) { next(error); }
});

router.patch('/schedules/:scheduleId/cancel', requireRoles(...managers), async (req, res, next) => {
  try {
    if (!canSchedule(req.user)) return res.status(403).json({ success: false, message: 'Irrigation schedule permission is required.' });
    if (!mongoose.isValidObjectId(req.params.scheduleId)) return res.status(400).json({ success: false, message: 'Invalid schedule ID.' });
    const schedule = await IrrigationSchedule.findOneAndUpdate({ _id: req.params.scheduleId, ...scope(req.user, req.body.organizationId) }, { $set: { status: 'CANCELLED' } }, { new: true });
    if (!schedule) return res.status(404).json({ success: false, message: 'Schedule not found.' });
    await recordAudit({ actorUserId: req.user.id, action: 'IRRIGATION_SCHEDULE_CANCELLED', resourceType: 'IrrigationSchedule', resourceId: schedule.id, organizationId: schedule.organizationId, ipAddress: req.ip });
    res.json({ success: true, schedule });
  } catch (error) { next(error); }
});

export { router as irrigationRoutes };
