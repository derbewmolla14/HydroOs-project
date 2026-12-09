import path from 'node:path';
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { fileURLToPath } from 'node:url';
import { env, normalizeOrigin } from './config/env.js';
import { logger } from './config/logger.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { registerLegacyRoutes } from './legacy/legacyRoutes.js';
import { authRoutes } from './routes/authRoutes.js';
import { organizationRoutes } from './routes/organizationRoutes.js';
import { dashboardRoutes } from './routes/dashboardRoutes.js';
import { tankRoutes } from './routes/tankRoutes.js';
import { deviceRoutes } from './routes/deviceRoutes.js';
import { monitoringRoutes } from './routes/monitoringRoutes.js';
import { alertRoutes } from './routes/alertRoutes.js';
import { notificationRoutes } from './routes/notificationRoutes.js';
import { userRoutes } from './routes/userRoutes.js';
import { exportRoutes } from './routes/exportRoutes.js';
import { universalExportRoutes } from './routes/universalExportRoutes.js';
import { assessmentExportRoutes } from './routes/assessmentExportRoutes.js';
import { serviceRoutes } from './routes/serviceRoutes.js';
import { waterLevelRoutes } from './routes/waterLevelRoutes.js';
import { tinkercadBridgeRoutes } from './routes/tinkercadBridgeRoutes.js';
import { waterQualityRoutes } from './routes/waterQualityRoutes.js';
import { fieldAssessmentRoutes } from './routes/fieldAssessmentRoutes.js';
import { sourceRoutes } from './routes/sourceRoutes.js';
import { tinkercadDemoRoutes } from './routes/tinkercadDemoRoutes.js';

const currentFile = fileURLToPath(import.meta.url);
const srcDirectory = path.dirname(currentFile);
const projectRoot = path.resolve(srcDirectory, '../..');

export function createApp(io) {
    const app = express();
    app.set('io', io);
    app.set('trust proxy', 1);
    const allowedOrigins = new Set(env.clientOrigins.map(normalizeOrigin).filter(Boolean));
    // Reject untrusted browser origins explicitly before cors() so expected
    // policy denials never become unhandled Express errors.
    app.use((req, res, next) => {
        const requestOrigin = req.get('Origin');
        if (!requestOrigin) return next(); // Server-to-server / CLI requests.
        const normalizedOrigin = normalizeOrigin(requestOrigin);
        if (normalizedOrigin && allowedOrigins.has(normalizedOrigin)) return next();
        logger.warn('CORS request rejected', {
            method: req.method,
            path: req.originalUrl,
            origin: requestOrigin
        });
        return res.status(403).json({ success: false, error: 'CORS origin is not allowed.' });
    });
    const corsOptions = {
        origin(origin, callback) {
            // The explicit policy middleware above has already validated it.
            if (!origin) return callback(null, true);
            return callback(null, true);
        },
        credentials: true,
        methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
        allowedHeaders: ['Authorization', 'Content-Type', 'X-HydroOS-Bridge-Token'],
        optionsSuccessStatus: 204
    };
    app.use(cors(corsOptions));
    app.options(/.*/, cors(corsOptions));
    // Standalone water-level bridge routes retain their existing API paths.
    app.use('/api/water-level', waterLevelRoutes);
    app.use('/api/v1/water-level', waterLevelRoutes);
    // Shared-secret Tinkercad bridge; CORS is centralized above.
    app.use('/api/tank-readings', (req, res, next) => {
        if (req.method === 'OPTIONS') return res.sendStatus(204);
        if (!env.tinkercadBridgeToken) {
            return res.status(503).json({ ok: false, message: 'Tinkercad bridge is not configured on this server.' });
        }
        if (req.get('X-HydroOS-Bridge-Token') !== env.tinkercadBridgeToken) {
            return res.status(401).json({ ok: false, message: 'Invalid Tinkercad bridge token.' });
        }
        return next();
    }, tinkercadBridgeRoutes);
    app.use(cookieParser());
    app.use(express.json({ limit: '1mb' }));
    app.use(express.urlencoded({ extended: true, limit: '1mb' }));

    app.get('/health', (req, res) => {
        res.json({ success: true, service: 'hydroos-api', status: 'ok' });
    });

    const apiV1 = express.Router();
    apiV1.get('/health', (req, res) => res.json({ success: true, version: 'v1', status: 'ok' }));
    apiV1.use('/auth', authRoutes);
    apiV1.use('/organizations', organizationRoutes);
    apiV1.use('/users', userRoutes);
    apiV1.use('/tinkercad-demo', tinkercadDemoRoutes);
    apiV1.use('/dashboard', dashboardRoutes);
    apiV1.use('/tanks', tankRoutes);
    apiV1.use('/devices', deviceRoutes);
    apiV1.use('/monitoring', monitoringRoutes);
    apiV1.use('/alerts', alertRoutes);
    apiV1.use('/notifications', notificationRoutes);
    apiV1.use('/exports', exportRoutes);
    apiV1.use('/exports', universalExportRoutes);
    apiV1.use('/exports', assessmentExportRoutes);
    apiV1.use('/services', serviceRoutes);
    apiV1.use('/water-quality', waterQualityRoutes);
    apiV1.use('/field-assessments', fieldAssessmentRoutes);
    apiV1.use('/sources', sourceRoutes);
    app.use('/api/v1', apiV1);

    // Backward-compatible aliases for clients using the unversioned API paths.
    app.use('/api/tanks', tankRoutes);
    app.use('/api/sources', sourceRoutes);
    app.use('/api/water-quality', waterQualityRoutes);
    app.use('/api/field-assessments', fieldAssessmentRoutes);

    registerLegacyRoutes(app, io, projectRoot);

    app.use(express.static(path.join(projectRoot, 'public')));
    app.use('/images', express.static(path.join(projectRoot, 'images')));
    app.get('/', (req, res) => res.redirect('/login.html'));
    app.get('/:page', (req, res, next) => {
        const pageName = req.params.page.endsWith('.html') ? req.params.page : `${req.params.page}.html`;
        const htmlDirectory = path.join(projectRoot, 'public', 'HTML');
        const filePath = path.join(htmlDirectory, pageName);
        if (path.dirname(filePath) !== htmlDirectory) {
            return next();
        }
        res.sendFile(filePath, (error) => {
            if (error) next();
        });
    });

    app.use(notFoundHandler);
    app.use(errorHandler);
    logger.info('Express application configured');
    return app;
}
