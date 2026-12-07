import crypto from 'node:crypto';
import express from 'express';
import { env } from '../config/env.js';
import { User } from '../models/User.js';
import { Organization } from '../models/Organization.js';
import { AuditLog } from '../models/AuditLog.js';
import { recordAudit } from '../services/auditService.js';
import { hashPassword, hashToken, issueTokens, setAuthCookies, clearAuthCookies, verifyPassword, verifyRefreshToken } from '../services/authService.js';
import { authenticate } from '../middleware/auth.js';
import { PasswordOtp } from '../models/PasswordOtp.js';
import { sendPasswordOtp, sendPasswordResetEmail } from '../services/emailService.js';

const router = express.Router();
const publicUser = (user) => {
    const systemRole = user.role;
    return {
        id: user._id.toString(),
        email: user.email,
        firstName: user.firstName || user.firstname,
        lastName: user.lastName || user.lastname,
        phoneNumber: user.phoneNumber || user.phone,
        firstname: user.firstName || user.firstname,
        lastname: user.lastName || user.lastname,
        phone: user.phoneNumber || user.phone,
        // Keep the internal RBAC role separately for frontend authorization.
        role: systemRole === 'OPERATOR' ? 'user' : 'admin',
        systemRole,
        organizationId: user.organizationId?.toString() || null,
        permissions: user.permissions || [],
        subscriptionStatus: user.subscriptionStatus || 'inactive',
        subscriptionPlan: user.subscriptionPlan || 'individual',
        monthlyFeePaid: user.monthlyFeePaid === true,
        monthlyFeePaidAt: user.monthlyFeePaidAt || null,
        subscriptionExpiresAt: user.subscriptionExpiresAt || null,
        allowedServices: user.allowedServices || []
    };
};

function hasValidAdminInviteCode(providedCode) {
    const expectedCode = env.adminInviteCode?.trim();
    const candidate = typeof providedCode === 'string' ? providedCode.trim() : '';
    if (!expectedCode || !candidate) return false;
    const expected = Buffer.from(expectedCode, 'utf8');
    const provided = Buffer.from(candidate, 'utf8');
    return expected.length === provided.length && crypto.timingSafeEqual(expected, provided);
}

router.post('/register', async (req, res, next) => {
    let organization = null;
    try {
        const firstName = String(req.body.firstName ?? req.body.firstname ?? '').trim();
        const lastName = String(req.body.lastName ?? req.body.lastname ?? '').trim();
        const email = String(req.body.email || '').trim().toLowerCase();
        const phoneNumber = String(req.body.phoneNumber ?? req.body.phone ?? '').trim();
        const password = req.body.password;
        const requestedRole = String(req.body.role || 'user').trim().toLowerCase();

        if (!firstName || !lastName || !email || !phoneNumber || typeof password !== 'string' || !password) {
            return res.status(400).json({ success: false, message: 'First name, last name, email, phone number, and password are required.' });
        }
        if (password.length < 8) return res.status(400).json({ success: false, message: 'Password must contain at least 8 characters.' });
        if (!['user', 'admin'].includes(requestedRole)) return res.status(400).json({ success: false, message: 'Role must be either user or admin.' });

        const isConfiguredSuperAdmin = Boolean(env.superAdminEmail && email === env.superAdminEmail);
        let assignedRole = 'OPERATOR';
        if (requestedRole === 'admin') {
            if (!env.adminInviteCode) return res.status(503).json({ success: false, message: 'Admin registration is not configured. Contact the HydroOS administrator.' });
            if (!hasValidAdminInviteCode(req.body.inviteCode)) {
                return res.status(403).json({ success: false, message: 'Invalid Admin Invitation Code.' });
            }
            assignedRole = isConfiguredSuperAdmin ? 'SUPER_ADMIN' : 'ORGANIZATION_ADMIN';
        } else if (isConfiguredSuperAdmin) {
            return res.status(403).json({ success: false, message: 'The configured Super Admin email must register using the Admin role and a valid invitation code.' });
        }

        if (await User.exists({ email })) return res.status(409).json({ success: false, message: 'Email is already registered.' });

        if (assignedRole === 'ORGANIZATION_ADMIN') {
            const organizationName = String(req.body.organizationName || `${firstName} ${lastName} Organization`).trim();
            organization = await Organization.create({
                name: organizationName,
                code: `ORG-${crypto.randomBytes(5).toString('hex').toUpperCase()}`,
                type: 'WATER_MANAGEMENT'
            });
        }

        let user;
        try {
            user = await User.create({
                firstName,
                lastName,
                phoneNumber,
                // Keep old field names populated while the rest of the app migrates.
                firstname: firstName,
                lastname: lastName,
                phone: phoneNumber,
                email,
                passwordHash: await hashPassword(password),
                role: assignedRole,
                organizationId: organization?._id || null,
                status: 'active'
            });
        } catch (error) {
            if (organization) await Organization.deleteOne({ _id: organization._id });
            if (error?.code === 11000) return res.status(409).json({ success: false, message: 'Email is already registered.' });
            throw error;
        }

        const tokens = issueTokens(user);
        user.refreshTokenHash = hashToken(tokens.refreshToken);
        user.lastLoginAt = new Date();
        user.lastActivityAt = new Date();
        await user.save();
        setAuthCookies(res, tokens);
        await recordAudit({
            actorUserId: user.id,
            action: 'USER_REGISTERED',
            resourceType: 'User',
            resourceId: user.id,
            organizationId: organization?._id,
            metadata: { role: assignedRole },
            ipAddress: req.ip
        });
        // JWTs remain in HttpOnly cookies; never expose bearer tokens to browser JS.
        res.status(201).json({ success: true, message: 'Registration successful.', user: publicUser(user) });
    } catch (error) {
        next(error);
    }
});

