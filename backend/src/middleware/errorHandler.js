import { logger } from '../config/logger.js';

export function notFoundHandler(req, res) {
    res.status(404).json({
        success: false,
        message: `Route not found: ${req.method} ${req.originalUrl}`
    });
}

export function errorHandler(error, req, res, next) {
    if (res.headersSent) {
        return next(error);
    }

    // A rejected browser origin is an expected security decision, not an
    // application failure. Return a small JSON 403 without noisy stack logs.
    if (error.code === 'CORS_ORIGIN_DENIED' || error.message === 'CORS origin is not allowed.') {
        logger.warn('CORS request rejected', { method: req.method, path: req.originalUrl });
        return res.status(403).json({ success: false, error: 'CORS origin is not allowed.' });
    }

    logger.error('Unhandled request error', {
        method: req.method,
        path: req.originalUrl,
        error: error.message,
        stack: process.env.NODE_ENV === 'production' ? undefined : error.stack
    });

    const status = Number.isInteger(error.statusCode)
        ? error.statusCode
        : error.code === 11000
            ? 409
            : ['ValidationError', 'CastError'].includes(error.name)
                ? 400
                : 500;
    res.status(status).json({
        success: false,
        message: status === 500 ? 'Internal server error' : error.message
    });
}
