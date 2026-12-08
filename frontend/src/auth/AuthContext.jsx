import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { disconnectDashboardSocket, getDashboardSocket } from '../realtime/socket';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
    const [user, setUser] = useState(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        const handleSessionExpired = () => {
            setUser(null);
            disconnectDashboardSocket();
        };
        const handleSessionRefreshed = () => {
            disconnectDashboardSocket();
            // Reconnect using the newly rotated HttpOnly access cookie so the
            // server can restore the user's organization-scoped room.
            getDashboardSocket();
        };
        window.addEventListener('hydroos:session-expired', handleSessionExpired);
        window.addEventListener('hydroos:session-refreshed', handleSessionRefreshed);
        api.get('/auth/me').then(({ data }) => setUser(data.user)).catch(() => setUser(null)).finally(() => setLoading(false));
        return () => {
            window.removeEventListener('hydroos:session-expired', handleSessionExpired);
            window.removeEventListener('hydroos:session-refreshed', handleSessionRefreshed);
        };
    }, []);

    useEffect(() => {
        if (user) getDashboardSocket();
        else disconnectDashboardSocket();
    }, [user?.id, user?._id]);

    const value = useMemo(() => ({
        user,
        loading,
        async refreshUser() {
            const { data } = await api.get('/auth/me');
            setUser(data.user);
            return data.user;
        },
        async register(form) {
            const { data } = await api.post('/auth/register', form);
            setUser(data.user);
            return data.user;
        },
        async login(email, password) {
            const { data } = await api.post('/auth/login', { email, password });
            setUser(data.user);
            return data.user;
        },
        async logout() {
            await api.post('/auth/logout');
            setUser(null);
        }
    }), [loading, user]);

    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
    const context = useContext(AuthContext);
    if (!context) throw new Error('useAuth must be used inside AuthProvider.');
    return context;
}
