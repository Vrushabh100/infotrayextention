/*
 * Infotray — proprietary source. Copyright (c) 2026 Infotray.
 *
 * COPYING THIS EXTENSION'S FUNCTIONALITIES, CODE, DESIGN, AND IDEA ARE STRICTLY RESTRICTED. THIS IDEA IS PATENTED, INCLUDING FUNCTIONALITIES, DESIGN, FUNCTIONS, FEATURES, AND CODE AND BUILDS.
 *
 * All rights reserved. See LICENSE and NOTICE.md. No permission is granted to
 * copy, clone, reverse engineer, or reuse this code, design, or functionality.
 */

'use strict';

/*
 * Infotray background service worker
 * --------------------------------------
 * The background page is the only place that touches the master key.
 * Content scripts ask it to unlock / decrypt / encrypt. The derived key is
 * kept in chrome.storage.session (memory only, trusted contexts only) and is
 * dropped when the browser closes or after 5 minutes of inactivity.
 */

const VAULT_KEY = 'infotray_vault_enc_v1';
const LEGACY_KEY = 'infotray_vault';
const SESSION_KEY = 'infotray_session_key';
const SESSION_ACTIVITY = 'infotray_session_activity';

/* Device-bound key: a non-extractable AES-GCM key kept in IndexedDB. The
 * password-encrypted vault is wrapped inside a second AES-GCM layer sealed
 * with this key. Copying only chrome.storage.local (or an exported backup)
 * is therefore not enough to decrypt the live vault on this device. */
const DEVICE_DB = 'infotray_device_keys_v1';
const DEVICE_STORE = 'keys';
const DEVICE_KEY_ID = 'vault-device-key';

const PBKDF2_ITERATIONS = 600000;
const AUTO_LOCK_MS = 5 * 60 * 1000;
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
/* session key (memory only)                                           */
/* ------------------------------------------------------------------ */

async function storeSessionKey(key) {
    const raw = await crypto.subtle.exportKey('raw', key);
    await chrome.storage.session.set({
        [SESSION_KEY]: bytesToBase64(new Uint8Array(raw)),
        [SESSION_ACTIVITY]: Date.now()
    });
}

async function touchSession() {
    try {
        await chrome.storage.session.set({ [SESSION_ACTIVITY]: Date.now() });
    } catch (_) {
        /* session storage can be unavailable in very old browsers */
    }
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

    const lastActivity = Number(session[SESSION_ACTIVITY]) || 0;
    if (Date.now() - lastActivity > AUTO_LOCK_MS) {
        await clearSessionKey();
        return null;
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

function emptyVault() {
    return {
        version: 2,
        profiles: [{ id: 'p_self', name: 'Self', items: [] }]
    };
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

function sendToTopFrame(tabId, message) {
    if (tabId == null) return;
    chrome.tabs.sendMessage(tabId, message, { frameId: 0 }, () => {
        void chrome.runtime.lastError;
    });
}

async function handleMessage(request, sender) {
    if (!request || typeof request !== 'object') return { error: 'BAD_REQUEST' };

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

            return { ok: true, vault, updatedAt: inner.updatedAt };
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
            } else if (!resolved.deviceBound) {
                /* One-time migration of a password-only vault to a
                 * device-bound envelope. */
                await storeWrappedInner(inner);
            }

            await storeSessionKey(sessionKey);
            return { ok: true, vault };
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
                return { ok: true, vault };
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
            const raw = await readStoredRaw();
            if (!raw) return { error: 'NOT_INITIALIZED' };

            const key = await getUnlockedKey();
            if (!key) return { error: 'LOCKED' };

            const vault = request.vault;
            if (!vault || typeof vault !== 'object') return { error: 'BAD_VAULT' };

            const resolved = await resolveStoredInner(raw);
            if (!resolved.inner) {
                return {
                    error: resolved.reason === 'DEVICE_KEY_MISSING'
                        ? 'DEVICE_KEY_MISSING'
                        : 'BAD_VAULT'
                };
            }

            const payload = await encryptJson(vault, key);
            const inner = resolved.inner;
            inner.iv = payload.iv;
            inner.data = payload.data;
            inner.updatedAt = Date.now();

            const deviceBound = await storeWrappedInner(inner);
            await touchSession();
            return { ok: true, updatedAt: inner.updatedAt, deviceBound };
        }

        case 'vault_lock': {
            await clearSessionKey();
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
            const backup = request.backup;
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

            return { ok: true, vault };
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
    handleMessage(request, sender)
        .then(sendResponse)
        .catch((error) => {
            sendResponse({
                error: 'INTERNAL',
                message: error && error.message ? error.message : String(error)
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
