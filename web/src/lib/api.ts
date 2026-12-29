/**
 * Axios instance pre-configured for the QuizBuilder API.
 *
 * Interceptors handle two concerns automatically:
 * - Request:  reads the `access_token` cookie and injects it as a Bearer header
 * - Response: on 401, clears auth cookies and redirects to /login (skipped on
 *             /take routes, which are public and use anonymous sessions)
 *
 * All API calls use a relative base URL (/api/v1). Next.js rewrites proxy those
 * requests to the API container on the internal Docker network, so the browser
 * always calls the same origin and there are no CORS or firewall issues.
 */

import axios from "axios";
import { tr } from "@/lib/i18n";

export const API_BASE = "/api/v1";

export const api = axios.create({ baseURL: API_BASE });

// Attach access token from cookie on every request
api.interceptors.request.use((config) => {
  if (typeof document !== "undefined") {
    const match = document.cookie.match(/(?:^|; )access_token=([^;]*)/);
    if (match) config.headers.Authorization = `Bearer ${decodeURIComponent(match[1])}`;
  }
  return config;
});

export function authToken(): string {
  const m = typeof document === "undefined" ? null : document.cookie.match(/(?:^|; )access_token=([^;]*)/);
  return m ? decodeURIComponent(m[1]) : "";
}

// The access token lasts an hour. Get another one quietly, so nobody is thrown out
// to the sign-in page in the middle of grading. Requests that fail together share it.
let refreshing: Promise<boolean> | null = null;
function refresh(): Promise<boolean> {
  const m = document.cookie.match(/(?:^|; )refresh_token=([^;]*)/);
  if (!m) return Promise.resolve(false);
  refreshing ??= axios.post(`${API_BASE}/auth/refresh`, { refresh_token: decodeURIComponent(m[1]) })
    .then((r) => { setAuthCookies(r.data.access_token, r.data.refresh_token); return true; }, () => false)
    .finally(() => { refreshing = null; });
  return refreshing;
}

// Messages from the server, in the reader's language. `detail_en` keeps the original.
api.interceptors.response.use((r) => r, (err) => {
  const data = err?.response?.data;
  if (data && typeof data.detail === "string") {
    data.detail_en = data.detail;
    const wait = data.detail.match(/^Too many wrong passwords\. Try again in (\d+) seconds\.$/);
    data.detail = wait ? tr("Too many wrong passwords. Try again in {0} seconds.", wait[1]) : tr(data.detail);
  }
  return Promise.reject(err);
});

api.interceptors.response.use((r) => r, async (err) => {
  const cfg = err?.config;
  const mine = authToken();
  if (err?.response?.status === 401 && cfg && !cfg.retried && mine && !String(cfg.url).startsWith("/auth/") && (await refresh())) {
    return api({ ...cfg, retried: true });
  }
  return Promise.reject(err);
});

// On 401, clear cookies and redirect to login — but not on public /take routes,
// and not for the sign-in request itself: a wrong password is also a 401, and
// reloading the login page would wipe the error before anyone could read it.
api.interceptors.response.use(
  (res) => res,
  (err) => {
    const url: string = err?.config?.url ?? "";
    if (
      err?.response?.status === 401 &&
      typeof window !== "undefined" &&
      !url.startsWith("/auth/") &&
      !window.location.pathname.startsWith("/take") &&
      window.location.pathname !== "/login"
    ) {
      clearAuthCookies();
      window.location.href = "/login";
    }
    return Promise.reject(err);
  }
);

/**
 * Persist both JWT tokens as session cookies after a successful login.
 * SameSite=Lax prevents CSRF while allowing same-site navigation.
 * No Secure flag — dev runs over HTTP; production should enforce HTTPS at the
 * reverse proxy level.
 */
export function setAuthCookies(accessToken: string, refreshToken: string) {
  document.cookie = `access_token=${encodeURIComponent(accessToken)}; path=/; SameSite=Lax`;
  document.cookie = `refresh_token=${encodeURIComponent(refreshToken)}; path=/; SameSite=Lax`;
}

/** Expire both auth cookies immediately (logout or forced re-auth). */
export function clearAuthCookies() {
  document.cookie = "access_token=; path=/; max-age=0";
  document.cookie = "refresh_token=; path=/; max-age=0";
}
