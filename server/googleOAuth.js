import crypto from 'node:crypto';

/**
 * Google OAuth 2.0 helpers for Gmail IMAP/SMTP (XOAUTH2) and token refresh.
 * The desktop app uses the loopback redirect flow with PKCE. The OAuth client
 * (Client ID / Client Secret) is configured locally by the user and never
 * shipped inside the public repository.
 */

const AUTH_ENDPOINT =
  process.env.GOOGLE_OAUTH_AUTH_URL || 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_ENDPOINT =
  process.env.GOOGLE_OAUTH_TOKEN_URL || 'https://oauth2.googleapis.com/token';
const USERINFO_ENDPOINT =
  process.env.GOOGLE_OAUTH_USERINFO_URL || 'https://openidconnect.googleapis.com/v1/userinfo';
const REVOKE_ENDPOINT =
  process.env.GOOGLE_OAUTH_REVOKE_URL || 'https://oauth2.googleapis.com/revoke';

// Full Gmail mail scope is required for IMAP/SMTP XOAUTH2. openid + email lets
// us identify the linked Google account without asking for extra permissions.
export const GOOGLE_OAUTH_SCOPES = ['openid', 'email', 'https://mail.google.com/'];

export function googleRedirectUri() {
  const port = Number(process.env.PORT) || 8787;
  return `http://127.0.0.1:${port}/api/oauth/google/callback`;
}

export function randomOAuthState() {
  return crypto.randomBytes(32).toString('hex');
}

export function createPkcePair() {
  const verifier = crypto.randomBytes(64).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

export function buildGoogleAuthUrl({ clientId, redirectUri, state, codeChallenge, loginHint }) {
  const url = new URL(AUTH_ENDPOINT);
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', GOOGLE_OAUTH_SCOPES.join(' '));
  url.searchParams.set('access_type', 'offline');
  url.searchParams.set('prompt', 'consent');
  url.searchParams.set('include_granted_scopes', 'true');
  url.searchParams.set('state', state);
  url.searchParams.set('code_challenge', codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  if (loginHint) url.searchParams.set('login_hint', loginHint);
  return url.toString();
}

function mapOAuthError(data, fallback) {
  const code = String(data?.error || '').trim();
  const description = String(data?.error_description || data?.error_uri || '').trim();
  if (code === 'invalid_grant') {
    return new Error('انتهت صلاحية ربط Google أو تم إلغاؤه. أعد الربط عبر Google من إعدادات العلبة.');
  }
  if (code === 'invalid_client' || code === 'unauthorized_client') {
    return new Error('بيانات Google OAuth Client غير صحيحة. تحقق من Client ID وClient Secret.');
  }
  if (code === 'redirect_uri_mismatch') {
    return new Error('عنوان إعادة التوجيه (Redirect URI) غير مسجّل في Google Cloud. أضف العنوان الظاهر في الإعدادات.');
  }
  if (code === 'access_denied') {
    return new Error('تم رفض منح الصلاحيات من حساب Google.');
  }
  if (code === 'invalid_scope') {
    return new Error('صلاحية Gmail المطلوبة غير مسموح بها في إعداد OAuth Consent Screen.');
  }
  const detail = description ? ` (${description.slice(0, 180)})` : '';
  return new Error(fallback || `تعذر إتمام عملية OAuth مع Google${code ? `: ${code}` : ''}${detail}`);
}

async function postForm(url, params) {
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: new URLSearchParams(params).toString(),
    });
  } catch (err) {
    throw new Error('تعذر الاتصال بخوادم Google. تحقق من اتصال الإنترنت ثم أعد المحاولة.');
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  return { res, data };
}

export async function exchangeGoogleCode({ code, clientId, clientSecret, redirectUri, codeVerifier }) {
  const params = {
    code: String(code || ''),
    client_id: String(clientId || ''),
    redirect_uri: String(redirectUri || ''),
    grant_type: 'authorization_code',
    code_verifier: String(codeVerifier || ''),
  };
  if (clientSecret) params.client_secret = String(clientSecret);
  const { res, data } = await postForm(TOKEN_ENDPOINT, params);
  if (!res.ok || !data || data.error) {
    throw mapOAuthError(data, 'تعذر تبادل رمز التفويض مع Google.');
  }
  if (!data.access_token) {
    throw new Error('لم يعد Google رمز وصول صالحًا. أعد المحاولة.');
  }
  return data;
}

export async function refreshGoogleAccessToken({ clientId, clientSecret, refreshToken }) {
  const params = {
    client_id: String(clientId || ''),
    refresh_token: String(refreshToken || ''),
    grant_type: 'refresh_token',
  };
  if (clientSecret) params.client_secret = String(clientSecret);
  const { res, data } = await postForm(TOKEN_ENDPOINT, params);
  if (!res.ok || !data || data.error) {
    throw mapOAuthError(data, 'تعذر تجديد ربط Google OAuth.');
  }
  if (!data.access_token) {
    throw new Error('لم يعد Google رمز وصول صالحًا. أعد الربط عبر Google.');
  }
  return data;
}

export function emailFromIdToken(idToken) {
  try {
    const parts = String(idToken || '').split('.');
    if (parts.length < 2) return '';
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    return String(payload?.email || '').trim().toLowerCase();
  } catch {
    return '';
  }
}

export async function fetchGoogleUserEmail(accessToken) {
  let res;
  try {
    res = await fetch(USERINFO_ENDPOINT, {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
    });
  } catch {
    throw new Error('تعذر الاتصال بخوادم Google للتحقق من الحساب.');
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok || !data || data.error) {
    throw mapOAuthError(data, 'تعذر معرفة عنوان Gmail المرتبط.');
  }
  return String(data.email || '').trim().toLowerCase();
}

export async function revokeGoogleToken(token) {
  if (!token) return false;
  try {
    const res = await fetch(`${REVOKE_ENDPOINT}?token=${encodeURIComponent(token)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    });
    return res.ok;
  } catch {
    return false;
  }
}