router.post('/login', async (req, res, next) => {
    try {
        const email = String(req.body.email || '').trim().toLowerCase();
        if (!email || !req.body.password) return res.status(400).json({ success: false, message: 'Email and password are required.' });
        const user = await User.findOne({ email }).select('+passwordHash +password +refreshTokenHash');
        if (!user || user.status !== 'active') return res.status(401).json({ success: false, message: 'Invalid credentials.' });
        const valid = user.passwordHash
            ? await verifyPassword(req.body.password || '', user.passwordHash)
            : user.password === req.body.password;
        if (!valid) return res.status(401).json({ success: false, message: 'Invalid credentials.' });
        if (!user.passwordHash && user.password) {
            user.passwordHash = await hashPassword(req.body.password);
            user.password = undefined;
        }
        const tokens = issueTokens(user);
        user.refreshTokenHash = hashToken(tokens.refreshToken);
        user.lastLoginAt = new Date();
        user.lastActivityAt = new Date();
        await user.save();
        setAuthCookies(res, tokens);
        await recordAudit({ actorUserId: user.id, action: 'LOGIN', resourceType: 'User', resourceId: user.id, organizationId: user.organizationId, ipAddress: req.ip });
        res.json({ success: true, user: publicUser(user) });
    } catch (error) {
        next(error);
    }
});

router.post('/refresh', async (req, res, next) => {
    try {
        const token = req.cookies?.hydroos_refresh;
        if (!token) return res.status(401).json({ success: false, message: 'Refresh authentication required.' });
        const claims = verifyRefreshToken(token);
        const user = await User.findById(claims.sub).select('+refreshTokenHash');
        if (!user?.refreshTokenHash || user.refreshTokenHash !== hashToken(token) || user.status !== 'active') {
            return res.status(401).json({ success: false, message: 'Refresh token revoked.' });
        }
        const tokens = issueTokens(user);
        user.refreshTokenHash = hashToken(tokens.refreshToken);
        await user.save();
        setAuthCookies(res, tokens);
        res.json({ success: true, user: publicUser(user) });
    } catch (error) {
        next(Object.assign(error, { statusCode: 401 }));
    }
});

router.post('/logout', async (req, res, next) => {
    try {
        const token = req.cookies?.hydroos_refresh;
        if (token) {
            try {
                const claims = verifyRefreshToken(token);
                await User.findByIdAndUpdate(claims.sub, { $unset: { refreshTokenHash: 1 } });
                await recordAudit({ actorUserId: claims.sub, action: 'LOGOUT', resourceType: 'User', resourceId: claims.sub, ipAddress: req.ip });
            } catch {
                // Invalid refresh cookies are still cleared below.
            }
        }
        clearAuthCookies(res);
        res.json({ success: true });
    } catch (error) {
        next(error);
    }
});

router.get('/me', authenticate, (req, res) => res.json({ success: true, user: publicUser(req.user) }));

