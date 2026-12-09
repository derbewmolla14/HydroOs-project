import express from 'express';
import { Organization } from '../models/Organization.js';
import { authenticate, requireRoles } from '../middleware/auth.js';
import { recordAudit } from '../services/auditService.js';
import { Alert } from '../models/Alert.js';
import { Notification } from '../models/Notification.js';
import { User } from '../models/User.js';

const router = express.Router();
router.use(authenticate);

const adminRoles = ['SUPER_ADMIN', 'ORGANIZATION_ADMIN', 'SUB_ADMIN'];
const activeRequestStatuses = ['ACTIVE', 'ACKNOWLEDGED', 'SNOOZED'];
const room = (organizationId) => `organization:${organizationId}`;

function organizationFilter(req) {
    if (req.user.role === 'SUPER_ADMIN') {
        const id = req.query.organizationId || req.body.organizationId;
        return id ? { _id: id } : {};
    }
    return { _id: req.user.organizationId };
}

router.get('/status', async (req, res, next) => {
    try {
        const organizationId = req.user.organizationId || req.query.organizationId;
        if (!organizationId) return res.status(403).json({ success: false, message: 'Organization access required.' });
        const organization = await Organization.findById(organizationId).select('settings.tinkercadDemo').lean();
        const config = organization?.settings?.tinkercadDemo || {};
        const isAdmin = adminRoles.includes(req.user.role);
        const request = isAdmin ? null : await Alert.findOne({ organizationId, requesterUserId: req.user._id, conditionKey: 'TINKERCAD_DISPLAY_REQUEST:' + req.user.id }).sort({ createdAt: -1 }).lean();
        const approved = isAdmin || request?.status === 'APPROVED';
        const hasViewerPermission = (req.user.permissions || []).includes('tinkercad:demo:view');
        // An explicit Admin approval grants this account read-only display access
        // even when the organization's general viewer toggle is disabled.
        const canView = isAdmin || approved || (config.viewerEnabled === true && hasViewerPermission);
        const active = config.active === true && (!config.activeUntil || new Date(config.activeUntil) > new Date()) && canView;
        const readings = active ? (config.readings || []) : [];
        res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
        res.json({ success: true, permitted: canView, viewerEnabled: config.viewerEnabled === true, active, approved, activeUntil: config.activeUntil || null, requestStatus: request?.status || null, requestId: request?._id || null, decisionNote: request?.decisionNote || '', url: isAdmin || approved ? config.url || '' : '', updatedBy: config.updatedBy || null, updatedAt: config.updatedAt || null, readings: approved ? readings : readings.slice(-3) });
    } catch (error) { next(error); }
});

router.post('/request-display-all', async (req, res, next) => {
    try {
        const organizationId = req.user.organizationId;
        if (!organizationId) return res.status(403).json({ success: false, message: 'Organization access required.' });
        const requesterName = [req.user.firstName || req.user.firstname, req.user.lastName || req.user.lastname].filter(Boolean).join(' ') || req.user.username || req.user.email || 'Unknown user';
        const config = await Organization.findById(organizationId).select('name region zone woreda city settings.tinkercadDemo').lean();
        if (!config) return res.status(404).json({ success: false, message: 'Organization not found.' });
        const state = config.settings?.tinkercadDemo || {};
        // Any authenticated member may ask their own organization's admins for access,
        // including while the feed is OFF or before the viewer permission is granted.
        // Approval does not grant view permission; the existing Admin-controlled
        // viewerEnabled + per-user permission checks remain authoritative.
        const requesterId = req.user._id;
        const conditionKey = 'TINKERCAD_DISPLAY_REQUEST:' + requesterId.toString();
        let alert = await Alert.findOne({ organizationId, requesterUserId: requesterId, conditionKey, status: { $in: activeRequestStatuses } });
        const wasAlreadyPending = Boolean(alert);
        const recipients = await User.find({
            status: 'active',
            $or: [
                { organizationId, role: { $in: ['ORGANIZATION_ADMIN', 'SUB_ADMIN'] } },
                { role: 'SUPER_ADMIN' }
            ]
        }).select('_id').lean();
        if (!recipients.length) return res.status(409).json({ success: false, message: 'No active organization administrator is available.' });
        const scope = [config.region, config.zone, config.woreda, config.city].filter(Boolean).join(' / ') || 'Not specified';
        const requestedAt = new Date();
        if (!alert) {
            alert = await Alert.create({
                organizationId, requesterUserId: requesterId, category: 'DEVICE', conditionKey,
                severity: 'INFO', status: 'ACTIVE', title: 'Tinkercad display access request',
                description: requesterName + ' (' + (req.user.username || req.user.email || requesterId.toString()) + ', role: ' + req.user.role + ') requested all Tinkercad demo information. Organization: ' + (config.name || organizationId) + '. Region / Zone / Woreda / City: ' + scope + '. Current shared state: ' + (state.active ? 'ACTIVE' : 'OFF') + '; organization viewer permission: ' + (state.viewerEnabled ? 'ENABLED' : 'DISABLED') + '; available shared readings: ' + (state.readings || []).length + '. Requested at: ' + requestedAt.toISOString() + '.'
            });
        }
        // Repair notifications on every retry. A previous attempt may have saved the
        // Alert but failed before creating or emitting all recipient notifications.
        await Notification.bulkWrite(recipients.map(({ _id }) => ({
            updateOne: {
                filter: { userId: _id, alertId: alert._id },
                update: {
                    $set: {
                        organizationId, title: 'Tinkercad: request to display all information',
                        message: alert.description, severity: 'INFO', readAt: null
                    },
                    $setOnInsert: { createdAt: alert.createdAt || requestedAt }
                },
                upsert: true
            }
        })), { ordered: false });
        const notifications = await Notification.find({ alertId: alert._id, userId: { $in: recipients.map(({ _id }) => _id) } }).populate('alertId').lean();
        const io = req.app.get('io');
        if (io) for (const notification of notifications) io.to('user:' + notification.userId.toString()).emit('notification:new', notification);
        res.status(wasAlreadyPending ? 200 : 201).json({
            success: true, pending: true,
            message: wasAlreadyPending ? 'Your request is still pending. The Admin notification has been refreshed.' : 'Request sent to Admin.',
            requestId: alert._id, createdAt: alert.createdAt
        });
    } catch (error) { next(error); }
});

