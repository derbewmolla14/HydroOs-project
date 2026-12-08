import axios from 'axios';

function normalizeApiBaseUrl(configuredUrl) {
    let value = String(configuredUrl || '/api/v1').trim();
    while (value.endsWith('/')) value = value.slice(0, -1);
    if (!value) return '/api/v1';
    if (value === '/api/v1' || value.endsWith('/api/v1')) return value;
    if (value.endsWith('/api')) return value + '/v1';
    // A Render service origin alone is not an API prefix. Always include the
    // versioned backend mount so requests never fall through to /auth/*.
    return value + '/api/v1';
}

export const api = axios.create({
    baseURL: normalizeApiBaseUrl(import.meta.env.VITE_API_BASE_URL),
    withCredentials: true,
    headers: { 'Content-Type': 'application/json' }
});

// The legacy water-level endpoint is intentionally a public sensor bridge and
// responds with Access-Control-Allow-Origin: *. Do not attach cookies to it.
api.interceptors.request.use((config) => {
    const requestUrl = String(config.url || '').split('?')[0];
    if (/^\/?water-level\/?$/.test(requestUrl)) {
        config.withCredentials = false;
    }
    return config;
});

// Refresh the short-lived access cookie once when several protected requests
// expire together. The refresh cookie is HttpOnly and scoped to /api/v1/auth.
let refreshPromise = null;
const authEndpoints = ['/auth/login', '/auth/register', '/auth/refresh', '/auth/logout'];

api.interceptors.response.use(
    (response) => response,
    async (error) => {
        const originalRequest = error.config;
        const requestUrl = String(originalRequest?.url || '').split('?')[0];
        const isAuthEndpoint = authEndpoints.some((path) => requestUrl.endsWith(path));

        if (error.response?.status !== 401 || !originalRequest || originalRequest._hydroosRetried || isAuthEndpoint) {
            return Promise.reject(error);
        }

        originalRequest._hydroosRetried = true;
        try {
            if (!refreshPromise) {
                refreshPromise = api.post('/auth/refresh').then((response) => {
                    if (typeof window !== 'undefined') window.dispatchEvent(new Event('hydroos:session-refreshed'));
                    return response;
                }).finally(() => {
                    refreshPromise = null;
                });
            }
            await refreshPromise;
            return api(originalRequest);
        } catch (refreshError) {
            if (typeof window !== 'undefined') {
                window.dispatchEvent(new Event('hydroos:session-expired'));
            }
            return Promise.reject(refreshError);
        }
    }
);
