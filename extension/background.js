/*
 * Infotray — proprietary source. Copyright (c) 2026 Infotray.
 *
 * COPYING THIS EXTENSION'S FUNCTIONALITIES, CODE, DESIGN, AND IDEA ARE STRICTLY RESTRICTED. THIS IDEA IS PATENTED, INCLUDING FUNCTIONALITIES, DESIGN, FUNCTIONS, FEATURES, AND CODE AND BUILDS.
 *
 * All rights reserved. See LICENSE and NOTICE.md. No permission is granted to
 * copy, clone, reverse engineer, or reuse this code, design, or functionality.
 */

'use strict';

/* Classic service worker: load public runtime configuration at top level. */
importScripts('config.js');

/*
 * Infotray background service worker
 * --------------------------------------
 * The background page is the only place that touches the master key.
 * Content scripts ask it to unlock / decrypt / encrypt. The derived key is
 * kept in chrome.storage.session (memory only, trusted contexts only) and is
 * dropped when the browser closes or when the user's auto-lock window expires.
 */

const VAULT_KEY = 'infotray_vault_enc_v1';
const LEGACY_KEY = 'infotray_vault';
const SESSION_KEY = 'infotray_session_key';
const SESSION_ACTIVITY = 'infotray_session_activity';
const AUTO_LOCK_ENABLED_KEY = 'infotray_auto_lock_enabled';
const AUTO_LOCK_MINUTES_KEY = 'infotray_auto_lock_minutes';
const LAST_ACTIVITY_KEY = 'infotray_last_activity';

const AUTH_KEY = 'infotray_auth_enc_v1';
const DEVICE_ID_KEY = 'infotray_device_id';
const USAGE_KEY = 'infotray_usage_v1';
const AUTH_FLOW_KEY = 'infotray_auth_flow_v1';

const API_TIMEOUT_MS = 20000;
const LOGOUT_TIMEOUT_MS = 5000;
const AUTH_ERROR_CODES = new Set(['AUTH_REQUIRED', 'INVALID_TOKEN', 'TOKEN_REVOKED']);
const PLAN_REFRESH_TTL_MS = 5 * 60 * 1000;
/* SECURITY GUARD (L5): reject oversized serialized vault payloads before any
 * encryption or key derivation work. "unlimitedStorage" removes the default
 * chrome.storage.local quota; this bound keeps payload processing bounded. */
const MAX_VAULT_JSON_BYTES = 40 * 1024 * 1024;
const FILL_UNDO_TTL_MS = 10 * 60 * 1000;
const FILL_UNDO_LIMIT = 20;

/* Per-tab page-fill undo registrations. Each item is only an opaque fill
 * session id, the frame that owns it and a timestamp. No vault data, tokens
 * or field values are ever stored here. */
const fillUndoStacks = new Map();

const INFOTRAY_CONFIG = self.INFOTRAY_CONFIG || {};
const API_BASE = typeof INFOTRAY_CONFIG.API_BASE === 'string'
    ? INFOTRAY_CONFIG.API_BASE.replace(/\/+$/, '')
    : '';
const GOOGLE_CLIENT_ID = typeof INFOTRAY_CONFIG.GOOGLE_CLIENT_ID === 'string'
    ? INFOTRAY_CONFIG.GOOGLE_CLIENT_ID
    : '';
const EXTENSION_VERSION = chrome.runtime.getManifest().version;

/* Device-bound key: a non-extractable AES-GCM key kept in IndexedDB. The
 * password-encrypted vault is wrapped inside a second AES-GCM layer sealed
 * with this key. Copying only chrome.storage.local (or an exported backup)
 * is therefore not enough to decrypt the live vault on this device. */
const DEVICE_DB = 'infotray_device_keys_v1';
const DEVICE_STORE = 'keys';
const DEVICE_KEY_ID = 'vault-device-key';

const PBKDF2_ITERATIONS = 600000;
const AUTO_LOCK_DEFAULT_MINUTES = 10;
const AUTO_LOCK_MIN_MINUTES = 1;
const AUTO_LOCK_MAX_MINUTES = 120;
const MIN_PASSWORD_LENGTH = 8;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

/* ------------------------------------------------------------------ */
/* encoding helpers                                                    */
/* ------------------------------------------------------------------ */

function bytesToBase64(bytes) {
    const chunk = 0x8000;
    let binary = '';
    for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
}

function base64ToBytes(value) {
    const binary = atob(String(value));
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
    return out;
}

function randomBytes(length) {
    return crypto.getRandomValues(new Uint8Array(length));
}

/* ------------------------------------------------------------------ */
/* crypto                                                              */
/* ------------------------------------------------------------------ */

async function deriveKey(password, saltBytes, iterations) {
    const material = await crypto.subtle.importKey(
        'raw',
        textEncoder.encode(password),
        { name: 'PBKDF2' },
        false,
        ['deriveKey']
    );

    return crypto.subtle.deriveKey(
        {
            name: 'PBKDF2',
            salt: saltBytes,
            iterations,
            hash: 'SHA-256'
        },
        material,
        { name: 'AES-GCM', length: 256 },
        true,
        ['encrypt', 'decrypt']
    );
}

async function encryptJson(value, key) {
    const iv = randomBytes(12);
    const plaintext = textEncoder.encode(JSON.stringify(value));
    const ciphertext = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv },
        key,
        plaintext
    );

    return {
        iv: bytesToBase64(iv),
        data: bytesToBase64(new Uint8Array(ciphertext))
    };
}

async function decryptJson(blob, key) {
    const plaintext = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: base64ToBytes(blob.iv) },
        key,
        base64ToBytes(blob.data)
    );

    return JSON.parse(textDecoder.decode(plaintext));
}

function readBlob(raw) {
    if (!raw || typeof raw !== 'object' || raw.v !== 1) return null;
    const kdf = raw.kdf;
    if (!kdf || kdf.name !== 'PBKDF2' || kdf.hash !== 'SHA-256') return null;
    if (typeof kdf.salt !== 'string' || !kdf.salt) return null;

    const iterations = Number(kdf.iterations);
    if (!Number.isInteger(iterations) || iterations < 100000 || iterations > 2000000) {
        return null;
    }

    if (typeof raw.iv !== 'string' || typeof raw.data !== 'string') return null;
    return raw;
}

/* ------------------------------------------------------------------ */
/* device-bound key (IndexedDB, non-extractable)                       */
/* ------------------------------------------------------------------ */