router.patch('/requests/:requestId/decision', requireRoles(...adminRoles), async (req, res, next) => {
    try {
        const decision = req.body.decision;
        if (!['APPROVED', 'DISMISSED'].includes(decision)) return res.status(400).json({ success: false, message: 'Decision must be APPROVED or DISMISSED.' });
        const requestedAlert = req.user.role === 'SUPER_ADMIN' ? await Alert.findById(req.params.requestId).select('organizationId').lean() : null;
        const organizationId = req.user.role === 'SUPER_ADMIN' ? (req.body.organizationId || requestedAlert?.organizationId?.toString()) : req.user.organizationId;
        if (!organizationId) return res.status(400).json({ success: false, message: 'Organization is required.' });
        const alert = await Alert.findOne({ _id: req.params.requestId, organizationId, category: 'DEVICE', conditionKey: { $regex: '^TINKERCAD_DISPLAY_REQUEST:' } });
        if (!alert) return res.status(404).json({ success: false, message: 'Tinkercad display request not found.' });
        if (!activeRequestStatuses.includes(alert.status)) return res.status(409).json({ success: false, message: 'This request has already been decided.' });
        alert.status = decision;
        alert.decisionBy = req.user._id;
        alert.decisionAt = new Date();
        alert.decisionNote = typeof req.body.note === 'string' ? req.body.note.slice(0, 500) : '';
        alert.history.push({ action: decision, actorUserId: req.user._id, note: alert.decisionNote, at: alert.decisionAt });
        await alert.save();
        // "Display for Training" is a one-step approval + demo activation.
        // This changes only the organization's HydroOS demo session, never
        // physical-device state or hardware permissions.
        let activatedUntil = null;
        if (decision === 'APPROVED') {
            const organization = await Organization.findById(organizationId);
            if (!organization) return res.status(404).json({ success: false, message: 'Organization not found.' });
            const currentDemo = organization.settings?.tinkercadDemo || {};
            activatedUntil = new Date(Date.now() + 15000);
            organization.set('settings.tinkercadDemo', {
                ...currentDemo.toObject?.() || currentDemo,
                active: true,
                activeUntil: activatedUntil,
                updatedBy: req.user._id,
                updatedAt: new Date()
            });
            await organization.save();
        }
        const io = req.app.get('io');
        const requesterId = alert.requesterUserId?.toString() || alert.conditionKey.split(':').slice(1).join(':');
        const payload = { requestId: alert._id, status: decision, approved: decision === 'APPROVED', active: decision === 'APPROVED', activeUntil: activatedUntil, decisionAt: alert.decisionAt, decisionBy: req.user.id, note: alert.decisionNote };
        if (io && decision === 'APPROVED') io.to(room(organizationId)).emit('tinkercad-demo:status', { active: true, activeUntil: activatedUntil, updatedAt: new Date() });
        if (io && requesterId) io.to('user:' + requesterId).emit('tinkercad-demo:request-decision', payload);
        const notification = await Notification.findOneAndUpdate(
            { userId: requesterId, alertId: alert._id },
            { $set: { organizationId, title: decision === 'APPROVED' ? 'Tinkercad full display approved' : 'Tinkercad display request dismissed', message: decision === 'APPROVED' ? 'Your request was approved. Full shared Tinkercad demo information is now available.' : 'Your request was dismissed. Full shared Tinkercad information remains locked.', severity: 'INFO', readAt: null } },
            { new: true, upsert: true, setDefaultsOnInsert: true, runValidators: true }
        ).lean();
        if (io && requesterId) io.to('user:' + requesterId).emit('notification:new', notification);
        await recordAudit({ actorUserId: req.user.id, action: 'TINKERCAD_DISPLAY_REQUEST_' + decision, resourceType: 'Alert', resourceId: alert._id, organizationId, metadata: { requesterUserId: requesterId } });
        res.json({ success: true, request: alert, ...payload });
    } catch (error) { next(error); }
});