router.post('/password-change/request', authenticate, async (req, res, next) => {
    try {
        const user = await User.findById(req.user.id).select('email role status');
        if (!user || user.role !== 'SUPER_ADMIN' || user.status !== 'active') return res.status(403).json({ success: false, message: 'Only an active Super Admin can change this password.' });
        const code = String(crypto.randomInt(100000, 1000000));
        await PasswordOtp.deleteMany({ userId: user._id, purpose: 'PASSWORD_CHANGE', consumedAt: { $exists: false } });
        const otp = await PasswordOtp.create({ userId: user._id, email: user.email, codeHash: hashToken(code), purpose: 'PASSWORD_CHANGE', expiresAt: new Date(Date.now() + 10 * 60 * 1000) });
        try {
            await sendPasswordOtp({ to: user.email, code });
        } catch (error) {
            await PasswordOtp.deleteOne({ _id: otp._id });
            throw error;
        }
        res.json({ success: true, message: `A password-change code was sent to ${user.email}.` });
    } catch (error) { next(error); }
});

router.post('/password-change/confirm', authenticate, async (req, res, next) => {
    try {
        if (!req.body.code || !/^[0-9]{6}$/.test(String(req.body.code)) || !req.body.password || req.body.password.length < 8) return res.status(400).json({ success: false, message: 'A six-digit OTP and a password of at least 8 characters are required.' });
        const otp = await PasswordOtp.findOne({ userId: req.user.id, purpose: 'PASSWORD_CHANGE', consumedAt: { $exists: false }, expiresAt: { $gt: new Date() } }).sort({ createdAt: -1 });
        if (!otp || otp.attempts >= 5 || hashToken(String(req.body.code)) !== otp.codeHash) {
            if (otp) await PasswordOtp.updateOne({ _id: otp._id }, { $inc: { attempts: 1 } });
            return res.status(400).json({ success: false, message: 'Invalid or expired password-change code.' });
        }
        const user = await User.findOne({ _id: req.user.id, role: 'SUPER_ADMIN', status: 'active' });
        if (!user) return res.status(403).json({ success: false, message: 'Super Admin account is unavailable.' });
        user.passwordHash = await hashPassword(req.body.password);
        user.refreshTokenHash = undefined;
        await user.save();
        await PasswordOtp.updateOne({ _id: otp._id }, { $set: { consumedAt: new Date() } });
        clearAuthCookies(res);
        res.json({ success: true, message: 'Password changed. Please sign in again.' });
    } catch (error) { next(error); }
});

router.post('/forgot-password', async (req, res, next) => {
    try {
        const email = typeof req.body.email === 'string'
            ? req.body.email.trim().toLowerCase()
            : '';

        if (!email) {
            return res.status(400).json({ success: false, message: 'A valid email address is required.' });
        }

        const user = await User.findOne({ email });

        if (user) {
            const rawToken = crypto.randomBytes(32).toString('hex');
            user.passwordResetTokenHash = hashToken(rawToken);
            user.passwordResetExpiresAt = new Date(Date.now() + 15 * 60 * 1000);
            await user.save();

            const resetUrl = new URL('/reset-password', env.clientOrigin);
            resetUrl.searchParams.set('email', user.email);
            resetUrl.searchParams.set('token', rawToken);

            try {
                await sendPasswordResetEmail({ to: user.email, resetUrl: resetUrl.toString() });
            } catch (emailError) {
                user.passwordResetTokenHash = undefined;
                user.passwordResetExpiresAt = undefined;
                await user.save();
                throw emailError;
            }
        }

        // Keep the response identical whether or not the account exists.
        res.json({ success: true, message: 'If the account exists, password reset instructions will be sent.' });
    } catch (error) {
        next(error);
    }
});

router.post('/reset-password', async (req, res, next) => {
    try {
        if (!req.body.password || req.body.password.length < 8) return res.status(400).json({ success: false, message: 'Password must be at least 8 characters.' });
        const user = await User.findOne({ email: req.body.email?.toLowerCase() }).select('+passwordResetTokenHash');
        if (!user || !req.body.token || user.passwordResetTokenHash !== hashToken(req.body.token) || user.passwordResetExpiresAt < new Date()) {
            return res.status(400).json({ success: false, message: 'Invalid or expired reset request.' });
        }
        user.passwordHash = await hashPassword(req.body.password || '');
        user.passwordResetTokenHash = undefined;
        user.passwordResetExpiresAt = undefined;
        user.refreshTokenHash = undefined;
        await user.save();
        res.json({ success: true });
    } catch (error) {
        next(error);
    }
});

export { router as authRoutes };