function openDeviceDb() {
    return new Promise((resolve, reject) => {
        let request;
        try {
            request = indexedDB.open(DEVICE_DB, 1);
        } catch (error) {
            reject(error);
            return;
        }

        request.onupgradeneeded = () => {
            const db = request.result;
            if (!db.objectStoreNames.contains(DEVICE_STORE)) {
                db.createObjectStore(DEVICE_STORE);
            }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error('indexeddb open failed'));
        request.onblocked = () => reject(new Error('indexeddb blocked'));
    });
}

async function readDeviceKey() {
    const db = await openDeviceDb();
    try {
        return await new Promise((resolve, reject) => {
            const tx = db.transaction(DEVICE_STORE, 'readonly');
            const req = tx.objectStore(DEVICE_STORE).get(DEVICE_KEY_ID);
            req.onsuccess = () => resolve(req.result || null);
            req.onerror = () => reject(req.error || new Error('indexeddb read failed'));
        });
    } finally {
        db.close();
    }
}

async function createDeviceKey() {
    const key = await crypto.subtle.generateKey(
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt']
    );

    const db = await openDeviceDb();
    try {
        await new Promise((resolve, reject) => {
            const tx = db.transaction(DEVICE_STORE, 'readwrite');
            tx.objectStore(DEVICE_STORE).put(key, DEVICE_KEY_ID);
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error || new Error('indexeddb write failed'));
            tx.onabort = () => reject(tx.error || new Error('indexeddb write aborted'));
        });
    } finally {
        db.close();
    }

    return key;
}

async function getDeviceKey(create) {
    let key = null;
    try {
        key = await readDeviceKey();
    } catch (_) {
        key = null;
    }
    if (!key && create) key = await createDeviceKey();
    return key;
}

async function wrapInnerBlob(inner) {
    const deviceKey = await getDeviceKey(true);
    if (!deviceKey) throw new Error('device key unavailable');
    const payload = await encryptJson(inner, deviceKey);
    return {
        v: 3,
        device: { iv: payload.iv, data: payload.data },
        updatedAt: Date.now()
    };
}

async function unwrapOuterBlob(raw) {
    const deviceKey = await getDeviceKey(false);
    if (!deviceKey) return null;
    try {
        return readBlob(await decryptJson(raw.device, deviceKey));
    } catch (_) {
        return null;
    }
}

/* ------------------------------------------------------------------ */
/* auto-lock settings (shared with the content script)                 */
/* ------------------------------------------------------------------ */

function clampAutoLockMinutes(value) {
    const minutes = Number(value);
    if (!Number.isFinite(minutes)) return AUTO_LOCK_DEFAULT_MINUTES;
    return Math.max(
        AUTO_LOCK_MIN_MINUTES,
        Math.min(AUTO_LOCK_MAX_MINUTES, Math.round(minutes))
    );
}

async function getAutoLockSettings() {
    let enabled = false;
    let minutes = AUTO_LOCK_DEFAULT_MINUTES;

    try {
        const stored = await chrome.storage.local.get([
            AUTO_LOCK_ENABLED_KEY,
            AUTO_LOCK_MINUTES_KEY
        ]);
        if (stored && stored[AUTO_LOCK_ENABLED_KEY] === true) enabled = true;
        if (stored && stored[AUTO_LOCK_MINUTES_KEY] != null) {
            minutes = clampAutoLockMinutes(stored[AUTO_LOCK_MINUTES_KEY]);
        }
    } catch (_) {
        /* fall back to the defaults when local storage is unavailable */
    }

    return { enabled, minutes };
}

async function readGlobalActivity() {
    try {
        const stored = await chrome.storage.local.get(LAST_ACTIVITY_KEY);
        const value = Number(stored && stored[LAST_ACTIVITY_KEY]);
        return Number.isFinite(value) && value > 0 ? value : 0;
    } catch (_) {
        return 0;
    }
}

function autoLockMs(minutes) {
    return clampAutoLockMinutes(minutes) * 60 * 1000;
}

/* ------------------------------------------------------------------ */
/* session key (memory only)                                           */
/* ------------------------------------------------------------------ */

async function writeGlobalActivity(now) {
    try {
        await chrome.storage.local.set({ [LAST_ACTIVITY_KEY]: now });
    } catch (_) {
        /* best effort: session activity still enforces expiry */
    }
}

async function storeSessionKey(key) {
    const raw = await crypto.subtle.exportKey('raw', key);
    const now = Date.now();
    await chrome.storage.session.set({
        [SESSION_KEY]: bytesToBase64(new Uint8Array(raw)),
        [SESSION_ACTIVITY]: now
    });
    await writeGlobalActivity(now);
}

async function touchSession() {
    const now = Date.now();
    try {
        await chrome.storage.session.set({ [SESSION_ACTIVITY]: now });
    } catch (_) {
        /* session storage can be unavailable in very old browsers */
    }
    await writeGlobalActivity(now);
}

async function clearSessionKey() {
    try {
        await chrome.storage.session.remove([SESSION_KEY, SESSION_ACTIVITY]);
    } catch (_) {
        /* ignore */
    }
}

async function getUnlockedKey() {
    let session;
    try {
        session = await chrome.storage.session.get([SESSION_KEY, SESSION_ACTIVITY]);
    } catch (_) {
        return null;
    }

    if (!session[SESSION_KEY]) return null;

    const settings = await getAutoLockSettings();
    if (settings.enabled) {
        /* Tabs share one activity clock so an active tab keeps the session
         * alive for new tabs; the newest of the shared and session stamps wins. */
        const lastActivity = Math.max(
            await readGlobalActivity(),
            Number(session[SESSION_ACTIVITY]) || 0
        );
        if (Date.now() - lastActivity > autoLockMs(settings.minutes)) {
            await clearSessionKey();
            fillUndoStacks.clear();
            broadcastToAllTabs({ action: 'it_locked' });
            return null;
        }
    }

    try {
        const raw = base64ToBytes(session[SESSION_KEY]);
        return await crypto.subtle.importKey(
            'raw',
            raw,
            { name: 'AES-GCM' },
            false,
            ['encrypt', 'decrypt']
        );
    } catch (_) {
        await clearSessionKey();
        return null;
    }
}

if (chrome.storage.session && chrome.storage.session.setAccessLevel) {
    chrome.storage.session
        .setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' })
        .catch(() => {});
}

/* ------------------------------------------------------------------ */
/* storage helpers                                                     */
/* ------------------------------------------------------------------ */

async function readStoredRaw() {
    const stored = await chrome.storage.local.get(VAULT_KEY);
    const raw = stored[VAULT_KEY];
    return raw && typeof raw === 'object' ? raw : null;
}

async function writeStoredRaw(raw) {
    await chrome.storage.local.set({ [VAULT_KEY]: raw });
}

/* Returns the password-encrypted inner blob, whether it is stored bare
 * (legacy / fallback) or wrapped by the device key. */