router.patch('/settings', requireRoles(...adminRoles), async (req, res, next) => {
    try {
        const filter = organizationFilter(req);
        if (!filter._id) return res.status(400).json({ success: false, message: 'Select an organization.' });
        const organization = await Organization.findOne(filter);
        if (!organization) return res.status(404).json({ success: false, message: 'Organization not found.' });
        const current = organization.settings?.tinkercadDemo || {};
        const nextConfig = {
            ...current,
            viewerEnabled: req.body.viewerEnabled === undefined ? current.viewerEnabled === true : req.body.viewerEnabled === true,
            active: req.body.active === undefined ? current.active === true : req.body.active === true,
            activeUntil: req.body.active === undefined ? current.activeUntil || null : (req.body.active === true ? new Date(Date.now() + 15000) : null),
            url: typeof req.body.url === 'string' ? req.body.url.trim() : current.url || '',
            updatedBy: req.user.id,
            updatedAt: new Date()
        };
        if (nextConfig.url && !/^https:\/\/www\.tinkercad\.com\/things\//i.test(nextConfig.url)) return res.status(400).json({ success: false, message: 'A valid public Tinkercad circuit URL is required.' });
        organization.set('settings.tinkercadDemo', nextConfig);
        await organization.save();
        const io = req.app.get('io');
        if (io && organization._id) io.to(room(organization._id.toString())).emit('tinkercad-demo:status', { active: nextConfig.active, activeUntil: nextConfig.activeUntil, updatedAt: nextConfig.updatedAt });
        await recordAudit({ actorUserId: req.user.id, action: 'TINKERCAD_DEMO_SETTINGS_UPDATED', resourceType: 'Organization', resourceId: organization._id, organizationId: organization._id, metadata: { viewerEnabled: nextConfig.viewerEnabled, active: nextConfig.active }, ipAddress: req.ip });
        res.json({ success: true, config: { viewerEnabled: nextConfig.viewerEnabled, active: nextConfig.active, activeUntil: nextConfig.activeUntil, url: nextConfig.url, updatedBy: nextConfig.updatedBy, updatedAt: nextConfig.updatedAt } });
    } catch (error) { next(error); }
});

router.post('/readings', requireRoles(...adminRoles), async (req, res, next) => {
    try {
        const filter = organizationFilter(req);
        if (!filter._id) return res.status(400).json({ success: false, message: 'Select an organization.' });
        const organization = await Organization.findOne(filter);
        if (!organization) return res.status(404).json({ success: false, message: 'Organization not found.' });
        const config = organization.settings?.tinkercadDemo || {};
        if (!config.active || (config.activeUntil && new Date(config.activeUntil) <= new Date())) return res.status(409).json({ success: false, message: 'Activate or renew the demo session first.' });
        const reading = req.body.reading;
        if (!reading || !['soil', 'tank', 'flow', 'ph', 'turbidity', 'chlorine', 'tds'].every((key) => Number.isFinite(Number(reading[key])))) return res.status(400).json({ success: false, message: 'Invalid demo reading.' });
        const readings = [...(config.readings || []), { ...reading, at: new Date() }].slice(-30);
        organization.set('settings.tinkercadDemo.readings', readings);
        organization.set('settings.tinkercadDemo.updatedAt', new Date());
        organization.set('settings.tinkercadDemo.activeUntil', new Date(Date.now() + 15000));
        await organization.save();
        const payload = { reading: readings[readings.length - 1], active: true, activeUntil: new Date(Date.now() + 15000), updatedBy: config.updatedBy || req.user.id };
        const io = req.app.get('io');
        if (io) {
            const [permittedViewers, approvedRequests] = await Promise.all([
                config.viewerEnabled
                    ? User.find({ organizationId: organization._id, status: 'active', permissions: 'tinkercad:demo:view' }).select('_id').lean()
                    : Promise.resolve([]),
                Alert.find({ organizationId: organization._id, category: 'DEVICE', conditionKey: { $regex: '^TINKERCAD_DISPLAY_REQUEST:' }, status: 'APPROVED' }).select('requesterUserId').lean()
            ]);
            const viewerIds = new Set([
                ...permittedViewers.map((viewer) => viewer._id.toString()),
                ...approvedRequests.map((request) => request.requesterUserId?.toString()).filter(Boolean)
            ]);
            for (const viewerId of viewerIds) {
                const viewerPayload = approvedRequests.some((request) => request.requesterUserId?.toString() === viewerId)
                    ? { ...payload, readings }
                    : { ...payload, readings: readings.slice(-3) };
                io.to('user:' + viewerId).emit('tinkercad-demo:reading', viewerPayload);
            }
        }
        res.json({ success: true, ...payload });
    } catch (error) { next(error); }
});

export { router as tinkercadDemoRoutes };
