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
        const hasViewerPermission = (req.user.permissions || []).includes('tinkercad:demo:view');
        const canView = isAdmin || (config.viewerEnabled === true && hasViewerPermission);
        const active = config.active === true && canView;
        res.json({ success: true, permitted: canView, viewerEnabled: config.viewerEnabled === true, active, url: canView ? config.url || '' : '', updatedBy: config.updatedBy || null, updatedAt: config.updatedAt || null, readings: active ? config.readings || [] : [] });
    } catch (error) { next(error); }
});

router.post('/request-display-all', async (req, res, next) => {
    try {
        const organizationId = req.user.organizationId;
        if (!organizationId) return res.status(403).json({ success: false, message: 'Organization access required.' });
        const requesterName = [req.user.firstName || req.user.firstname, req.user.lastName || req.user.lastname].filter(Boolean).join(' ') || req.user.username || req.user.email || 'Unknown user';
        const config = await Organization.findById(organizationId).select('name settings.tinkercadDemo').lean();
        if (!config) return res.status(404).json({ success: false, message: 'Organization not found.' });
        const recipients = await User.find({ status: 'active', $or: [{ organizationId, role: { $in: ['ORGANIZATION_ADMIN', 'SUB_ADMIN'] } }, { role: 'SUPER_ADMIN' }] }).select('_id').lean();
        if (!recipients.length) return res.status(409).json({ success: false, message: 'No active organization administrator is available.' });
        const state = config.settings?.tinkercadDemo || {};
        const alert = await Alert.create({
            organizationId, category: 'DEVICE', conditionKey: 'TINKERCAD_DISPLAY_REQUEST:' + req.user.id + ':' + Date.now(),
            severity: 'INFO', status: 'ACTIVE', title: 'Tinkercad display access request',
            description: requesterName + ' (' + (req.user.username || req.user.email || req.user.id) + ', ' + req.user.role + ') requested all Tinkercad demo information. Organization: ' + (config.name || organizationId) + '. Current shared state: ' + (state.active ? 'ACTIVE' : 'OFF') + '; viewer permission: ' + (state.viewerEnabled ? 'ENABLED' : 'DISABLED') + '. Requested at: ' + new Date().toISOString() + '.'
        });
        const notifications = await Notification.insertMany(recipients.map(({ _id }) => ({
            userId: _id, organizationId, alertId: alert._id, title: 'Tinkercad: request to display all information',
            message: alert.description, severity: 'INFO'
        })));
        const io = req.app.get('io');
        if (io) for (const notification of notifications) io.to('user:' + notification.userId.toString()).emit('notification:new', notification);
        res.status(201).json({ success: true, message: 'Request sent to Admin.', requestId: alert._id, createdAt: alert.createdAt });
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
            url: typeof req.body.url === 'string' ? req.body.url.trim() : current.url || '',
            updatedBy: req.user.id,
            updatedAt: new Date()
        };
        if (nextConfig.url && !/^https:\/\/www\.tinkercad\.com\/things\//i.test(nextConfig.url)) return res.status(400).json({ success: false, message: 'A valid public Tinkercad circuit URL is required.' });
        if (!nextConfig.viewerEnabled || !nextConfig.active) nextConfig.active = false;
        organization.set('settings.tinkercadDemo', nextConfig);
        await organization.save();
        const io = req.app.get('io');
        if (io && organization._id) io.to(room(organization._id.toString())).emit('tinkercad-demo:status', { permitted: nextConfig.viewerEnabled, active: nextConfig.active, url: nextConfig.url, updatedBy: nextConfig.updatedBy, updatedAt: nextConfig.updatedAt });
        await recordAudit({ actorUserId: req.user.id, action: 'TINKERCAD_DEMO_SETTINGS_UPDATED', resourceType: 'Organization', resourceId: organization._id, organizationId: organization._id, metadata: { viewerEnabled: nextConfig.viewerEnabled, active: nextConfig.active }, ipAddress: req.ip });
        res.json({ success: true, config: { viewerEnabled: nextConfig.viewerEnabled, active: nextConfig.active, url: nextConfig.url, updatedBy: nextConfig.updatedBy, updatedAt: nextConfig.updatedAt } });
    } catch (error) { next(error); }
});

router.post('/readings', requireRoles(...adminRoles), async (req, res, next) => {
    try {
        const filter = organizationFilter(req);
        if (!filter._id) return res.status(400).json({ success: false, message: 'Select an organization.' });
        const organization = await Organization.findOne(filter);
        if (!organization) return res.status(404).json({ success: false, message: 'Organization not found.' });
        const config = organization.settings?.tinkercadDemo || {};
        if (!config.viewerEnabled || !config.active) return res.status(409).json({ success: false, message: 'Enable viewer access and activate the demo session first.' });
        const reading = req.body.reading;
        if (!reading || !['soil', 'tank', 'flow', 'ph', 'turbidity', 'chlorine', 'tds'].every((key) => Number.isFinite(Number(reading[key])))) return res.status(400).json({ success: false, message: 'Invalid demo reading.' });
        const readings = [...(config.readings || []), { ...reading, at: new Date() }].slice(-30);
        organization.set('settings.tinkercadDemo.readings', readings);
        organization.set('settings.tinkercadDemo.updatedAt', new Date());
        await organization.save();
        const payload = { reading: readings[readings.length - 1], readings, updatedBy: config.updatedBy || req.user.id };
        const io = req.app.get('io');
        if (io) io.to(room(organization._id.toString())).emit('tinkercad-demo:reading', payload);
        res.json({ success: true, ...payload });
    } catch (error) { next(error); }
});

export { router as tinkercadDemoRoutes };