async function resolveStoredInner(raw) {
    if (!raw || typeof raw !== 'object') {
        return { inner: null, deviceBound: false, reason: 'BAD_BACKUP' };
    }

    if (raw.v === 3 && raw.device) {
        const inner = await unwrapOuterBlob(raw);
        if (!inner) {
            return { inner: null, deviceBound: true, reason: 'DEVICE_KEY_MISSING' };
        }
        return { inner, deviceBound: true };
    }

    const inner = readBlob(raw);
    if (!inner) {
        return { inner: null, deviceBound: false, reason: 'BAD_BACKUP' };
    }
    return { inner, deviceBound: false };
}

async function storeWrappedInner(inner) {
    try {
        await writeStoredRaw(await wrapInnerBlob(inner));
        return true;
    } catch (_) {
        /* IndexedDB can be unavailable in exotic profiles. Fall back to the
         * password-only envelope so the user never loses access; status will
         * report deviceBound:false in that case. */
        await writeStoredRaw(inner);
        return false;
    }
}

function enqueueVaultWrite(task) {
    const run = vaultWriteChain.then(task);
    vaultWriteChain = run.then(() => {}, () => {});
    return run;
}

function innerUpdatedAt(inner) {
    const value = inner && inner.updatedAt;
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function staleVaultResponse(inner, expectedUpdatedAt) {
    const currentUpdatedAt = innerUpdatedAt(inner);
    if (
        currentUpdatedAt === null
        || typeof expectedUpdatedAt !== 'number'
        || !Number.isFinite(expectedUpdatedAt)
        || expectedUpdatedAt === currentUpdatedAt
    ) {
        return null;
    }
    return { error: 'STALE_VAULT', updatedAt: currentUpdatedAt };
}

function emptyVault() {
    return {
        version: 2,
        profiles: [{ id: 'p_self', name: 'Self', items: [] }]
    };
}

function serializedByteSize(value) {
    if (value == null) return 0;
    try {
        const json = JSON.stringify(value);
        return typeof json === 'string' ? textEncoder.encode(json).length : Infinity;
    } catch (_) {
        return Infinity;
    }
}

function vaultTooLarge() {
    return {
        error: 'VAULT_TOO_LARGE',
        code: 'VAULT_TOO_LARGE',
        message: 'Vault data exceeds the 40 MB limit.'
    };
}

/* ------------------------------------------------------------------ */
/* account auth + API                                                  */
/* ------------------------------------------------------------------ */

/*
 * Google OAuth setup (public values only):
 * The Google Cloud OAuth client for this extension must allow the redirect URI
 *   https://plhfdejgildalnehgcmpiaoajooedgpc.chromiumapp.org/
 * which is what chrome.identity.getRedirectURL() returns for the extension ID
 * pinned by the manifest "key". The OAuth client is a public client: only its
 * client ID ships (in config.js). Never put a Google OAuth client secret in
 * the extension; it cannot be kept secret there and must stay server-side.
 */

/* SECURITY GUARD (M1): every vault read/mutate action must stay in this set.
 * An iframe may only use it_relay / it_relay_to_top for same-origin fill
 * results; it must never be able to request, export or import the vault. */
const TOP_FRAME_ONLY = new Set([
    'vault_status',
    'vault_setup',
    'vault_unlock',
    'vault_get',
    'vault_touch',
    'vault_save',
    'vault_lock',
    'vault_export',
    'vault_import',
    'account_status',
    'account_login_google',
    'account_validate_referral',
    'account_redeem_code',
    'account_refresh',
    'account_logout',
    'account_create_checkout',
    'account_payment_status',
    'account_bug_report',
    'usage_get',
    'usage_increment',
    'fill_undo_request'
]);

let deviceIdCache = null;
let authSessionCache = null;
let authSessionReady = false;
let planRefreshPromise = null;
let planRefreshRetryAt = 0;
let usageWriteChain = Promise.resolve();
let vaultWriteChain = Promise.resolve();

function safeMessage(value, fallback) {
    const text = typeof value === 'string' ? value.trim() : '';
    return (text || fallback || 'Request failed.').slice(0, 240);
}

function toEpochMs(value) {
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
        return value < 1e12 ? Math.round(value * 1000) : Math.round(value);
    }
    if (typeof value === 'string' && value) {
        const numeric = Number(value);
        if (Number.isFinite(numeric) && numeric > 0) return toEpochMs(numeric);
        const parsed = Date.parse(value);
        if (Number.isFinite(parsed)) return parsed;
    }
    return 0;
}

function normalizeAuthSession(value) {
    if (!value || typeof value !== 'object') return null;
    if (typeof value.token !== 'string' || !value.token) return null;

    const expiresAt = toEpochMs(value.expiresAt);
    if (!expiresAt || expiresAt <= Date.now()) return null;

    return {
        token: value.token,
        expiresAt,
        user: value.user && typeof value.user === 'object' ? value.user : null,
        plan: value.plan === undefined ? null : value.plan,
        planCheckedAt: toEpochMs(value.planCheckedAt) || 0,
        savedAt: Number(value.savedAt) || Date.now()
    };
}

function referralCodeValue(value) {
    if (typeof value !== 'string') return '';
    return value.trim().slice(0, 64);
}

function base64UrlEncode(bytes) {
    return bytesToBase64(bytes)
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/g, '');
}

async function pkceChallenge(verifier) {
    const digest = await crypto.subtle.digest('SHA-256', textEncoder.encode(verifier));
    return base64UrlEncode(new Uint8Array(digest));
}

function parseOAuthRedirect(value) {
    try {
        const url = new URL(String(value));
        const params = new URLSearchParams(url.search);
        if (url.hash && url.hash.length > 1) {
            const hashParams = new URLSearchParams(url.hash.slice(1));
            hashParams.forEach((item, key) => {
                if (!params.has(key)) params.set(key, item);
            });
        }
        return params;
    } catch (_) {
        return null;
    }
}

function authFlowError(error) {
    const text = error && error.message ? String(error.message) : '';
    if (/cancel|denied|did not approve|closed/i.test(text)) {
        return { ok: false, code: 'AUTH_CANCELLED', message: 'Google sign-in was cancelled.' };
    }
    return { ok: false, code: 'AUTH_FLOW_FAILED', message: 'Google sign-in could not be completed.' };
}

function isAllowedCheckoutUrl(value) {
    if (typeof value !== 'string' || !value) return false;
    try {
        const target = new URL(value);
        const base = new URL(API_BASE);
        return target.protocol === 'https:' &&
            target.origin === base.origin &&
            value.startsWith(API_BASE);
    } catch (_) {
        return false;
    }
}

