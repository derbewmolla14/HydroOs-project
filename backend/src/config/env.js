import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const configDirectory = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(configDirectory, '../../.env'), quiet: true });
dotenv.config({ quiet: true });

const required = (name) => {
    const value = process.env[name]?.trim();
    return value || undefined;
};

const normalizeOrigin = (raw) => {
    const value = String(raw || '').trim();
    if (!value) return null;
    try {
        // Vercel's VERCEL_URL may be supplied without a scheme; URL.origin
        // also removes trailing slashes, paths, query strings, and casing.
        const candidate = /^https?:\/\//i.test(value) ? value : `https://${value}`;
        const parsed = new URL(candidate);
        if (!['http:', 'https:'].includes(parsed.protocol)) return null;
        return parsed.origin;
    } catch {
        return null;
    }
};

const parseOrigins = () => {
    const configuredOrigins = [
        process.env.CLIENT_ORIGINS,
        process.env.CLIENT_ORIGIN,
        process.env.CLIENT_URL,
        process.env.CORS_ORIGIN,
        process.env.FRONTEND_URL,
        process.env.HYDROOS_FRONTEND_URL,
        process.env.VERCEL_URL
    ].filter(Boolean).flatMap((value) => value.split(','));

    const defaultOrigins = [
        'https://hydro-os-project-ofqb.vercel.app',
        'http://localhost:5173',
        'http://localhost:3000',
        'http://127.0.0.1:5173',
        'http://127.0.0.1:3000'
    ];

    return [...new Set([...configuredOrigins, ...defaultOrigins]
        .map(normalizeOrigin)
        .filter(Boolean))];
};

const parseTtl = (name, fallback) => {
    const value = process.env[name]?.trim() || fallback;
    if (!/^\d+(s|m|h|d|w|y)$/.test(value)) throw new Error(`${name} must use a JWT duration such as 15m or 7d.`);
    return value;
};

const parsePort = () => {
    const port = Number.parseInt(process.env.PORT || '3000', 10);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be an integer between 1 and 65535.');
    return port;
};

export const env = Object.freeze({
    nodeEnv: process.env.NODE_ENV || 'development',
    port: parsePort(),
    mongodbUri: required('MONGODB_URI'),
    tinkercadBridgeToken: required('TINKERCAD_BRIDGE_TOKEN'),
    clientOrigin: required('CLIENT_ORIGIN') || 'http://localhost:5173',
    clientOrigins: parseOrigins(),
    adminPassword: required('ADMIN_PASSWORD'),
    jwtAccessSecret: required('JWT_ACCESS_SECRET'),
    jwtRefreshSecret: required('JWT_REFRESH_SECRET'),
    accessTokenTtl: parseTtl('ACCESS_TOKEN_TTL', '15m'),
    refreshTokenTtl: parseTtl('REFRESH_TOKEN_TTL', '7d'),
    bootstrapSecret: required('SUPER_ADMIN_BOOTSTRAP_SECRET'),
    superAdminEmail: (required('SUPER_ADMIN_EMAIL') || '').toLowerCase(),
    adminInviteCode: required('ADMIN_INVITE_CODE'),
    email: {
        provider: (process.env.EMAIL_PROVIDER || 'none').trim().toLowerCase(),
        apiKey: required('RESEND_API_KEY'),
        from: required('EMAIL_FROM') || 'HydroOS <no-reply@example.com>'
    },
    cloudinary: {
        cloudName: required('CLOUDINARY_CLOUD_NAME'),
        apiKey: required('CLOUDINARY_API_KEY'),
        apiSecret: required('CLOUDINARY_API_SECRET')
    },
    cookie: {
        sameSite: (process.env.COOKIE_SAME_SITE || (process.env.NODE_ENV === 'production' ? 'none' : 'lax')).toLowerCase(),
        domain: required('COOKIE_DOMAIN')
    }
});

export function assertRuntimeConfig() {
    if (!env.mongodbUri || !env.jwtAccessSecret || !env.jwtRefreshSecret) {
        throw new Error('MONGODB_URI, JWT_ACCESS_SECRET, and JWT_REFRESH_SECRET must be configured before starting the server.');
    }
    if (!['lax', 'strict', 'none'].includes(env.cookie.sameSite)) throw new Error('COOKIE_SAME_SITE must be lax, strict, or none.');
    if (env.cookie.sameSite === 'none' && env.nodeEnv === 'production') {
        // Local development origins are included for CORS convenience, but they
        // must not make a valid HTTPS production frontend fail startup validation.
        const nonLocalOrigins = env.clientOrigins.filter((origin) =>
            !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)
        );
        if (nonLocalOrigins.some((origin) => !origin.startsWith('https://'))) {
            throw new Error('COOKIE_SAME_SITE=none in production requires HTTPS frontend origins.');
        }
    }
}