async function getDeviceId() {
    if (deviceIdCache) return deviceIdCache;

    try {
        const stored = await chrome.storage.local.get(DEVICE_ID_KEY);
        const existing = stored[DEVICE_ID_KEY];
        if (typeof existing === 'string' && existing) {
            deviceIdCache = existing;
            return existing;
        }
    } catch (_) {
        /* fall through and create a new id */
    }

    const id = crypto.randomUUID();
    deviceIdCache = id;
    try {
        await chrome.storage.local.set({ [DEVICE_ID_KEY]: id });
    } catch (_) {
        /* memory-only fallback for this worker lifetime */
    }
    return id;
}

async function readAuthRaw() {
    try {
        const stored = await chrome.storage.local.get(AUTH_KEY);
        const raw = stored[AUTH_KEY];
        if (!raw || typeof raw !== 'object' || raw.v !== 1) return null;
        if (typeof raw.iv !== 'string' || typeof raw.data !== 'string') return null;
        return raw;
    } catch (_) {
        return null;
    }
}

async function clearAuthSession() {
    authSessionCache = null;
    authSessionReady = true;
    try {
        await chrome.storage.local.remove(AUTH_KEY);
    } catch (_) {
        /* ignore */
    }
}

async function storeAuthSession(session) {
    const deviceKey = await getDeviceKey(true);
    if (!deviceKey) throw new Error('device key unavailable');

    const payload = await encryptJson(session, deviceKey);
    await chrome.storage.local.set({
        [AUTH_KEY]: {
            v: 1,
            iv: payload.iv,
            data: payload.data,
            updatedAt: Date.now()
        }
    });

    authSessionCache = session;
    authSessionReady = true;
}

async function loadAuthSession() {
    if (authSessionReady) return authSessionCache;
    authSessionReady = true;

    const raw = await readAuthRaw();
    if (!raw) {
        authSessionCache = null;
        return null;
    }

    const deviceKey = await getDeviceKey(false);
    if (!deviceKey) {
        authSessionCache = null;
        return null;
    }

    let session = null;
    try {
        session = normalizeAuthSession(
            await decryptJson({ iv: raw.iv, data: raw.data }, deviceKey)
        );
    } catch (_) {
        session = null;
    }

    if (!session) {
        await clearAuthSession();
        return null;
    }

    authSessionCache = session;
    return session;
}

async function apiFetch(path, options = {}) {
    if (!API_BASE || !/^https:\/\//i.test(API_BASE)) {
        return { ok: false, code: 'CONFIG_ERROR', message: 'Infotray is not configured.' };
    }

    const method = options.method || 'GET';
    const useAuth = options.auth === true;
    const timeoutMs = Number(options.timeoutMs) || API_TIMEOUT_MS;

    let token = '';
    if (useAuth) {
        const session = await loadAuthSession();
        if (!session) {
            return {
                ok: false,
                code: 'AUTH_REQUIRED',
                message: 'Sign in to continue.',
                signedOut: true
            };
        }
        token = session.token;
    }

    const headers = {
        'Content-Type': 'application/json',
        'X-Device-Id': await getDeviceId()
    };
    if (token) headers.Authorization = `Bearer ${token}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
        const response = await fetch(API_BASE + path, {
            method,
            headers,
            body: options.body === undefined ? undefined : JSON.stringify(options.body),
            credentials: 'omit',
            cache: 'no-store',
            signal: controller.signal
        });

        let data = null;
        const rawText = await response.text();
        if (rawText) {
            try {
                data = JSON.parse(rawText);
            } catch (_) {
                data = null;
            }
        }

        if (!response.ok) {
            const error = data && data.error && typeof data.error === 'object' ? data.error : {};
            const code = typeof error.code === 'string' && error.code
                ? error.code
                : `HTTP_${response.status}`;

            if (useAuth && (response.status === 401 || AUTH_ERROR_CODES.has(code))) {
                await clearAuthSession();
                return {
                    ok: false,
                    code: AUTH_ERROR_CODES.has(code) ? code : 'AUTH_REQUIRED',
                    message: safeMessage(error.message, 'Your session expired. Sign in again.'),
                    signedOut: true
                };
            }

            return {
                ok: false,
                code,
                message: safeMessage(error.message, 'Request failed.')
            };
        }

        return {
            ok: true,
            status: response.status,
            data: data && typeof data === 'object' ? data : {}
        };
    } catch (error) {
        const timedOut = error && error.name === 'AbortError';
        return {
            ok: false,
            code: timedOut ? 'TIMEOUT' : 'NETWORK',
            message: timedOut ? 'The request timed out.' : 'Could not reach Infotray.'
        };
    } finally {
        clearTimeout(timer);
    }
}

async function refreshAuthSession() {
    const response = await apiFetch('/api/auth/me', { method: 'GET', auth: true });
    if (!response.ok) return response;

    const session = await loadAuthSession();
    if (!session) {
        return {
            ok: false,
            code: 'AUTH_REQUIRED',
            message: 'Sign in to continue.',
            signedOut: true
        };
    }

    const data = response.data || {};
    const updated = {
        ...session,
        user: data.user && typeof data.user === 'object' ? data.user : session.user,
        plan: data.plan !== undefined ? data.plan : session.plan,
        planCheckedAt: Date.now(),
        savedAt: Date.now()
    };

    try {
        await storeAuthSession(updated);
    } catch (_) {
        return { ok: false, code: 'STORAGE_ERROR', message: 'Could not refresh the session.' };
    }

    broadcastToAllTabs({ type: 'it_account_updated' });
    return { ok: true, user: updated.user, plan: updated.plan };
}

async function loginWithGoogle(referralCode) {
    if (!GOOGLE_CLIENT_ID) {
        return { ok: false, code: 'CONFIG_ERROR', message: 'Google sign-in is not configured.' };
    }

    const state = base64UrlEncode(randomBytes(24));
    const verifier = base64UrlEncode(randomBytes(48));
    const challenge = await pkceChallenge(verifier);
    const redirectUri = chrome.identity.getRedirectURL();

    try {
        await chrome.storage.session.set({
            [AUTH_FLOW_KEY]: { state, verifier, createdAt: Date.now() }
        });
    } catch (_) {
        return { ok: false, code: 'STORAGE_ERROR', message: 'Could not start Google sign-in.' };
    }

    const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    authUrl.searchParams.set('client_id', GOOGLE_CLIENT_ID);
    authUrl.searchParams.set('redirect_uri', redirectUri);
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('scope', 'openid email profile');
    authUrl.searchParams.set('code_challenge', challenge);
    authUrl.searchParams.set('code_challenge_method', 'S256');
    authUrl.searchParams.set('state', state);
    authUrl.searchParams.set('prompt', 'select_account');

    let redirectResult;
    try {
        redirectResult = await chrome.identity.launchWebAuthFlow({
            url: authUrl.toString(),
            interactive: true
        });
    } catch (error) {
        try {
            await chrome.storage.session.remove(AUTH_FLOW_KEY);
        } catch (_) {
            /* ignore */
        }
        return authFlowError(error);
    }

    let flow = null;
    try {
        const stored = await chrome.storage.session.get(AUTH_FLOW_KEY);
        flow = stored[AUTH_FLOW_KEY] || null;
        await chrome.storage.session.remove(AUTH_FLOW_KEY);
    } catch (_) {
        flow = null;
    }

    if (!flow || flow.state !== state || typeof flow.verifier !== 'string') {
        return {
            ok: false,
            code: 'AUTH_STATE_MISMATCH',
            message: 'Sign-in session expired. Try again.'
        };
    }

    const params = parseOAuthRedirect(redirectResult);
    if (!params) {
        return {
            ok: false,
            code: 'AUTH_FLOW_FAILED',
            message: 'Google sign-in returned an invalid response.'
        };
    }

    if ((params.get('state') || '') !== flow.state) {
        return {
            ok: false,
            code: 'AUTH_STATE_MISMATCH',
            message: 'Sign-in session expired. Try again.'
        };
    }

    const oauthError = params.get('error');
    if (oauthError) {
        return {
            ok: false,
            code: oauthError === 'access_denied' ? 'AUTH_CANCELLED' : 'AUTH_FLOW_FAILED',
            message: oauthError === 'access_denied'
                ? 'Google sign-in was cancelled.'
                : 'Google sign-in could not be completed.'
        };
    }

    const code = params.get('code');
    if (!code) {
        return {
            ok: false,
            code: 'AUTH_FLOW_FAILED',
            message: 'Google did not return an authorization code.'
        };
    }

    const response = await apiFetch('/api/auth/google/code', {
        method: 'POST',
        body: {
            code,
            redirectUri,
            codeVerifier: flow.verifier,
            referralCode: referralCode || undefined,
            deviceId: await getDeviceId(),
            deviceName: 'Infotray Extension ' + EXTENSION_VERSION
        }
    });
    if (!response.ok) return response;

    const data = response.data || {};
    const token = typeof data.token === 'string' ? data.token : '';
    const expiresAt = toEpochMs(data.expiresAt);
    if (!token || !expiresAt) {
        return { ok: false, code: 'BAD_AUTH_RESPONSE', message: 'Sign-in could not be completed.' };
    }

    const session = {
        token,
        expiresAt,
        user: data.user && typeof data.user === 'object' ? data.user : null,
        plan: data.plan === undefined ? null : data.plan,
        planCheckedAt: Date.now(),
        savedAt: Date.now()
    };

    try {
        await storeAuthSession(session);
    } catch (_) {
        return { ok: false, code: 'STORAGE_ERROR', message: 'Could not save the sign-in session.' };
    }

    broadcastToAllTabs({ type: 'it_account_updated' });

    const result = { ok: true, user: session.user, plan: session.plan };
    if (typeof data.appliedReferral === 'string' && data.appliedReferral) {
        result.appliedReferral = data.appliedReferral;
    }
    return result;
}

function normalizeUsage(raw) {
    const drags = raw && Number.isFinite(Number(raw.drags))
        ? Math.max(0, Math.floor(Number(raw.drags)))
        : 0;
    return { drags };
}

async function readUsage() {
    try {
        const stored = await chrome.storage.local.get(USAGE_KEY);
        return normalizeUsage(stored[USAGE_KEY]);
    } catch (_) {
        return { drags: 0 };
    }
}

function incrementUsage(counter) {
    if (counter !== 'drags') {
        return Promise.resolve({
            ok: false,
            code: 'BAD_COUNTER',
            message: 'Unknown usage counter.'
        });
    }

    const run = usageWriteChain.then(async () => {
        const usage = await readUsage();
        const next = { drags: usage.drags + 1 };

        try {
            await chrome.storage.local.set({
                [USAGE_KEY]: { v: 1, drags: next.drags, updatedAt: Date.now() }
            });
        } catch (_) {
            return { ok: false, code: 'STORAGE_ERROR', message: 'Could not update usage.' };
        }

        return { ok: true, usage: next };
    });

    usageWriteChain = run.catch(() => {});
    return run;
}

/* ------------------------------------------------------------------ */
/* messaging                                                           */
/* ------------------------------------------------------------------ */

function broadcastToAllTabs(message) {
    chrome.tabs.query({}, (tabs) => {
        (tabs || []).forEach((tab) => {
            if (tab && tab.id != null) {
                chrome.tabs.sendMessage(tab.id, message, () => {
                    // Reading lastError prevents noisy "receiving end does not exist".
                    void chrome.runtime.lastError;
                });
            }
        });
    });
}

function senderTabId(sender) {
    return sender && sender.tab && typeof sender.tab.id === 'number' ? sender.tab.id : null;
}

function broadcastVaultUpdated(updatedAt, sourceTabId) {
    if (typeof updatedAt !== 'number' || !Number.isFinite(updatedAt)) return;
    const message = { type: 'it_vault_updated', updatedAt };
    if (typeof sourceTabId === 'number') message.sourceTabId = sourceTabId;
    broadcastToAllTabs(message);
}

function sendToTopFrame(tabId, message) {
    if (tabId == null) return;
    chrome.tabs.sendMessage(tabId, message, { frameId: 0 }, () => {
        void chrome.runtime.lastError;
    });
}

function fillUndoStackFor(tabId) {
    if (tabId == null) return [];
    const existing = fillUndoStacks.get(tabId);
    if (!Array.isArray(existing) || !existing.length) {
        fillUndoStacks.delete(tabId);
        return [];
    }

    const now = Date.now();
    const fresh = existing.filter((entry) => (
        entry &&
        typeof entry.session === 'string' &&
        Number.isFinite(Number(entry.at)) &&
        now - Number(entry.at) <= FILL_UNDO_TTL_MS
    ));
    while (fresh.length > FILL_UNDO_LIMIT) fresh.shift();

    if (fresh.length) fillUndoStacks.set(tabId, fresh);
    else fillUndoStacks.delete(tabId);
    return fresh;
}

function sendUndoFillToFrame(tabId, frameId, session) {
    return new Promise((resolve) => {
        let settled = false;
        const finish = (value) => {
            if (settled) return;
            settled = true;
            resolve(value);
        };
        const timer = setTimeout(() => finish({ ok: false, reason: 'timeout' }), 3000);

        try {
            chrome.tabs.sendMessage(
                tabId,
                { action: 'it_undo_fill', session },
                { frameId: Number.isInteger(frameId) ? frameId : 0 },
                (response) => {
                    clearTimeout(timer);
                    const error = chrome.runtime.lastError;
                    if (error) {
                        finish({ ok: false, reason: 'stale-frame' });
                        return;
                    }
                    finish(response && typeof response === 'object'
                        ? response
                        : { ok: false, reason: 'no-response' });
                }
            );
        } catch (_) {
            clearTimeout(timer);
            finish({ ok: false, reason: 'send-failed' });
        }
    });
}

async function handleMessage(request, sender) {
    if (!request || typeof request !== 'object') return { error: 'BAD_REQUEST' };

    if (TOP_FRAME_ONLY.has(request.action)) {
        if (!sender || sender.id !== chrome.runtime.id || sender.frameId !== 0) {
            return {
                ok: false,
                code: 'FORBIDDEN',
                message: 'This action is only available in the top frame.'
            };
        }
    }

    switch (request.action) {
        case 'vault_status': {
            const raw = await readStoredRaw();
            const initialized = !!raw;
            let unlocked = false;
            let deviceBound = false;
            let deviceKeyMissing = false;

            if (initialized) {
                deviceBound = raw.v === 3 && !!raw.device;
                if (deviceBound) {
                    try {
                        deviceKeyMissing = !(await getDeviceKey(false));
                    } catch (_) {
                        deviceKeyMissing = true;
                    }
                }
                unlocked = !!(await getUnlockedKey());
            }

            return { ok: true, initialized, unlocked, deviceBound, deviceKeyMissing };
        }

        case 'vault_setup': {
            return enqueueVaultWrite(async () => {
                const existing = await readStoredRaw();
                if (existing) return { error: 'ALREADY_EXISTS' };

                const password = String(request.password || '');
                if (password.length < MIN_PASSWORD_LENGTH) {
                    return { error: 'WEAK_PASSWORD' };
                }

                const salt = randomBytes(16);
                const key = await deriveKey(password, salt, PBKDF2_ITERATIONS);
                const vault = request.vault && typeof request.vault === 'object'
                    ? request.vault
                    : emptyVault();
                const payload = await encryptJson(vault, key);

                const inner = {
                    v: 1,
                    kdf: {
                        name: 'PBKDF2',
                        hash: 'SHA-256',
                        iterations: PBKDF2_ITERATIONS,
                        salt: bytesToBase64(salt)
                    },
                    iv: payload.iv,
                    data: payload.data,
                    updatedAt: Date.now()
                };

                await storeWrappedInner(inner);
                await chrome.storage.local.remove(LEGACY_KEY);
                await storeSessionKey(key);
                broadcastVaultUpdated(inner.updatedAt, senderTabId(sender));

                return { ok: true, vault, updatedAt: inner.updatedAt };
            });
        }

        case 'vault_unlock': {
            const raw = await readStoredRaw();
            if (!raw) return { error: 'NOT_INITIALIZED' };

            const resolved = await resolveStoredInner(raw);
            if (!resolved.inner) {
                return {
                    error: resolved.reason === 'DEVICE_KEY_MISSING'
                        ? 'DEVICE_KEY_MISSING'
                        : 'BAD_BACKUP'
                };
            }

            const inner = resolved.inner;
            const password = String(request.password || '');
            const key = await deriveKey(
                password,
                base64ToBytes(inner.kdf.salt),
                inner.kdf.iterations
            );

            let vault;
            try {
                vault = await decryptJson(inner, key);
            } catch (_) {
                return { error: 'BAD_PASSWORD' };
            }

            let sessionKey = key;
            let updatedAt = innerUpdatedAt(inner);
            let storedChanged = false;

            if (inner.kdf.iterations < PBKDF2_ITERATIONS) {
                /* Transparently upgrade an older KDF cost. */
                const salt = randomBytes(16);
                sessionKey = await deriveKey(password, salt, PBKDF2_ITERATIONS);
                const payload = await encryptJson(vault, sessionKey);
                const upgraded = {
                    v: 1,
                    kdf: {
                        name: 'PBKDF2',
                        hash: 'SHA-256',
                        iterations: PBKDF2_ITERATIONS,
                        salt: bytesToBase64(salt)
                    },
                    iv: payload.iv,
                    data: payload.data,
                    updatedAt: Date.now()
                };
                await storeWrappedInner(upgraded);
                updatedAt = upgraded.updatedAt;
                storedChanged = true;
            } else if (!resolved.deviceBound) {
                /* One-time migration of a password-only vault to a
                 * device-bound envelope. */
                await storeWrappedInner(inner);
                storedChanged = true;
            }

            await storeSessionKey(sessionKey);
            if (storedChanged) broadcastVaultUpdated(updatedAt, senderTabId(sender));
            return { ok: true, vault, updatedAt };
        }

        case 'vault_get': {
            const raw = await readStoredRaw();
            if (!raw) return { error: 'NOT_INITIALIZED' };

            const key = await getUnlockedKey();
            if (!key) return { error: 'LOCKED' };

            const resolved = await resolveStoredInner(raw);
            if (!resolved.inner) {
                return {
                    error: resolved.reason === 'DEVICE_KEY_MISSING'
                        ? 'DEVICE_KEY_MISSING'
                        : 'LOCKED'
                };
            }

            try {
                const vault = await decryptJson(resolved.inner, key);
                await touchSession();
                return { ok: true, vault, updatedAt: innerUpdatedAt(resolved.inner) };
            } catch (_) {
                await clearSessionKey();
                return { error: 'LOCKED' };
            }
        }

        case 'vault_touch': {
            const key = await getUnlockedKey();
            if (!key) return { error: 'LOCKED' };
            await touchSession();
            return { ok: true };
        }

        case 'vault_save': {
            return enqueueVaultWrite(async () => {
                const vault = request.vault;
                if (!vault || typeof vault !== 'object') return { error: 'BAD_VAULT' };
                if (serializedByteSize(vault) > MAX_VAULT_JSON_BYTES) return vaultTooLarge();

                const raw = await readStoredRaw();
                if (!raw) return { error: 'NOT_INITIALIZED' };

                const key = await getUnlockedKey();
                if (!key) return { error: 'LOCKED' };

                const resolved = await resolveStoredInner(raw);
                if (!resolved.inner) {
                    return {
                        error: resolved.reason === 'DEVICE_KEY_MISSING'
                            ? 'DEVICE_KEY_MISSING'
                            : 'BAD_VAULT'
                    };
                }

                const stale = staleVaultResponse(resolved.inner, request.expectedUpdatedAt);
                if (stale) return stale;

                const payload = await encryptJson(vault, key);
                const inner = resolved.inner;
                inner.iv = payload.iv;
                inner.data = payload.data;
                inner.updatedAt = Date.now();

                const deviceBound = await storeWrappedInner(inner);
                await touchSession();
                broadcastVaultUpdated(inner.updatedAt, senderTabId(sender));
                return { ok: true, updatedAt: inner.updatedAt, deviceBound };
            });
        }

        case 'vault_lock': {
            await clearSessionKey();
            fillUndoStacks.clear();
            broadcastToAllTabs({ action: 'it_locked' });
            return { ok: true };
        }

        case 'vault_export': {
            const raw = await readStoredRaw();
            if (!raw) return { error: 'NOT_INITIALIZED' };

            const key = await getUnlockedKey();
            if (!key) return { error: 'LOCKED' };

            const resolved = await resolveStoredInner(raw);
            if (!resolved.inner) {
                return {
                    error: resolved.reason === 'DEVICE_KEY_MISSING'
                        ? 'DEVICE_KEY_MISSING'
                        : 'LOCKED'
                };
            }

            await touchSession();
            return {
                ok: true,
                backup: {
                    app: 'Infotray',
                    kind: 'encrypted-vault',
                    version: 1,
                    exportedAt: new Date().toISOString(),
                    /* Portable backup: password-only envelope, so it can be
                     * imported on another device. */
                    blob: resolved.inner
                }
            };
        }

        case 'vault_import': {
            return enqueueVaultWrite(async () => {
                const backup = request.backup;
                if (serializedByteSize(backup) > MAX_VAULT_JSON_BYTES) return vaultTooLarge();
                if (!backup || typeof backup !== 'object') return { error: 'BAD_BACKUP' };

                const candidate = backup && backup.blob ? backup.blob : backup;
                const blob = readBlob(candidate);
                if (!blob) return { error: 'BAD_BACKUP' };

                const password = String(request.password || '');
                const key = await deriveKey(
                    password,
                    base64ToBytes(blob.kdf.salt),
                    blob.kdf.iterations
                );

                let vault;
                try {
                    vault = await decryptJson(blob, key);
                } catch (_) {
                    return { error: 'BAD_PASSWORD' };
                }

                await storeWrappedInner(blob);
                await chrome.storage.local.remove(LEGACY_KEY);
                await storeSessionKey(key);
                broadcastVaultUpdated(innerUpdatedAt(blob), senderTabId(sender));

                return { ok: true, vault, updatedAt: innerUpdatedAt(blob) };
            });
        }

        case 'account_status': {
            const session = await loadAuthSession();

            if (session) {
                const now = Date.now();
                const planCheckedAt = Number(session.planCheckedAt) || 0;
                if (now - planCheckedAt > PLAN_REFRESH_TTL_MS && now >= planRefreshRetryAt) {
                    /* Coalesce concurrent status calls from multiple tabs so a
                     * stale plan triggers one refresh, not a request storm. */
                    if (!planRefreshPromise) {
                        planRefreshPromise = refreshAuthSession().finally(() => {
                            planRefreshPromise = null;
                        });
                    }
                    let refreshed = null;
                    try {
                        refreshed = await planRefreshPromise;
                    } catch (_) {
                        refreshed = null;
                    }
                    if (refreshed && refreshed.ok) {
                        /* refreshAuthSession updates planCheckedAt in the
                         * encrypted session, so this branch cannot recurse. */
                        planRefreshRetryAt = 0;
                        return {
                            ok: true,
                            signedIn: true,
                            user: refreshed.user,
                            plan: refreshed.plan
                        };
                    }
                    if (refreshed && refreshed.signedOut) {
                        planRefreshRetryAt = 0;
                        return { ok: true, signedIn: false, user: null, plan: null };
                    }
                    /* Offline or transient failure: use the cached plan and
                     * back off so a one-minute status poll does not retry the
                     * network on every tick. */
                    planRefreshRetryAt = Date.now() + PLAN_REFRESH_TTL_MS;
                }
            }

            return {
                ok: true,
                signedIn: !!session,
                user: session ? session.user : null,
                plan: session ? session.plan : null
            };
        }

        case 'account_login_google': {
            return loginWithGoogle(referralCodeValue(request.referralCode));
        }

        case 'account_validate_referral': {
            const code = referralCodeValue(request.code);
            if (!code) {
                return { ok: false, code: 'VALIDATION_ERROR', message: 'Enter a referral code.' };
            }

            const response = await apiFetch('/api/referral/validate', {
                method: 'POST',
                body: { code }
            });
            if (!response.ok) return response;

            const data = response.data || {};
            const valid = data.valid === true;
            const usesLeft = Number.isFinite(Number(data.usesLeft))
                ? Math.max(0, Number(data.usesLeft))
                : 0;

            return {
                ok: true,
                valid,
                code: typeof data.code === 'string' ? data.code : code,
                plan: data.plan === undefined ? null : data.plan,
                usesLeft,
                message: safeMessage(
                    data.message,
                    valid ? 'Referral code is valid.' : 'Referral code is not valid.'
                )
            };
        }

        case 'account_redeem_code': {
            const code = referralCodeValue(request.code);
            if (!code) {
                return { ok: false, code: 'VALIDATION_ERROR', message: 'Enter a referral code.' };
            }

            const appliedResponse = await apiFetch('/api/referral/apply', {
                method: 'POST',
                auth: true,
                body: { code }
            });
            if (!appliedResponse.ok) return appliedResponse;

            const refreshed = await refreshAuthSession();
            if (!refreshed.ok) return refreshed;

            const appliedData = appliedResponse.data || {};
            const applied = appliedData.applied === true;

            return {
                ok: true,
                applied,
                plan: refreshed.plan,
                message: safeMessage(
                    appliedData.message,
                    applied ? 'Referral applied.' : 'Referral already applied.'
                )
            };
        }

        case 'account_refresh': {
            return refreshAuthSession();
        }

        case 'account_logout': {
            const session = await loadAuthSession();
            if (session) {
                await apiFetch('/api/auth/logout', {
                    method: 'POST',
                    auth: true,
                    body: {},
                    timeoutMs: LOGOUT_TIMEOUT_MS
                });
            }

            await clearAuthSession();
            broadcastToAllTabs({ type: 'it_account_updated' });
            return { ok: true, signedIn: false };
        }

        case 'account_create_checkout': {
            const response = await apiFetch('/api/payments/create-order', {
                method: 'POST',
                auth: true,
                body: { plan: 'pro' }
            });
            if (!response.ok) return response;

            const data = response.data || {};
            const checkoutUrl = typeof data.checkoutUrl === 'string' ? data.checkoutUrl : '';
            if (!isAllowedCheckoutUrl(checkoutUrl)) {
                return { ok: false, code: 'BAD_CHECKOUT_URL', message: 'Checkout link is invalid.' };
            }

            try {
                await chrome.tabs.create({ url: checkoutUrl });
            } catch (_) {
                return { ok: false, code: 'CHECKOUT_OPEN_FAILED', message: 'Could not open checkout.' };
            }

            return {
                ok: true,
                orderId: typeof data.orderId === 'string' ? data.orderId : null,
                amount: Number.isFinite(Number(data.amount)) ? Number(data.amount) : null,
                mode: typeof data.mode === 'string' ? data.mode : null,
                checkoutUrl
            };
        }

        case 'account_payment_status': {
            const orderId = typeof request.orderId === 'string'
                ? request.orderId.trim().slice(0, 120)
                : '';
            if (!orderId) {
                return { ok: false, code: 'VALIDATION_ERROR', message: 'Order id is required.' };
            }

            const response = await apiFetch(
                '/api/payments/status?orderId=' + encodeURIComponent(orderId),
                { method: 'GET', auth: true }
            );
            if (!response.ok) return response;

            const data = response.data || {};
            const status = typeof data.status === 'string' ? data.status : 'unknown';
            let plan = data.plan === undefined ? null : data.plan;

            if (status.toLowerCase() === 'paid') {
                const refreshed = await refreshAuthSession();
                if (!refreshed.ok) {
                    if (refreshed.signedOut) return refreshed;
                } else {
                    plan = refreshed.plan;
                }
            }

            return { ok: true, status, plan };
        }

        case 'account_bug_report': {
            const description = typeof request.description === 'string'
                ? request.description.trim()
                : '';
            if (!description) {
                return { ok: false, code: 'VALIDATION_ERROR', message: 'Describe the problem first.' };
            }
            if (description.length < 10) {
                return { ok: false, code: 'VALIDATION_ERROR', message: 'Describe the problem in at least 10 characters.' };
            }

            const payload = {
                source: 'extension',
                description: description.slice(0, 4000),
                appVersion: typeof request.appVersion === 'string' && request.appVersion.trim()
                    ? request.appVersion.trim().slice(0, 32)
                    : EXTENSION_VERSION,
                platform: typeof request.platform === 'string' && request.platform.trim()
                    ? request.platform.trim().slice(0, 120)
                    : (typeof navigator !== 'undefined' && navigator.userAgent
                        ? String(navigator.userAgent).slice(0, 120)
                        : 'unknown')
            };

            const response = await apiFetch('/api/bug-reports', {
                method: 'POST',
                auth: true,
                body: payload
            });
            if (!response.ok) return response;

            const data = response.data || {};
            return {
                ok: true,
                id: data.id || data._id || data.reportId || null
            };
        }

        case 'usage_get': {
            return { ok: true, usage: await readUsage() };
        }

        case 'usage_increment': {
            return incrementUsage(request.counter);
        }

        case 'fill_undo_register': {
            const tabId = senderTabId(sender);
            if (tabId == null) return { ok: false };

            const session = typeof request.session === 'string'
                ? request.session.trim().slice(0, 128)
                : '';
            if (!session) return { ok: false };

            const rawAt = Number(request.at);
            const at = Number.isFinite(rawAt) && rawAt > 0
                ? Math.min(rawAt, Date.now() + 1000)
                : Date.now();
            const frameId = Number.isInteger(sender.frameId) ? sender.frameId : 0;

            const stack = fillUndoStackFor(tabId);
            stack.push({ session, frameId, at });
            while (stack.length > FILL_UNDO_LIMIT) stack.shift();
            fillUndoStacks.set(tabId, stack);
            return { ok: true };
        }

        case 'fill_undo_request': {
            const tabId = senderTabId(sender);
            if (tabId == null) return { ok: false, remaining: 0 };

            for (;;) {
                const stack = fillUndoStackFor(tabId);
                if (!stack.length) break;

                const entry = stack.pop();
                fillUndoStacks.set(tabId, stack);

                const result = await sendUndoFillToFrame(tabId, entry.frameId, entry.session);
                if (result && result.ok) {
                    return {
                        ok: true,
                        frameId: entry.frameId,
                        remaining: fillUndoStackFor(tabId).length
                    };
                }
                /* The frame navigated away or its local entry is gone: try
                 * the next registration instead of leaving Undo stuck. */
            }

            fillUndoStacks.delete(tabId);
            return { ok: false, remaining: 0 };
        }

        case 'it_relay': {
            const tabId = sender && sender.tab && sender.tab.id;
            if (tabId == null || !request.payload) return { ok: false };
            chrome.tabs.sendMessage(tabId, request.payload, () => {
                void chrome.runtime.lastError;
            });
            return { ok: true };
        }

        case 'it_relay_to_top': {
            const tabId = sender && sender.tab && sender.tab.id;
            if (tabId == null || !request.payload) return { ok: false };
            sendToTopFrame(tabId, request.payload);
            return { ok: true };
        }

        default:
            return { error: 'UNKNOWN_ACTION' };
    }
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (!sender || sender.id !== chrome.runtime.id) {
        sendResponse({
            ok: false,
            error: 'UNAUTHORIZED',
            code: 'UNAUTHORIZED',
            message: 'Invalid sender.'
        });
        return false;
    }

    handleMessage(request, sender)
        .then(sendResponse)
        .catch(() => {
            /* Never forward raw error text: it can contain request details. */
            sendResponse({
                ok: false,
                error: 'INTERNAL',
                code: 'INTERNAL',
                message: 'Something went wrong.'
            });
        });
    return true;
});

/* ------------------------------------------------------------------ */
/* toolbar + keyboard                                                  */
/* ------------------------------------------------------------------ */

chrome.action.onClicked.addListener((tab) => {
    if (tab && tab.id != null) {
        sendToTopFrame(tab.id, { action: 'it_toggle' });
    }
});

chrome.commands.onCommand.addListener((command) => {
    if (command !== 'toggle-tray') return;
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        const tab = tabs && tabs[0];
        if (tab && tab.id != null) {
            sendToTopFrame(tab.id, { action: 'it_toggle' });
        }
    });
});

/* Page-fill undo entries never outlive their tab or document. */
chrome.tabs.onRemoved.addListener((tabId) => {
    fillUndoStacks.delete(tabId);
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (!changeInfo) return;
    if (changeInfo.status === 'loading' || typeof changeInfo.url === 'string') {
        fillUndoStacks.delete(tabId);
    }
});
