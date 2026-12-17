/*
 * Infotray — proprietary source. Copyright (c) 2026 Infotray.
 *
 * COPYING THIS EXTENSION'S FUNCTIONALITIES, CODE, DESIGN, AND IDEA ARE STRICTLY RESTRICTED. THIS IDEA IS PATENTED, INCLUDING FUNCTIONALITIES, DESIGN, FUNCTIONS, FEATURES, AND CODE AND BUILDS.
 *
 * All rights reserved. See LICENSE and NOTICE.md. No permission is granted to
 * copy, clone, reverse engineer, or reuse this code, design, or functionality.
 */

(() => {
    'use strict';

    const FLAG = '__infotray_v2_loaded__';
    if (window[FLAG]) return;
    window[FLAG] = true;

    function disableGlassPageWorker() {
        try {
            if (typeof Worker !== 'undefined') window.Worker = undefined;
        } catch (_) {
            /* ignore */
        }
    }
    disableGlassPageWorker();

    /* SECURITY GUARD (C1): drag payloads may only be used in the top frame
     * and in same-origin iframes. Cross-origin frames must never fill a field
     * from a relayed drag payload. Keep this gate before any fill call. */
    const IS_TOP = window === window.top;
    let SAME_ORIGIN_TOP = IS_TOP;
    if (!IS_TOP) {
        try {
            SAME_ORIGIN_TOP = Boolean(window.top.document);
        } catch (_) {
            SAME_ORIGIN_TOP = false;
        }
    }

    const AUTO_LOCK_ENABLED_KEY = 'infotray_auto_lock_enabled';
    const AUTO_LOCK_MINUTES_KEY = 'infotray_auto_lock_minutes';
    const GLOBAL_ACTIVITY_KEY = 'infotray_last_activity';
    const GLOBAL_ACTIVITY_WRITE_MS = 15000;
    const SITE_APPROVAL_KEY = 'infotray_site_approval_mode';
    const FILL_FEEDBACK_KEY = 'infotray_fill_feedback';
    const AUTO_LOCK_DEFAULT_MINUTES = 10;
    const AUTO_LOCK_MIN_MINUTES = 1;
    const AUTO_LOCK_MAX_MINUTES = 120;
    const SITE_APPROVAL_MODES = ['ask', 'auto', 'never'];
    const FILL_FEEDBACK_STYLES = ['glass', 'glow', 'tick'];
    const FILL_FEEDBACK_DEFAULT = {
        style: 'glass',
        durationMs: 2400,
        shine: true
    };
    const FILL_FEEDBACK_MIN_MS = 1000;
    const FILL_FEEDBACK_MAX_MS = 5000;
    const DRAG_THRESHOLD = 6;
    const FILL_UNDO_LIMIT = 20;
    const MAX_FILE_BYTES = 2.5 * 1024 * 1024;
    const MAX_VAULT_JSON_BYTES = 40 * 1024 * 1024;
    const VAULT_KEY = 'infotray_vault_enc_v1';
    const LEGACY_KEY = 'infotray_vault';
    const ACTIVE_PROFILE_KEY = 'infotray_active_profile';
    const DOCK_KEY = 'infotray_dock_side';
    const THEME_KEY = 'infotray_theme';

    let autoLockEnabled = false;
    let autoLockMinutes = AUTO_LOCK_DEFAULT_MINUTES;
    let siteApprovalMode = 'ask';
    let fillFeedback = {
        style: FILL_FEEDBACK_DEFAULT.style,
        durationMs: FILL_FEEDBACK_DEFAULT.durationMs,
        shine: FILL_FEEDBACK_DEFAULT.shine
    };

    function clampAutoLockMinutes(value) {
        if (typeof value === 'boolean' || value == null || String(value).trim() === '') {
            return AUTO_LOCK_DEFAULT_MINUTES;
        }
        const number = Number(value);
        if (!Number.isFinite(number)) return AUTO_LOCK_DEFAULT_MINUTES;
        return Math.max(AUTO_LOCK_MIN_MINUTES, Math.min(AUTO_LOCK_MAX_MINUTES, Math.round(number)));
    }

    function normalizeSiteApprovalMode(value) {
        return SITE_APPROVAL_MODES.indexOf(value) !== -1 ? value : 'ask';
    }

    function clampFillFeedbackDuration(value) {
        if (typeof value === 'boolean' || value == null || String(value).trim() === '') {
            return FILL_FEEDBACK_DEFAULT.durationMs;
        }
        const number = Number(value);
        if (!Number.isFinite(number)) return FILL_FEEDBACK_DEFAULT.durationMs;
        return Math.max(FILL_FEEDBACK_MIN_MS, Math.min(FILL_FEEDBACK_MAX_MS, Math.round(number)));
    }

    function normalizeFillFeedback(value) {
        const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
        return {
            style: FILL_FEEDBACK_STYLES.indexOf(source.style) !== -1
                ? source.style
                : FILL_FEEDBACK_DEFAULT.style,
            durationMs: source.durationMs == null
                ? FILL_FEEDBACK_DEFAULT.durationMs
                : clampFillFeedbackDuration(source.durationMs),
            shine: typeof source.shine === 'boolean'
                ? source.shine
                : FILL_FEEDBACK_DEFAULT.shine
        };
    }

    function getFillFeedback() {
        return {
            style: fillFeedback.style,
            durationMs: fillFeedback.durationMs,
            shine: fillFeedback.shine
        };
    }

    function persistFillFeedback() {
        try {
            chrome.storage.local.set({ [FILL_FEEDBACK_KEY]: getFillFeedback() });
        } catch (_) {
            /* ignore */
        }
    }

    function setFillFeedback(next) {
        const patch = next && typeof next === 'object' && !Array.isArray(next) ? next : {};
        fillFeedback = normalizeFillFeedback(Object.assign({}, fillFeedback, patch));
        persistFillFeedback();
        return getFillFeedback();
    }

    function autoLockIntervalMs() {
        return autoLockMinutes * 60 * 1000;
    }

    const CATEGORY_KEYS = ['personal', 'login', 'docs', 'custom'];
    const DEFAULT_CATEGORIES = {
        personal: 'Personal',
        login: 'Login',
        docs: 'Docs',
        custom: 'Custom'
    };
    const OLD_CATEGORY_MAP = {
        creds: 'login',
        work: 'custom',
        social: 'custom',
        all: 'personal'
    };

    /* ------------------------------------------------------------------ */
    /* runtime helpers                                                     */
    /* ------------------------------------------------------------------ */

    function send(message) {
        return new Promise((resolve, reject) => {
            try {
                chrome.runtime.sendMessage(message, (response) => {
                    const error = chrome.runtime.lastError;
                    if (error) reject(new Error(error.message));
                    else resolve(response);
                });
            } catch (error) {
                reject(error);
            }
        });
    }

    function serializedJsonByteSize(value) {
        try {
            const json = typeof value === 'string' ? value : JSON.stringify(value);
            return typeof json === 'string' ? new TextEncoder().encode(json).length : Infinity;
        } catch (_) {
            return Infinity;
        }
    }

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text != null) node.textContent = String(text);
        return node;
    }

    function genId(prefix) {
        try {
            return (prefix || 'id') + '_' + crypto.randomUUID().replace(/-/g, '').slice(0, 16);
        } catch (_) {
            return (prefix || 'id') + '_' + Math.random().toString(36).slice(2, 12);
        }
    }

    function normalizeText(value) {
        return String(value == null ? '' : value)
            .toLowerCase()
            .replace(/\s+/g, ' ')
            .trim();
    }

    function parseDomains(raw) {
        return [...new Set(
            String(raw || '')
                .split(/[\s,]+/)
                .map((part) => part.trim().toLowerCase())
                .filter(Boolean)
                .map((part) => part.replace(/^https?:\/\//, '').split('/')[0].split(':')[0])
                .filter(Boolean)
        )].slice(0, 20);
    }

    function domainMatches(host, pattern) {
        if (!host || !pattern) return false;
        let normalized = String(pattern).trim().toLowerCase();
        normalized = normalized.replace(/^https?:\/\//, '').split('/')[0].split(':')[0];
        normalized = normalized.replace(/^\*\./, '').replace(/^\./, '');
        if (!normalized) return false;
        host = String(host).toLowerCase();
        return host === normalized || host.endsWith('.' + normalized);
    }

    function itemMatchesCurrentSite(item) {
        const domains = Array.isArray(item && item.domains) ? item.domains : [];
        if (!domains.length) return true;
        const host = location.hostname;
        return domains.some((domain) => domainMatches(host, domain));
    }

    function truncate(value, length) {
        const text = String(value == null ? '' : value);
        return text.length > length ? text.slice(0, length - 1) + '…' : text;
    }

    /* ------------------------------------------------------------------ */
    /* vault model                                                         */
    /* ------------------------------------------------------------------ */

    function sanitizeItem(raw) {
        if (!raw || typeof raw !== 'object') return null;

        const label = typeof raw.label === 'string' ? raw.label.trim().slice(0, 200) : '';
        if (!label) return null;

        const isCreds = raw.type === 'creds' || raw.cat === 'creds' || (raw.pass != null && raw.value == null);

        let cat = typeof raw.cat === 'string' ? raw.cat.trim().toLowerCase() : '';
        if (isCreds) cat = 'login';
        else if (OLD_CATEGORY_MAP[cat]) cat = OLD_CATEGORY_MAP[cat];
        else if (!CATEGORY_KEYS.includes(cat)) cat = 'personal';

        const item = {
            id: typeof raw.id === 'string' && raw.id ? raw.id.slice(0, 64) : genId('i'),
            label,
            cat,
            pinned: raw.pinned === true || raw.favorite === true,
            useCount: Number.isFinite(Number(raw.useCount))
                ? Math.max(0, Math.min(1000000, Math.floor(Number(raw.useCount))))
                : 0
        };

        if (isCreds) {
            item.type = 'creds';
            item.email = typeof raw.email === 'string' ? raw.email : '';
            item.pass = typeof raw.pass === 'string' ? raw.pass : '';
        } else {
            item.value = raw.value == null ? '' : String(raw.value);
        }

        const domains = Array.isArray(raw.domains)
            ? raw.domains
            : (typeof raw.domains === 'string' ? raw.domains.split(/[\s,]+/) : []);

        const cleanDomains = [...new Set(
            domains
                .map((domain) => String(domain).trim().toLowerCase())
                .filter(Boolean)
        )].slice(0, 20);

        if (cleanDomains.length) item.domains = cleanDomains;

        if (
            raw.file &&
            typeof raw.file === 'object' &&
            typeof raw.file.dataUrl === 'string' &&
            /^data:[^,]*;base64,/i.test(raw.file.dataUrl)
        ) {
            item.file = {
                name: typeof raw.file.name === 'string' ? raw.file.name.slice(0, 200) : 'file',
                type: typeof raw.file.type === 'string' ? raw.file.type : '',
                dataUrl: raw.file.dataUrl
            };
        }

        return item;
    }

    function normalizeCategories(raw) {
        const source = raw && typeof raw === 'object' ? raw : {};
        const categories = { ...DEFAULT_CATEGORIES };

        CATEGORY_KEYS.forEach((key) => {
            const value = source[key];
            if (typeof value === 'string' && value.trim()) {
                categories[key] = value.trim().slice(0, 24);
            }
        });

        return categories;
    }

    function normalizeVault(raw) {
        let profiles = [];

        if (Array.isArray(raw)) {
            profiles = [{ id: 'p_self', name: 'Self', items: raw }];
        } else if (raw && Array.isArray(raw.profiles)) {
            profiles = raw.profiles;
        } else if (raw && Array.isArray(raw.items)) {
            profiles = [{ id: 'p_self', name: 'Self', items: raw.items }];
        }

        const settings = raw && !Array.isArray(raw) && raw.settings && typeof raw.settings === 'object'
            ? raw.settings
            : {};

        const usedIds = new Set();
        profiles = profiles.map((profile, index) => {
            let id = profile && typeof profile.id === 'string' && profile.id ? profile.id : genId('p');
            while (usedIds.has(id)) id = genId('p');
            usedIds.add(id);

            const name = profile && typeof profile.name === 'string' && profile.name.trim()
                ? profile.name.trim().slice(0, 40)
                : 'Profile ' + (index + 1);

            const items = profile && Array.isArray(profile.items)
                ? profile.items.map(sanitizeItem).filter(Boolean)
                : [];

            return { id, name, items };
        });

        if (!profiles.length) {
            profiles = [{ id: genId('p'), name: 'Self', items: [] }];
        }

        return {
            version: 3,
            settings: { categories: normalizeCategories(settings.categories) },
            profiles
        };
    }

    function legacyItems(raw) {
        if (!Array.isArray(raw)) return [];

        return raw
            .filter((item) => {
                if (!item || typeof item !== 'object') return false;
                if (item.label === 'College Mailpass' && String(item.pass || '') === 'secret123') return false;
                if (item.label === 'Full Name' && item.value === 'Developer') return false;
                if (item.label === 'Email' && item.value === 'dev@example.com') return false;
                return true;
            })
            .map(sanitizeItem)
            .filter(Boolean);
    }

    /* ------------------------------------------------------------------ */
    /* fill engine (runs in every frame)                                   */
    /* ------------------------------------------------------------------ */

    function isFillable(node) {
        if (!node || node.nodeType !== 1) return false;
        if (node.disabled) return false;

        const tag = node.tagName.toLowerCase();

        if (tag === 'input') {
            const type = (node.type || 'text').toLowerCase();
            if (['button', 'submit', 'reset', 'image', 'hidden'].includes(type)) return false;
            if (node.readOnly && type !== 'file') return false;
            return true;
        }

        if (tag === 'textarea') return !node.readOnly;
        if (tag === 'select') return true;
        if (node.isContentEditable) return true;

        return false;
    }

    function findFillableAt(x, y) {
        let node = document.elementFromPoint(x, y);
        if (!node) return null;

        if (node.nodeType !== 1) node = node.parentElement;
        if (!node) return null;

        const label = node.closest ? node.closest('label') : null;
        if (label) {
            let control = label.control;
            if (!control) control = label.querySelector('input, select, textarea, [contenteditable]');
            if (control) node = control;
        }

        let editable = node.closest ? node.closest('[contenteditable]') : null;
        while (editable && editable.getAttribute('contenteditable') === 'false') {
            editable = editable.parentElement
                ? editable.parentElement.closest('[contenteditable]')
                : null;
        }

        if (editable && editable.isContentEditable) {
            return editable;
        }

        const control = node.closest ? node.closest('input, textarea, select') : null;
        return isFillable(control) ? control : null;
    }

    function isFileInputNode(node) {
        return !!node &&
            node.nodeType === 1 &&
            String(node.tagName || '').toLowerCase() === 'input' &&
            String(node.type || '').toLowerCase() === 'file' &&
            !node.disabled;
    }

    function queryFileInputs(root) {
        if (!root || !root.querySelectorAll) return [];
        try {
            return Array.from(root.querySelectorAll('input[type="file"]')).filter(isFileInputNode);
        } catch (_) {
            return [];
        }
    }

    function isNodeVisible(node) {
        if (!node || node.nodeType !== 1 || !node.isConnected) return false;
        try {
            const style = window.getComputedStyle(node);
            if (style && (style.display === 'none' || style.visibility === 'hidden')) return false;
            const rect = node.getBoundingClientRect();
            return rect.width > 0 && rect.height > 0;
        } catch (_) {
            return false;
        }
    }

    function singleFileInputIn(root) {
        const inputs = queryFileInputs(root);
        if (!inputs.length) return null;
        if (inputs.length === 1) return inputs[0];
        const visible = inputs.filter(isNodeVisible);
        return visible.length === 1 ? visible[0] : null;
    }

    function findFileInputNear(node) {
        if (node && node.nodeType === 3) node = node.parentElement;
        if (!node || node.nodeType !== 1) return null;

        if (isFileInputNode(node)) return node;

        const closestFile = node.closest ? node.closest('input[type="file"]') : null;
        if (isFileInputNode(closestFile)) return closestFile;

        const label = node.closest ? node.closest('label') : null;
        if (label) {
            if (isFileInputNode(label.control)) return label.control;
            if (label.htmlFor) {
                const byFor = label.ownerDocument.getElementById(label.htmlFor);
                if (isFileInputNode(byFor)) return byFor;
            }
            const inside = queryFileInputs(label);
            if (inside.length === 1) return inside[0];
        }

        const ariaHolder = node.closest ? node.closest('[aria-controls]') : null;
        const ariaNode = ariaHolder || (node.getAttribute && node.getAttribute('aria-controls') ? node : null);
        if (ariaNode) {
            const ids = String(ariaNode.getAttribute('aria-controls') || '')
                .split(/\s+/)
                .filter(Boolean);
            for (let i = 0; i < ids.length; i += 1) {
                const target = node.ownerDocument.getElementById(ids[i]);
                if (isFileInputNode(target)) return target;
            }
        }

        const form = node.closest ? node.closest('form') : null;
        if (form) {
            const found = singleFileInputIn(form);
            if (found) return found;
        }

        let scope = node;
        for (let depth = 0; scope && depth < 8; depth += 1) {
            const found = singleFileInputIn(scope);
            if (found) return found;
            scope = scope.parentElement;
        }

        const dialog = node.closest ? node.closest('[role="dialog"]') : null;
        if (dialog) {
            const found = singleFileInputIn(dialog);
            if (found) return found;
        }

        const main = node.closest ? node.closest('main') : null;
        if (main) {
            const found = singleFileInputIn(main);
            if (found) return found;
        }

        return singleFileInputIn(node.ownerDocument || document);
    }

    function findFileInputAt(x, y, fallbackNode) {
        let node = null;
        try {
            node = document.elementFromPoint(x, y);
        } catch (_) {
            node = null;
        }
        if (node && node.nodeType !== 1) node = node.parentElement;

        const fromPoint = node ? findFileInputNear(node) : null;
        if (fromPoint) return fromPoint;

        if (fallbackNode) {
            const fromFallback = findFileInputNear(fallbackNode);
            if (fromFallback) return fromFallback;
        }

        return null;
    }

    function dispatchInput(node) {
        try {
            node.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
            node.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
        } catch (_) {
            /* older engines */
        }
    }

    /* Liquid-glass fill confirmation: a short-lived glass outline around the
     * field that was filled. Replaces the old green tick. */
    function glassBorderRadiusFor(node) {
        try {
            const style = window.getComputedStyle(node);
            const radius = style && style.borderRadius;
            if (radius && radius !== '0px' && radius !== '0') return radius;
        } catch (_) {
            /* ignore */
        }
        return '8px';
    }

    function visibleRectFor(node) {
        if (!node || node.nodeType !== 1 || !node.getBoundingClientRect) return null;
        try {
            const rect = node.getBoundingClientRect();
            if (!rect || rect.width < 1 || rect.height < 1) return null;
            if (
                rect.right <= 0 ||
                rect.bottom <= 0 ||
                rect.left >= window.innerWidth ||
                rect.top >= window.innerHeight
            ) {
                return null;
            }
            return rect;
        } catch (_) {
            return null;
        }
    }

    function resolveFillGlassTarget(node, x, y) {
        const hasPoint = Number.isFinite(x) && Number.isFinite(y);

        const own = visibleRectFor(node);
        if (own) return { rect: own, node };

        if (node && node.labels) {
            const labels = Array.from(node.labels);
            for (let i = 0; i < labels.length; i += 1) {
                const rect = visibleRectFor(labels[i]);
                if (rect) return { rect, node: labels[i] };
            }
        }

        if (hasPoint) {
            let atPoint = null;
            try {
                atPoint = document.elementFromPoint(x, y);
            } catch (_) {
                atPoint = null;
            }
            if (atPoint && atPoint.nodeType !== 1) atPoint = atPoint.parentElement;
            const rect = visibleRectFor(atPoint);
            if (rect) {
                const tag = String(atPoint.tagName || '').toLowerCase();
                if (tag !== 'html' && tag !== 'body') return { rect, node: atPoint };
            }
        }

        let scope = node && node.parentElement;
        for (let depth = 0; scope && depth < 5; depth += 1) {
            const rect = visibleRectFor(scope);
            if (rect) return { rect, node: scope };
            scope = scope.parentElement;
        }

        if (hasPoint) {
            return {
                rect: { left: x, top: y, right: x, bottom: y, width: 0, height: 0 },
                node: null
            };
        }

        return null;
    }

    function animateElement(element, frames, options) {
        try {
            if (element.animate) return element.animate(frames, options);
        } catch (_) {
            /* ignore */
        }
        return null;
    }

    const FILL_FEEDBACK_TICK_SVG = '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><circle cx="12" cy="12" r="12" fill="#22b35a"/><path d="M6.8 12.6l3.5 3.5 6.9-7.4" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';

    let fillFeedbackCtl = null;
    let fillFeedbackPreviewSample = null;

    function prefersReducedMotion() {
        try {
            return typeof window.matchMedia === 'function'
                && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        } catch (_) {
            return false;
        }
    }

    function parseFillFeedbackTone(value) {
        return value === 'dark' || value === 'light' ? value : '';
    }

    function fillFeedbackGlowTone(target, explicit) {
        const requested = parseFillFeedbackTone(explicit);
        if (requested) return requested;

        const node = target && target.node;
        for (let scope = node; scope && scope.nodeType === 1; scope = scope.parentElement) {
            let match = null;
            try {
                match = getComputedStyle(scope).backgroundColor.match(/rgba?\(([^)]+)\)/);
            } catch (_) {
                match = null;
            }
            if (match) {
                const parts = match[1].split(',').map(parseFloat);
                if ((parts.length > 3 ? parts[3] : 1) > 0.4) {
                    return (0.2126 * parts[0] + 0.7152 * parts[1] + 0.0722 * parts[2]) / 255 < 0.5
                        ? 'dark'
                        : 'light';
                }
            }
        }

        try {
            return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
        } catch (_) {
            return 'dark';
        }
    }

    function cancelFillFeedback() {
        const ctl = fillFeedbackCtl;
        fillFeedbackCtl = null;
        if (ctl) {
            try {
                ctl.cancel();
            } catch (_) {
                /* ignore */
            }
        }
        try {
            if (window.GlassFx && typeof window.GlassFx.cancel === 'function') {
                window.GlassFx.cancel();
            }
        } catch (_) {
            /* ignore */
        }
    }

    function fillFeedbackRect(target, pad) {
        if (!target) return null;
        let rect = target.rect;
        const node = target.node && target.node.isConnected ? target.node : null;
        if (node && node.getBoundingClientRect) {
            try {
                const live = node.getBoundingClientRect();
                if (live) rect = live;
            } catch (_) {
                /* keep the resolved rect */
            }
        }
        if (!rect) return null;

        const left = Math.max(0, rect.left - pad);
        const top = Math.max(0, rect.top - pad);
        const right = Math.min(window.innerWidth, rect.right + pad);
        const bottom = Math.min(window.innerHeight, rect.bottom + pad);
        const width = Math.round(right - left);
        const height = Math.round(bottom - top);
        if (width < 2 || height < 2) return null;
        return { left, top, width, height };
    }

    function tickFeedbackRect(target) {
        if (!target) return null;
        let rect = target.rect;
        const node = target.node && target.node.isConnected ? target.node : null;
        if (node && node.getBoundingClientRect) {
            try {
                const live = node.getBoundingClientRect();
                if (live) rect = live;
            } catch (_) {
                /* keep the resolved rect */
            }
        }
        if (!rect) return null;

        const left = Math.min(
            Math.max(0, rect.right - 14 - 24),
            Math.max(0, window.innerWidth - 24)
        );
        const top = Math.min(
            Math.max(0, rect.top + (rect.height / 2) - 12),
            Math.max(0, window.innerHeight - 24)
        );
        return { left, top };
    }

    function runLocalFillEffect(host, frames, place, durationMs, easing) {
        document.documentElement.appendChild(host);
        place();

        const onPlace = () => {
            place();
        };
        window.addEventListener('scroll', onPlace, { capture: true, passive: true });
        window.addEventListener('resize', onPlace, { passive: true });

        let killTimer = 0;
        const animations = [];
        const animation = animateElement(host, frames, {
            duration: durationMs,
            fill: 'both',
            easing: easing || 'ease-out'
        });
        if (animation) animations.push(animation);
        else host.style.setProperty('opacity', '1', 'important');

        const ctl = {
            done: false,
            cancel() {
                if (ctl.done) return;
                ctl.done = true;
                if (killTimer) {
                    clearTimeout(killTimer);
                    killTimer = 0;
                }
                window.removeEventListener('scroll', onPlace, true);
                window.removeEventListener('resize', onPlace);
                animations.forEach((item) => {
                    try {
                        item.cancel();
                    } catch (_) {
                        /* ignore */
                    }
                });
                try {
                    host.remove();
                } catch (_) {
                    /* ignore */
                }
                if (fillFeedbackCtl === ctl) fillFeedbackCtl = null;
            }
        };

        fillFeedbackCtl = ctl;
        killTimer = setTimeout(() => ctl.cancel(), durationMs + 200);
        if (animations.length) {
            Promise.all(animations.map((item) => item.finished)).then(
                () => ctl.cancel(),
                () => {}
            );
        }
        return ctl;
    }

    function showFillGlow(target, durationMs, tone) {
        const box = fillFeedbackRect(target, 1);
        if (!box) return null;

        const overlay = document.createElement('div');
        overlay.className = 'infotray-fill-glow';
        overlay.setAttribute('aria-hidden', 'true');

        const theme = fillFeedbackGlowTone(target, tone);
        const c2 = theme === 'dark' ? '255,255,255' : '100,115,140';
        const hc = theme === 'dark' ? '150,205,255' : '60,100,170';

        const styles = {
            '--c2': c2,
            '--hc': hc,
            position: 'fixed',
            left: box.left + 'px',
            top: box.top + 'px',
            width: box.width + 'px',
            height: box.height + 'px',
            'box-sizing': 'border-box',
            'border-radius': target.node ? glassBorderRadiusFor(target.node) : '8px',
            border: '1.5px solid rgba(255, 255, 255, 0.78)',
            'box-shadow': '0 0 0 1px rgba(var(--c2), 0.12), 0 0 22px rgba(var(--hc), 0.45), inset 0 0 18px rgba(var(--c2), 0.14)',
            '-webkit-backdrop-filter': 'blur(5px)',
            'backdrop-filter': 'blur(5px)',
            'pointer-events': 'none',
            'z-index': '2147483646',
            opacity: '0'
        };

        Object.keys(styles).forEach((key) => {
            overlay.style.setProperty(key, styles[key], 'important');
        });

        const place = () => {
            const live = fillFeedbackRect(target, 1);
            if (!live) return;
            overlay.style.setProperty('left', live.left + 'px', 'important');
            overlay.style.setProperty('top', live.top + 'px', 'important');
            overlay.style.setProperty('width', live.width + 'px', 'important');
            overlay.style.setProperty('height', live.height + 'px', 'important');
        };

        const frames = [
            { opacity: 0 },
            { offset: 0.06, opacity: 1 },
            { offset: 0.9, opacity: 1 },
            { opacity: 0 }
        ];

        return runLocalFillEffect(overlay, frames, place, durationMs, 'ease-in-out');
    }

    function showFillTick(target, durationMs) {
        const position = tickFeedbackRect(target);
        if (!position) return null;

        const tick = document.createElement('div');
        tick.className = 'infotray-fill-tick';
        tick.setAttribute('aria-hidden', 'true');
        tick.innerHTML = FILL_FEEDBACK_TICK_SVG;

        const styles = {
            position: 'fixed',
            left: position.left + 'px',
            top: position.top + 'px',
            width: '24px',
            height: '24px',
            'line-height': '0',
            'pointer-events': 'none',
            'z-index': '2147483647',
            opacity: '0',
            'will-change': 'opacity, transform'
        };

        Object.keys(styles).forEach((key) => {
            tick.style.setProperty(key, styles[key], 'important');
        });

        const place = () => {
            const live = tickFeedbackRect(target);
            if (!live) return;
            tick.style.setProperty('left', live.left + 'px', 'important');
            tick.style.setProperty('top', live.top + 'px', 'important');
        };

        const frames = prefersReducedMotion()
            ? [
                { opacity: 0 },
                { offset: 0.06, opacity: 1 },
                { offset: 0.92, opacity: 1 },
                { opacity: 0 }
            ]
            : [
                { opacity: 0, transform: 'scale(0.8)' },
                { offset: 0.06, opacity: 1, transform: 'scale(1.18)' },
                { offset: 0.1, opacity: 1, transform: 'scale(1)' },
                { offset: 0.92, opacity: 1, transform: 'scale(1)' },
                { opacity: 0, transform: 'scale(1)' }
            ];

        return runLocalFillEffect(tick, frames, place, durationMs);
    }

    function showFillFeedback(node, x, y, options) {
        try {
            const opts = options && typeof options === 'object' ? options : {};
            cancelFillFeedback();

            if (document.hidden) return null;

            const target = resolveFillGlassTarget(node, x, y);
            if (!target) return null;

            const preview = !!opts.preview;
            const requestedStyle = preview && FILL_FEEDBACK_STYLES.indexOf(opts.style) !== -1
                ? opts.style
                : fillFeedback.style;
            const style = FILL_FEEDBACK_STYLES.indexOf(requestedStyle) !== -1
                ? requestedStyle
                : FILL_FEEDBACK_DEFAULT.style;
            const durationMs = preview && opts.durationMs != null
                ? clampFillFeedbackDuration(opts.durationMs)
                : fillFeedback.durationMs;
            const shine = preview && typeof opts.shine === 'boolean'
                ? opts.shine
                : fillFeedback.shine;
            const tone = opts.tone === 'dark' || opts.tone === 'light' ? opts.tone : undefined;

            if (style === 'glass') {
                const glassFx = window.GlassFx;
                if (glassFx && typeof glassFx.play === 'function'
                    && target.node && target.node.nodeType === 1) {
                    let glassCtl = null;
                    try {
                        glassCtl = glassFx.play(target.node, {
                            duration: durationMs,
                            shine: Boolean(shine),
                            tone
                        });
                    } catch (_) {
                        glassCtl = null;
                    }
                    if (glassCtl) {
                        fillFeedbackCtl = {
                            cancel() {
                                try {
                                    glassCtl.cancel();
                                } catch (_) {
                                    /* ignore */
                                }
                            }
                        };
                        return glassCtl;
                    }
                }
                return showFillGlow(target, durationMs, tone);
            }

            if (style === 'glow') return showFillGlow(target, durationMs, tone);
            return showFillTick(target, durationMs);
        } catch (_) {
            return null;
        }
    }

    function liftPreviewEffectHosts(anchor) {
        try {
            const rootNode = anchor && anchor.getRootNode ? anchor.getRootNode() : null;
            if (!rootNode || rootNode.nodeType !== 11) return;
            const rootEl = rootNode.getElementById ? rootNode.getElementById('it-root') : null;
            if (!rootEl) return;
            const hosts = document.querySelectorAll(
                '.infotray-fill-glow, .infotray-fill-tick, [data-infotray-fx]'
            );
            hosts.forEach((host) => {
                if (host.parentNode !== document.documentElement) return;
                try {
                    rootEl.appendChild(host);
                } catch (_) {
                    /* ignore */
                }
            });
        } catch (_) {
            /* ignore */
        }
    }

    function previewFillFeedback(nodeOrOptions, maybeOptions) {
        let node = nodeOrOptions && nodeOrOptions.nodeType === 1 ? nodeOrOptions : null;
        let opts;
        if (node) {
            opts = maybeOptions && typeof maybeOptions === 'object' ? maybeOptions : {};
        } else if (typeof nodeOrOptions === 'string') {
            opts = { style: nodeOrOptions };
        } else {
            opts = nodeOrOptions && typeof nodeOrOptions === 'object' ? nodeOrOptions : {};
        }

        const style = FILL_FEEDBACK_STYLES.indexOf(opts.style) !== -1
            ? opts.style
            : fillFeedback.style;
        const durationMs = clampFillFeedbackDuration(
            opts.durationMs == null ? fillFeedback.durationMs : opts.durationMs
        );
        const shine = typeof opts.shine === 'boolean' ? opts.shine : fillFeedback.shine;

        if (fillFeedbackPreviewSample && fillFeedbackPreviewSample !== node) {
            try {
                fillFeedbackPreviewSample.remove();
            } catch (_) {
                /* ignore */
            }
            fillFeedbackPreviewSample = null;
        }

        let sample = null;
        if (!node || !node.isConnected) {
            sample = document.createElement('div');
            sample.className = 'infotray-fill-preview';
            sample.setAttribute('aria-hidden', 'true');
            sample.style.cssText = 'position:fixed;left:50%;top:50%;width:240px;height:44px;transform:translate(-50%,-50%);border-radius:10px;border:1px solid rgba(120,145,180,0.45);background:rgba(120,145,180,0.12);pointer-events:none;z-index:2147483645;box-sizing:border-box';
            document.documentElement.appendChild(sample);
            fillFeedbackPreviewSample = sample;
            node = sample;
        }

        const rect = node.getBoundingClientRect();
        const x = rect.left + (rect.width / 2);
        const y = rect.top + (rect.height / 2);
        showFillFeedback(node, x, y, {
            preview: true,
            style,
            durationMs,
            shine,
            tone: opts.tone
        });
        liftPreviewEffectHosts(node);

        if (sample) {
            setTimeout(() => {
                if (fillFeedbackPreviewSample === sample) fillFeedbackPreviewSample = null;
                try {
                    sample.remove();
                } catch (_) {
                    /* ignore */
                }
            }, durationMs + 400);
        }

        return { style, durationMs, shine };
    }

    try {
        window.InfotrayFillFeedback = {
            get: getFillFeedback,
            set: setFillFeedback,
            preview: previewFillFeedback,
            show: showFillFeedback,
            cancel: cancelFillFeedback
        };
    } catch (_) {
        /* ignore */
    }

    function setNativeValue(node, value, prototype) {
        try {
            const descriptor = Object.getOwnPropertyDescriptor(prototype, 'value');
            if (descriptor && descriptor.set) descriptor.set.call(node, value);
            else node.value = value;
        } catch (_) {
            try {
                node.value = value;
            } catch (_) {
                /* ignore */
            }
        }
    }

    function labelTextFor(node) {
        const parts = [];
        if (node.labels) {
            Array.from(node.labels).forEach((label) => parts.push(label.textContent || ''));
        }
        if (node.getAttribute) {
            const aria = node.getAttribute('aria-label');
            const title = node.getAttribute('title');
            if (aria) parts.push(aria);
            if (title) parts.push(title);
        }
        return normalizeText(parts.join(' '));
    }

    function normalizeDateValue(raw, kind) {
        const text = String(raw == null ? '' : raw).trim();
        if (!text) return '';

        const pad = (number) => String(number).padStart(2, '0');

        function datePart() {
            if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;

            const match = text.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})$/);
            if (match) {
                let day = Number(match[1]);
                let month = Number(match[2]);
                let year = Number(match[3]);
                if (match[3].length === 2) year += year < 50 ? 2000 : 1900;
                if (month > 12) {
                    const swap = day;
                    day = month;
                    month = swap;
                }
                if (month < 1 || month > 12 || day < 1 || day > 31) return '';
                return `${year}-${pad(month)}-${pad(day)}`;
            }

            const timestamp = Date.parse(text);
            if (!Number.isNaN(timestamp)) {
                const date = new Date(timestamp);
                return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
            }

            return '';
        }

        function timePart() {
            const match = text.match(/(\d{1,2}):(\d{2})/);
            if (!match) return '';
            const hours = Number(match[1]);
            const minutes = Number(match[2]);
            if (hours > 23 || minutes > 59) return '';
            return `${pad(hours)}:${pad(minutes)}`;
        }

        if (kind === 'date') return datePart();
        if (kind === 'time') return timePart();
        if (kind === 'datetime-local') {
            const date = datePart();
            const time = timePart();
            return date && time ? `${date}T${time}` : '';
        }

        return '';
    }

    function setCheckbox(node, value) {
        const text = String(value == null ? '' : value).trim().toLowerCase();
        const desired = !/^(false|no|0|off|unchecked)$/.test(text);

        if (node.checked === desired) {
            dispatchInput(node);
            return { ok: true };
        }

        try {
            node.click();
        } catch (_) {
            /* ignore */
        }

        if (node.checked !== desired) {
            try {
                node.checked = desired;
            } catch (_) {
                /* ignore */
            }
            dispatchInput(node);
        }

        return { ok: true };
    }

    function setRadio(node, value) {
        const wanted = normalizeText(value);
        if (!wanted) return { ok: false, reason: 'not-matched' };

        const root = node.form || node.ownerDocument;
        const name = node.name;
        let group = [node];

        if (name && root && root.querySelectorAll) {
            group = Array.from(root.querySelectorAll('input[type="radio"]'))
                .filter((radio) => radio.name === name);
            if (!group.length) group = [node];
        }

        let match = group.find((radio) => normalizeText(radio.value) === wanted);
        if (!match) match = group.find((radio) => labelTextFor(radio) === wanted);
        if (!match) {
            match = group.find((radio) => {
                const text = labelTextFor(radio);
                return (radio.value && normalizeText(radio.value).includes(wanted)) ||
                    (text && text.includes(wanted));
            });
        }

        if (!match) return { ok: false, reason: 'not-matched' };
        if (match.checked) return { ok: true };

        try {
            match.click();
        } catch (_) {
            /* ignore */
        }

        if (!match.checked) {
            try {
                match.checked = true;
            } catch (_) {
                /* ignore */
            }
            dispatchInput(match);
        }

        return { ok: true };
    }

    function setSelect(node, value) {
        const wanted = normalizeText(value);
        const options = Array.from(node.options || []);

        let option = options.find((item) => normalizeText(item.value) === wanted);
        if (!option) option = options.find((item) => normalizeText(item.textContent) === wanted);
        if (!option) {
            option = options.find((item) => {
                const optionValue = normalizeText(item.value);
                const optionText = normalizeText(item.textContent);
                return wanted && (optionValue.includes(wanted) || optionText.includes(wanted));
            });
        }

        if (!option) return { ok: false, reason: 'not-matched' };

        try {
            const descriptor = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
            if (descriptor && descriptor.set) descriptor.set.call(node, option.value);
            else node.value = option.value;
        } catch (_) {
            node.value = option.value;
        }

        dispatchInput(node);
        return { ok: true };
    }

    function setContentEditable(node, value) {
        const text = String(value == null ? '' : value);

        try {
            node.focus();
            const selection = window.getSelection();
            const range = document.createRange();
            range.selectNodeContents(node);
            selection.removeAllRanges();
            selection.addRange(range);

            let inserted = false;
            try {
                inserted = document.execCommand('insertText', false, text);
            } catch (_) {
                inserted = false;
            }

            if (!inserted) node.textContent = text;

            const endRange = document.createRange();
            endRange.selectNodeContents(node);
            endRange.collapse(false);
            selection.removeAllRanges();
            selection.addRange(endRange);

            dispatchInput(node);
            return { ok: true };
        } catch (_) {
            try {
                node.textContent = text;
                dispatchInput(node);
                return { ok: true };
            } catch (_) {
                return { ok: false, reason: 'not-supported' };
            }
        }
    }

    /* ------------------------------------------------------------------ */
    /* page-fill undo (per frame, never stores vault data)                 */
    /* ------------------------------------------------------------------ */

    const fillUndoStack = [];

    function captureFieldState(node) {
        if (!node || node.nodeType !== 1) return null;

        const tag = String(node.tagName || '').toLowerCase();

        if (tag === 'input') {
            const type = String(node.type || 'text').toLowerCase();

            if (type === 'file') {
                return { kind: 'file', files: Array.from(node.files || []) };
            }

            if (type === 'checkbox') {
                return { kind: 'checkbox', checked: !!node.checked };
            }

            if (type === 'radio') {
                const group = [];
                const root = node.form || node.ownerDocument;
                let radios = [node];

                if (node.name && root && root.querySelectorAll) {
                    try {
                        radios = Array.from(root.querySelectorAll('input[type="radio"]'))
                            .filter((radio) => radio.name === node.name);
                    } catch (_) {
                        radios = [node];
                    }
                }

                radios.forEach((radio) => group.push({ node: radio, checked: !!radio.checked }));
                if (!group.some((entry) => entry.node === node)) {
                    group.push({ node, checked: !!node.checked });
                }

                return { kind: 'radio', checked: !!node.checked, group };
            }

            return { kind: 'input', value: node.value == null ? '' : String(node.value) };
        }

        if (tag === 'textarea') {
            return { kind: 'textarea', value: node.value == null ? '' : String(node.value) };
        }

        if (tag === 'select') {
            return {
                kind: 'select',
                value: node.value == null ? '' : String(node.value),
                selectedIndex: Number(node.selectedIndex)
            };
        }

        if (node.isContentEditable) {
            return {
                kind: 'contenteditable',
                text: node.textContent == null ? '' : String(node.textContent),
                innerText: typeof node.innerText === 'string' ? node.innerText : ''
            };
        }

        return null;
    }

    function restoreFieldState(node, previous) {
        if (!node || node.nodeType !== 1 || !node.isConnected || !previous) return false;

        const tag = String(node.tagName || '').toLowerCase();

        try {
            if (tag === 'input') {
                const type = String(node.type || 'text').toLowerCase();

                if (type === 'file') {
                    const files = Array.isArray(previous.files) ? previous.files : [];
                    try {
                        const transfer = new DataTransfer();
                        files.forEach((file) => transfer.items.add(file));
                        node.files = transfer.files;
                    } catch (_) {
                        if (files.length) return false;
                        try {
                            node.value = '';
                        } catch (_) {
                            return false;
                        }
                    }
                    dispatchInput(node);
                    return true;
                }

                if (type === 'checkbox' || type === 'radio') {
                    const group = type === 'radio' && Array.isArray(previous.group)
                        ? previous.group
                        : [{ node, checked: !!previous.checked }];

                    group.forEach((entry) => {
                        const radio = entry && entry.node;
                        if (!radio || radio.nodeType !== 1) return;
                        const checked = !!entry.checked;
                        if (!!radio.checked === checked) return;
                        try {
                            const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'checked');
                            if (descriptor && descriptor.set) descriptor.set.call(radio, checked);
                            else radio.checked = checked;
                        } catch (_) {
                            try {
                                radio.checked = checked;
                            } catch (_) {
                                /* ignore */
                            }
                        }
                        dispatchInput(radio);
                    });

                    return true;
                }

                setNativeValue(node, previous.value == null ? '' : previous.value, HTMLInputElement.prototype);
                dispatchInput(node);
                return true;
            }

            if (tag === 'textarea') {
                setNativeValue(node, previous.value == null ? '' : previous.value, HTMLTextAreaElement.prototype);
                dispatchInput(node);
                return true;
            }

            if (tag === 'select') {
                const options = Array.from(node.options || []);
                let index = Number(previous.selectedIndex);

                if (!Number.isInteger(index) || index < 0 || index >= options.length) {
                    const wanted = previous.value == null ? '' : String(previous.value);
                    index = options.findIndex((option) => String(option.value) === wanted);
                }

                if (index >= 0 && index < options.length) {
                    try {
                        const descriptor = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'selectedIndex');
                        if (descriptor && descriptor.set) descriptor.set.call(node, index);
                        else node.selectedIndex = index;
                    } catch (_) {
                        try {
                            node.selectedIndex = index;
                        } catch (_) {
                            return false;
                        }
                    }
                }

                dispatchInput(node);
                return true;
            }

            if (node.isContentEditable) {
                node.textContent = previous.text == null ? '' : previous.text;
                dispatchInput(node);
                return true;
            }
        } catch (_) {
            return false;
        }

        return false;
    }

    function registerFillUndo(session, at, node, previous) {
        if (!session || !previous) return;

        const stamp = Number.isFinite(at) && at > 0 ? at : Date.now();
        const entry = {
            session: String(session),
            at: stamp,
            node,
            previous,
            filled: captureFieldState(node)
        };

        fillUndoStack.push(entry);
        if (fillUndoStack.length > FILL_UNDO_LIMIT) fillUndoStack.shift();

        send({
            action: 'fill_undo_register',
            session: entry.session,
            at: stamp
        }).catch(() => {});
    }

    function performFillUndo(session) {
        const wanted = typeof session === 'string' ? session : '';
        if (!wanted) return { ok: false, reason: 'bad-session', session: '' };

        for (let index = fillUndoStack.length - 1; index >= 0; index -= 1) {
            const entry = fillUndoStack[index];
            if (!entry || entry.session !== wanted) continue;

            fillUndoStack.splice(index, 1);
            const restored = restoreFieldState(entry.node, entry.previous);
            return {
                ok: restored,
                reason: restored ? '' : 'restore-failed',
                session: wanted
            };
        }

        return { ok: false, reason: 'not-found', session: wanted };
    }

    function dataUrlToBlob(dataUrl) {
        const comma = dataUrl.indexOf(',');
        if (comma < 0) return null;

        const header = dataUrl.slice(5, comma);
        const isBase64 = /;base64$/i.test(header);
        const mime = header.replace(/;base64$/i, '') || 'application/octet-stream';
        const payload = dataUrl.slice(comma + 1);

        try {
            if (isBase64) {
                const binary = atob(payload);
                const bytes = new Uint8Array(binary.length);
                for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
                return new Blob([bytes], { type: mime });
            }

            return new Blob([decodeURIComponent(payload)], { type: mime });
        } catch (_) {
            return null;
        }
    }

    function setFile(node, file) {
        if (!file || !file.dataUrl) return { ok: false, reason: 'no-file' };

        const blob = dataUrlToBlob(file.dataUrl);
        if (!blob) return { ok: false, reason: 'no-file' };

        try {
            const name = file.name || 'upload';
            const upload = new File([blob], name, { type: file.type || blob.type || 'application/octet-stream' });
            const transfer = new DataTransfer();
            transfer.items.add(upload);
            node.files = transfer.files;
            dispatchInput(node);
            return { ok: true };
        } catch (_) {
            return { ok: false, reason: 'not-supported' };
        }
    }

    async function fillTarget(node, payload, session) {
        if (!isFillable(node)) return { ok: false, reason: 'not-a-field' };

        const value = payload && payload.value != null ? String(payload.value) : '';
        const file = payload && payload.file ? payload.file : null;
        const tag = node.tagName.toLowerCase();
        const isFileTarget = tag === 'input' && String(node.type).toLowerCase() === 'file';

        if (file && !isFileTarget) return { ok: false, reason: 'file-target-required' };

        /* Capture before any mutation so a drop can be reverted exactly. */
        const previous = captureFieldState(node);
        const at = Date.now();
        let result;

        if (isFileTarget) {
            result = setFile(node, file);
        } else if (tag === 'select') {
            result = setSelect(node, value);
        } else if (tag === 'input') {
            const type = String(node.type || 'text').toLowerCase();

            if (type === 'checkbox') {
                result = setCheckbox(node, value);
            } else if (type === 'radio') {
                result = setRadio(node, value);
            } else if (type === 'date' || type === 'time' || type === 'datetime-local') {
                const normalized = normalizeDateValue(value, type);
                if (!normalized) return { ok: false, reason: 'not-matched' };
                setNativeValue(node, normalized, HTMLInputElement.prototype);
                dispatchInput(node);
                result = { ok: true };
            } else {
                setNativeValue(node, value, HTMLInputElement.prototype);
                dispatchInput(node);
                result = { ok: true };
            }
        } else if (tag === 'textarea') {
            setNativeValue(node, value, HTMLTextAreaElement.prototype);
            dispatchInput(node);
            result = { ok: true };
        } else if (node.isContentEditable) {
            result = setContentEditable(node, value);
        } else {
            result = { ok: false, reason: 'not-a-field' };
        }

        if (result && result.ok && session && previous) {
            registerFillUndo(session, at, node, previous);
            result = Object.assign({}, result, { at });
        }

        return result;
    }

    function createAgent() {
        let session = null;
        let sessionTimer = null;
        let lastX = 0;
        let lastY = 0;
        let hover = null;
        let moveFrame = 0;

        const savedOutline = new WeakMap();

        function addOutline(node) {
            if (!node || savedOutline.has(node)) return;
            savedOutline.set(node, {
                outline: node.style.getPropertyValue('outline'),
                outlinePriority: node.style.getPropertyPriority('outline'),
                offset: node.style.getPropertyValue('outline-offset'),
                offsetPriority: node.style.getPropertyPriority('outline-offset'),
                shadow: node.style.getPropertyValue('box-shadow'),
                shadowPriority: node.style.getPropertyPriority('box-shadow')
            });

            node.style.setProperty('outline', '2px solid #5b6b80', 'important');
            node.style.setProperty('outline-offset', '2px', 'important');
            node.style.setProperty('box-shadow', '0 0 0 4px rgba(91, 107, 128, 0.18)', 'important');
        }

        function removeOutline(node) {
            const saved = savedOutline.get(node);
            if (!saved) return;
            savedOutline.delete(node);

            const restore = (property, value, priority) => {
                if (value) node.style.setProperty(property, value, priority || '');
                else node.style.removeProperty(property);
            };

            restore('outline', saved.outline, saved.outlinePriority);
            restore('outline-offset', saved.offset, saved.offsetPriority);
            restore('box-shadow', saved.shadow, saved.shadowPriority);
        }

        function clearHover() {
            if (hover) removeOutline(hover);
            hover = null;
        }

        function updateHover() {
            if (!session) return;
            if (moveFrame) return;

            moveFrame = requestAnimationFrame(() => {
                moveFrame = 0;
                if (!session) return;
                const next = findFillableAt(lastX, lastY);
                if (next === hover) return;
                clearHover();
                hover = next;
                if (hover) addOutline(hover);
            });
        }

        function onMouseMove(event) {
            if (!session) return;
            lastX = event.clientX;
            lastY = event.clientY;
            updateHover();
        }

        function onScroll() {
            if (!session) return;
            updateHover();
        }

        function clearSession() {
            session = null;
            if (sessionTimer) {
                clearTimeout(sessionTimer);
                sessionTimer = null;
            }
            clearHover();
        }

        function report(payload, result, label) {
            const message = {
                action: 'it_fill_result',
                session: payload.session,
                ok: !!result.ok,
                reason: result.reason || '',
                label: label || payload.label || '',
                at: Number(result.at) || 0
            };

            if (IS_TOP) {
                if (ui) ui.showFillResult(message);
            } else {
                send({ action: 'it_relay_to_top', payload: message }).catch(() => {});
            }
        }

        async function onDrop(message) {
            if (!session || !message || message.session !== session) {
                return { handled: false };
            }

            const capturedSession = session;
            const payload = message.payload || {};
            const hasFile = !!payload.file;
            let target = findFillableAt(lastX, lastY) || (hover && hover.isConnected ? hover : null);

            if (hasFile && !isFileInputNode(target)) {
                target = findFileInputAt(lastX, lastY, target || hover);
            }

            clearSession();

            if (!target) {
                if (!hasFile) return { handled: false };
                const missing = { ok: false, reason: 'file-target-required' };
                report({ session: capturedSession, label: payload.label }, missing, payload.label);
                return { handled: true, result: missing };
            }

            let result;
            try {
                result = await fillTarget(target, payload, capturedSession);
            } catch (_) {
                result = { ok: false, reason: 'not-supported' };
            }

            if (result && result.ok) showFillFeedback(target, lastX, lastY);

            report(
                { session: capturedSession, label: payload.label },
                result,
                payload.label
            );

            return { handled: true, result };
        }

        function onDragStart(nextSession) {
            clearSession();
            session = nextSession;
            if (sessionTimer) clearTimeout(sessionTimer);
            sessionTimer = setTimeout(clearSession, 12000);
            updateHover();
        }

        function onDragEnd(requestedSession) {
            if (!requestedSession || requestedSession === session) clearSession();
        }

        function updatePosition(x, y) {
            lastX = x;
            lastY = y;
            if (session) updateHover();
        }

        window.addEventListener('mousemove', onMouseMove, true);
        window.addEventListener('scroll', onScroll, true);

        return {
            onDragStart,
            onDragEnd,
            onDrop,
            updatePosition,
            clear: clearSession,
            fillAt(x, y, payload, sessionId) {
                const data = payload || {};
                const hasFile = !!data.file;
                let target = findFillableAt(x, y);

                if (hasFile && !isFileInputNode(target)) {
                    target = findFileInputAt(x, y, target);
                }

                if (!target) {
                    if (!hasFile) return Promise.resolve({ handled: false });
                    const missing = { ok: false, reason: 'file-target-required' };
                    if (sessionId) {
                        report({ session: sessionId, label: data.label }, missing, data.label);
                    }
                    return Promise.resolve({ handled: true, result: missing });
                }

                return fillTarget(target, data, sessionId).then((result) => {
                    if (result && result.ok) showFillFeedback(target, x, y);
                    if (sessionId) {
                        report(
                            { session: sessionId, label: data.label },
                            result,
                            data.label
                        );
                    }
                    return { handled: true, result };
                });
            }
        };
    }

    const agent = createAgent();
    let ui = null;

    /* ------------------------------------------------------------------ */
    /* runtime message routing                                             */
    /* ------------------------------------------------------------------ */

    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
        if (!message || typeof message !== 'object') return;

        if (message.action === 'it_undo_fill') {
            if (!SAME_ORIGIN_TOP) {
                if (sendResponse) sendResponse({ ok: false, reason: 'forbidden', session: '' });
                return;
            }
            const result = performFillUndo(message.session);
            if (sendResponse) sendResponse(result);
            return;
        }

        if (IS_TOP && message.action === 'it_toggle') {
            if (ui) ui.toggle();
            return;
        }

        if (message.action === 'it_locked') {
            fillUndoStack.length = 0;
            if (IS_TOP && ui) ui.onLocked();
            return;
        }

        if (IS_TOP && message.action === 'it_fill_result') {
            if (ui) ui.showFillResult(message);
            return;
        }

        if (IS_TOP && (message.type === 'it_account_updated' || message.action === 'it_account_updated')) {
            if (ui) ui.onAccountUpdated();
            return;
        }

        if (IS_TOP && (message.type === 'it_vault_updated' || message.action === 'it_vault_updated')) {
            if (ui) ui.onVaultUpdated(message);
            return;
        }

        if (message.action === 'it_drag_start') {
            if (!SAME_ORIGIN_TOP) return;
            agent.onDragStart(message.session);
        } else if (message.action === 'it_frame_drop') {
            /* SECURITY GUARD (C1): a cross-origin iframe must ignore the
             * relayed drag payload instead of filling at (0,0) or elsewhere.
             * Removing this check reopens the cross-frame vault payload leak. */
            if (!IS_TOP && !SAME_ORIGIN_TOP) return;
            agent.onDrop(message);
        } else if (message.action === 'it_drag_end') {
            if (!SAME_ORIGIN_TOP) return;
            agent.onDragEnd(message.session);
        }
    });

    if (!IS_TOP) return;

    /* ------------------------------------------------------------------ */
    /* monochrome icon set (SF Symbols flavour)                            */
    /* ------------------------------------------------------------------ */

    const ICONS = {
        shield: '<path d="M12 3 5 6v5.4c0 4.2 2.9 7.4 7 8.6 4.1-1.2 7-4.4 7-8.6V6z"/><path d="m9.3 11.7 1.8 1.8 3.6-3.8"/>',
        lock: '<rect x="5" y="10.5" width="14" height="9.5" rx="2.6"/><path d="M8.2 10.5V7.8a3.8 3.8 0 0 1 7.6 0v2.7"/><circle cx="12" cy="15.2" r="1.2" fill="currentColor" stroke="none"/>',
        x: '<path d="m6.5 6.5 11 11"/><path d="m17.5 6.5-11 11"/>',
        undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a5 5 0 0 1 0 10h-3"/>',
        sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.6v2.1"/><path d="M12 19.3v2.1"/><path d="m4.6 4.6 1.5 1.5"/><path d="m17.9 17.9 1.5 1.5"/><path d="M2.6 12h2.1"/><path d="M19.3 12h2.1"/><path d="m4.6 19.4 1.5-1.5"/><path d="m17.9 6.1 1.5-1.5"/>',
        moon: '<path d="M20.2 14.4A8.2 8.2 0 0 1 9.6 3.8 8.3 8.3 0 1 0 20.2 14.4z"/>',
        eye: '<path d="M2.5 12S6 5.6 12 5.6 21.5 12 21.5 12 18 18.4 12 18.4 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3.1"/>',
        eyeOff: '<path d="M4 4l16 16"/><path d="M9.9 5.3A9.9 9.9 0 0 1 12 5c6 0 9.5 7 9.5 7a16.4 16.4 0 0 1-3.2 4.2"/><path d="M6.3 6.7A16.4 16.4 0 0 0 2.5 12S6 19 12 19a9.4 9.4 0 0 0 3.6-.7"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
        plus: '<path d="M12 5.5v13"/><path d="M5.5 12h13"/>',
        search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.3-3.3"/>',
        user: '<circle cx="12" cy="8" r="3.6"/><path d="M5 20a7 7 0 0 1 14 0"/>',
        profiles: '<circle cx="9" cy="8.2" r="3.1"/><path d="M3.6 19.4a5.4 5.4 0 0 1 10.8 0"/><path d="M15.6 5.4a3.1 3.1 0 0 1 0 5.9"/><path d="M17.6 14.1a5.4 5.4 0 0 1 2.8 4.7"/>',
        mail: '<rect x="3" y="5" width="18" height="14" rx="2.6"/><path d="m3.6 6.6 8.4 5.9 8.4-5.9"/>',
        key: '<circle cx="8" cy="15.5" r="3.8"/><path d="m10.8 12.7 9-9"/><path d="m16.6 6.9 2 2"/><path d="m14.7 8.8 2 2"/>',
        calendar: '<rect x="3.5" y="5" width="17" height="16" rx="2.6"/><path d="M8 3v4"/><path d="M16 3v4"/><path d="M3.5 10.2h17"/>',
        tag: '<path d="M3.6 12.2V5.4A1.8 1.8 0 0 1 5.4 3.6h6.8a2 2 0 0 1 1.4.6l6.4 6.4a2 2 0 0 1 0 2.8l-6.2 6.2a2 2 0 0 1-2.8 0L4.2 13.6a2 2 0 0 1-.6-1.4z"/><circle cx="8" cy="8" r="1.3"/>',
        file: '<path d="M6.2 3h6.3l5.3 5.3V20a1 1 0 0 1-1 1H6.2a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M12.4 3v5.4h5.4"/>',
        message: '<path d="M4 5.2h16a1 1 0 0 1 1 1v9.6a1 1 0 0 1-1 1H9.4L4.4 21v-4.2a1 1 0 0 1-1-1V6.2a1 1 0 0 1 1-1z"/>',
        phone: '<path d="M6.4 3.5h3l1.5 4-2 1.5a12.2 12.2 0 0 0 6.1 6.1l1.5-2 4 1.5v3a2 2 0 0 1-2.2 2A17.2 17.2 0 0 1 4.4 5.7a2 2 0 0 1 2-2.2z"/>',
        pencil: '<path d="M4 20h4L19.6 8.4a2.1 2.1 0 0 0-3-3L5 17z"/><path d="m14.6 6 3.9 3.9"/>',
        trash: '<path d="M4 7h16"/><path d="M9 7V4.6h6V7"/><path d="M6.2 7 7.2 20h9.6L17.8 7"/><path d="M10.2 11v5.4"/><path d="M13.8 11v5.4"/>',
        star: '<path d="M12 3.4l2.6 5.4 5.9.8-4.3 4.2 1 5.9L12 17l-5.2 2.7 1-5.9-4.3-4.2 5.9-.8z"/>',
        sparkles: '<path d="M11.6 3.2l1.5 4 4 1.5-4 1.5-1.5 4-1.5-4-4-1.5 4-1.5z"/><path d="M18.2 14.6v3.2"/><path d="M16.6 16.2h3.2"/><path d="M6 4v2.2"/><path d="M4.9 5.1h2.2"/>',
        download: '<path d="M12 3.5v11"/><path d="m7.5 10 4.5 4.5 4.5-4.5"/><path d="M5 20h14"/>',
        upload: '<path d="M12 20V9"/><path d="m7.5 13.5 4.5-4.5 4.5 4.5"/><path d="M5 4h14"/>',
        check: '<path d="m5 12.5 4.5 4.5L19 7"/>',
        account: '<circle cx="12" cy="8" r="3.6"/><path d="M5 20a7 7 0 0 1 14 0"/>',
        crown: '<path d="m3.5 8 3.9 2.8L12 5l4.6 5.8L20.5 8l-1.9 8.2a1 1 0 0 1-1 .8H6.4a1 1 0 0 1-1-.8z"/><path d="M4.5 20h15"/>',
        bug: '<rect x="7.5" y="8" width="9" height="11" rx="4.5"/><path d="M9.5 6.5a2.8 2.8 0 0 1 5 0"/><path d="M4 11h3.5"/><path d="M16.5 11H20"/><path d="M4 16h3.5"/><path d="M16.5 16H20"/><path d="m5.5 6.5 2 2"/><path d="m18.5 6.5-2 2"/>',
        info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 10.8v5"/><circle cx="12" cy="7.8" r="1" fill="currentColor" stroke="none"/>',
        settings: '<path d="M4 7h9"/><path d="M17 7h3"/><circle cx="15" cy="7" r="2"/><path d="M4 12h3"/><path d="M11 12h9"/><circle cx="9" cy="12" r="2"/><path d="M4 17h9"/><path d="M17 17h3"/><circle cx="15" cy="17" r="2"/>',
        logout: '<path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4"/><path d="m15 8 4 4-4 4"/><path d="M9 12h10"/>',
        refresh: '<path d="M20 11a8 8 0 1 0-.6 4"/><path d="M20 4.5V11h-6.5"/>',
        chevron: '<path d="m9.5 5.5 6.5 6.5-6.5 6.5"/>'
    };

    function iconSvg(name, solid) {
        const body = ICONS[name];
        if (!body) return '';
        return '<svg viewBox="0 0 24 24" fill="' + (solid ? 'currentColor' : 'none') +
            '" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
            body + '</svg>';
    }

    function hydrateIcons(root) {
        (root || document).querySelectorAll('[data-ico]').forEach((node) => {
            const name = node.dataset.ico;
            if (!ICONS[name]) return;
            node.innerHTML = iconSvg(name, node.dataset.solid === 'true');
        });
    }

    /* ------------------------------------------------------------------ */
    /* styles                                                              */
    /* ------------------------------------------------------------------ */

    const CSS_TEXT = String.raw`
        #it-root {
            --fg: #0a1220;
            --muted: #4d5a6d;
            --faint: #7b8798;
            --line: rgba(15, 23, 42, 0.10);
            --field: rgba(255, 255, 255, 0.42);
            --field-hover: rgba(255, 255, 255, 0.62);
            --row-hover: rgba(255, 255, 255, 0.38);
            --row-pin: rgba(255, 255, 255, 0.30);
            --accent: #5b6b80;
            --accent-ink: #ffffff;
            --star: #f59e0b;
            --success: #15803d;
            --danger: #d92d20;
            --icon-bg: rgba(255, 255, 255, 0.55);
            --panel: rgba(255, 255, 255, 0.62);

            position: fixed;
            inset: 0;
            z-index: 2147483647;
            pointer-events: none;
            color: var(--fg);
            color-scheme: light;
            font-family: "SF Pro Display", -apple-system, BlinkMacSystemFont, "Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif;
            font-size: 13px;
            line-height: 1.4;
            -webkit-font-smoothing: antialiased;
            text-rendering: optimizeLegibility;
        }

        #it-root[data-theme="dark"] {
            color-scheme: dark;
            --fg: #f4f7fb;
            --muted: #b3bccb;
            --faint: #8b96a7;
            --line: rgba(255, 255, 255, 0.12);
            --field: rgba(255, 255, 255, 0.10);
            --field-hover: rgba(255, 255, 255, 0.15);
            --row-hover: rgba(255, 255, 255, 0.10);
            --row-pin: rgba(255, 255, 255, 0.07);
            --accent: #a3b2c4;
            --star: #fbbf24;
            --success: #4ade80;
            --danger: #fda29b;
            --icon-bg: rgba(255, 255, 255, 0.14);
            --panel: rgba(18, 22, 30, 0.74);
        }

        #it-root, #it-root *, #it-root *::before, #it-root *::after { box-sizing: border-box; }

        #it-root [hidden], #it-root .it-hidden { display: none !important; }

        #it-root button, #it-root input, #it-root select, #it-root textarea { font: inherit; }

        #it-root button { -webkit-tap-highlight-color: transparent; }

        #it-root :focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }

        /* scheme probe: reflects the OS colour scheme inside the shadow root */
        #it-scheme-probe {
            position: fixed;
            left: 0;
            top: 0;
            width: 0;
            height: 0;
            overflow: hidden;
            opacity: 0;
            pointer-events: none;
            color: rgb(11, 22, 33);
        }
        @media (prefers-color-scheme: dark) {
            #it-scheme-probe { color: rgb(44, 55, 66); }
        }

        /* ---------- tray ---------- */
        .tray {
            position: fixed;
            top: 14px;
            bottom: 14px;
            right: 14px;
            width: 318px;
            z-index: 60;
            display: flex;
            flex-direction: column;
            padding: 14px 12px 12px;
            border-radius: 28px;
            color: var(--fg);
            pointer-events: auto;
            transition: transform 0.42s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.3s ease;
        }

        .tray.closed {
            transform: translateX(calc(100% + 30px));
            opacity: 0;
            pointer-events: none;
        }

        /* ---------- free move + 8-side resize ---------- */
        .tray .rz {
            position: absolute;
            z-index: 70;
            touch-action: none;
        }

        .tray .rz-n { top: 0; left: 0; right: 0; height: 9px; cursor: ns-resize; }
        .tray .rz-s { bottom: 0; left: 0; right: 0; height: 9px; cursor: ns-resize; }
        .tray .rz-e { right: 0; top: 0; bottom: 0; width: 9px; cursor: ew-resize; }
        .tray .rz-w { left: 0; top: 0; bottom: 0; width: 9px; cursor: ew-resize; }
        .tray .rz-nw { top: 0; left: 0; width: 18px; height: 18px; cursor: nwse-resize; }
        .tray .rz-ne { top: 0; right: 0; width: 18px; height: 18px; cursor: nesw-resize; }
        .tray .rz-sw { bottom: 0; left: 0; width: 18px; height: 18px; cursor: nesw-resize; }
        .tray .rz-se { bottom: 0; right: 0; width: 18px; height: 18px; cursor: nwse-resize; }
        .tray .rz:hover { background: rgba(15, 23, 42, 0.07); }

        .tray.it-moving,
        .tray.it-resizing { user-select: none; -webkit-user-select: none; }
        .tray.it-moving,
        .tray.it-resizing { cursor: grabbing; }
        #it-root.it-gesture,
        #it-root.it-gesture * {
            user-select: none !important;
            -webkit-user-select: none !important;
        }

        .tray * { -webkit-tap-highlight-color: transparent; }

        #it-root .tray:focus,
        #it-root .tray:focus-visible { outline: 0; }

        .t-head {
            display: flex;
            align-items: center;
            gap: 7px;
            padding: 1px 4px 6px;
            flex: 0 0 auto;
            cursor: grab;
        }

        .tray.it-moving .t-head,
        .tray.it-resizing .t-head { cursor: grabbing; }

        .t-logo {
            width: 20px;
            height: 20px;
            flex: 0 0 auto;
            display: grid;
            place-items: center;
            border-radius: 7px;
            background:
                radial-gradient(120% 120% at 22% 0%, rgba(255, 255, 255, 0.9), transparent 55%),
                linear-gradient(150deg, #c9d2de, #8e9cae 55%, #5f6e82);
            box-shadow: 0 4px 10px rgba(120, 135, 155, 0.32), inset 0 1px 1px rgba(255, 255, 255, 0.7);
        }

        .t-logo svg { width: 11px; height: 11px; color: #fff; filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.25)); }

        .t-title { display: flex; align-items: center; min-width: 0; }
        .t-title b { font-size: 13px; letter-spacing: -0.01em; font-weight: 700; white-space: nowrap; }

        .t-actions { margin-left: auto; display: flex; align-items: center; gap: 0; flex: 0 0 auto; }

        .icon-btn {
            width: 26px;
            height: 26px;
            display: grid;
            place-items: center;
            border: 0;
            border-radius: 8px;
            background: transparent;
            color: var(--muted);
            cursor: pointer;
            padding: 0;
            transition: background 0.15s ease, color 0.15s ease, opacity 0.15s ease;
        }

        .icon-btn:hover:not(:disabled) { background: var(--field-hover); color: var(--fg); }
        .icon-btn:disabled { opacity: 0.3; cursor: default; }
        .icon-btn.on { color: var(--fg); }
        .icon-btn svg { width: 13.5px; height: 13.5px; }

        .lock-mini {
            width: 22px;
            height: 22px;
            display: grid;
            place-items: center;
            border: 0;
            border-radius: 7px;
            background: transparent;
            color: var(--fg);
            opacity: 0.72;
            padding: 0;
            cursor: pointer;
            transition: background 0.15s ease, color 0.15s ease, opacity 0.15s ease;
        }
        .lock-mini svg { width: 12px; height: 12px; }
        .lock-mini:hover { background: var(--field-hover); color: var(--fg); opacity: 1; }
        .lock-mini:disabled { opacity: 0.3; cursor: default; }

        .refresh-mini {
            width: 22px;
            height: 22px;
            flex: 0 0 auto;
            border-radius: 7px;
        }
        .refresh-mini svg { width: 12px; height: 12px; }

        .profile-btn {
            width: 22px;
            height: 22px;
            flex: 0 0 auto;
            display: grid;
            place-items: center;
            border-radius: 6px;
            border: 1px solid transparent;
            background: transparent;
            color: var(--muted);
            padding: 0;
            cursor: pointer;
            transition: background 0.15s ease, color 0.15s ease, box-shadow 0.15s ease;
        }
        .profile-btn svg { width: 12px; height: 12px; }
        .profile-btn:hover { background: var(--field-hover); color: var(--fg); }
        .profile-btn:active { background: var(--field); }
        .profile-btn.on {
            background: var(--field);
            color: var(--fg);
            box-shadow: inset 0 0 0 1px var(--line);
        }

        .new-btn svg { width: 14px; height: 14px; }
        .r-pin svg { width: 13px; height: 13px; }
        .r-acts svg { width: 13px; height: 13px; }

        /* ---------- profile sheet (inside the tray, above tray content) ---------- */
        .menu {
            --sheet-bg: #f7f3ea;
            --fg: #191610;
            --muted: #5d564b;
            --faint: #898174;
            --line: rgba(25, 22, 16, 0.13);
            --field: rgba(25, 22, 16, 0.045);
            --field-hover: rgba(25, 22, 16, 0.08);
            --accent: #1b1813;
            --accent-ink: #fbf8f1;
            position: absolute;
            z-index: 80;
            top: 42px;
            right: 8px;
            bottom: 8px;
            left: 8px;
            display: flex;
            flex-direction: column;
            width: auto;
            height: auto;
            max-height: calc(100% - 50px);
            min-height: 0;
            padding: 8px 8px 6px;
            border-radius: 12px;
            border: 1px solid rgba(25, 22, 16, 0.12);
            background: var(--sheet-bg);
            box-shadow: inset 0 1px 1px rgba(255, 255, 255, 0.65), 0 10px 24px rgba(24, 19, 12, 0.18);
            color: var(--fg);
            overflow: hidden;
            pointer-events: auto;
        }

        #it-root[data-theme="dark"] .menu {
            --sheet-bg: #141210;
            --fg: #f2eee5;
            --muted: #b4ac9f;
            --faint: #8b8376;
            --line: rgba(255, 255, 255, 0.12);
            --field: rgba(255, 255, 255, 0.055);
            --field-hover: rgba(255, 255, 255, 0.10);
            --accent: #f1ece2;
            --accent-ink: #15120f;
            border-color: rgba(255, 255, 255, 0.11);
            background: var(--sheet-bg);
            box-shadow: inset 0 1px 1px rgba(255, 255, 255, 0.06), 0 10px 24px rgba(0, 0, 0, 0.42);
        }

        .menu-head {
            flex: 0 0 auto;
            display: flex;
            align-items: center;
            gap: 4px;
            padding: 0 1px 6px;
        }

        .menu-head b {
            flex: 1;
            min-width: 0;
            text-align: center;
            font-size: 11px;
            font-weight: 700;
            letter-spacing: 0.02em;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }

        .menu-body {
            flex: 1;
            min-height: 0;
            padding: 1px 1px 4px;
            overflow-y: auto;
            overflow-x: hidden;
            scrollbar-width: thin;
            scrollbar-color: var(--line) transparent;
        }

        .menu-body::-webkit-scrollbar { width: 5px; }
        .menu-body::-webkit-scrollbar-thumb { background: var(--line); border-radius: 4px; }

        .m-row {
            display: flex;
            align-items: center;
            gap: 6px;
            height: 34px;
            padding: 0 4px 0 9px;
            border-radius: 10px;
            cursor: pointer;
        }

        .m-row:hover { background: var(--field); }

        .m-row .m-name {
            flex: 1;
            min-width: 0;
            border: 0;
            background: transparent;
            padding: 0;
            text-align: left;
            color: var(--fg);
            font: 600 12px/1 inherit;
            cursor: pointer;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }

        .m-row .m-check {
            width: 13px;
            height: 13px;
            flex: 0 0 auto;
            display: grid;
            place-items: center;
            color: var(--fg);
        }

        .m-row .m-check svg { width: 12px; height: 12px; }

        .m-acts { display: flex; gap: 3px; flex: 0 0 auto; }

        .m-edit, .m-del, .m-exp, .m-imp {
            width: 21px;
            height: 21px;
            display: grid;
            place-items: center;
            border: 1px solid transparent;
            border-radius: 6px;
            background: transparent;
            color: var(--faint);
            padding: 0;
            cursor: pointer;
        }

        .m-edit { border-radius: 50%; border-color: rgba(120, 134, 150, 0.42); }
        .m-del { border-radius: 6px; border-color: rgba(120, 134, 150, 0.42); }

        .m-edit:hover, .m-del:hover, .m-exp:hover, .m-imp:hover { background: var(--field-hover); color: var(--fg); }
        .m-edit svg, .m-del svg, .m-exp svg, .m-imp svg { width: 11.5px; height: 11.5px; }
        .m-del.disabled, .m-edit.disabled { opacity: 0.28; cursor: default; }

        .m-new {
            width: 100%;
            display: flex;
            align-items: center;
            gap: 7px;
            height: 34px;
            margin-top: 4px;
            padding: 0 9px;
            border: 0;
            border-radius: 10px;
            background: transparent;
            color: var(--muted);
            font: 600 12px/1 inherit;
            cursor: pointer;
            text-align: left;
        }

        .m-new:hover { background: var(--field); color: var(--fg); }
        .m-new svg { width: 13px; height: 13px; }

        .m-upd {
            margin-top: 6px;
            border-top: 1px solid var(--line);
        }

        /* ---------- account button + in-tray account sheet ---------- */
        .account-btn {
            position: relative;
            width: 22px;
            height: 22px;
            flex: 0 0 auto;
            display: grid;
            place-items: center;
            isolation: isolate;
            overflow: visible;
            border-radius: 50%;
            border: 1px solid var(--line);
            background: var(--field);
            color: var(--fg);
            padding: 0;
            cursor: pointer;
            transition: background 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease;
        }

        .account-btn:hover { background: var(--field-hover); }
        .account-btn:active { background: var(--field); }

        .account-btn::before {
            content: "";
            position: absolute;
            inset: -1px;
            z-index: 0;
            border-radius: 50%;
            pointer-events: none;
            opacity: 0;
            -webkit-mask: radial-gradient(farthest-side, transparent calc(100% - 2px), #000 calc(100% - 1.5px));
            mask: radial-gradient(farthest-side, transparent calc(100% - 2px), #000 calc(100% - 1.5px));
        }

        .account-btn[data-plan="pro"]::before {
            opacity: 0.72;
            background: conic-gradient(from 0deg, #f97316, #fbbf24, #6ee7b7, #38bdf8, #8b5cf6, #ec4899, #f97316);
        }

        .account-btn:hover::before { filter: brightness(1.05) saturate(1.03); }

        .account-btn.on {
            border-color: var(--faint);
            box-shadow: 0 0 0 1.5px var(--line);
        }

        .account-btn-face {
            position: relative;
            z-index: 1;
            width: 100%;
            height: 100%;
            display: grid;
            place-items: center;
            border-radius: 50%;
            overflow: hidden;
            font-size: 8px;
            font-weight: 750;
            line-height: 1;
            letter-spacing: 0.01em;
        }

        .account-btn-face svg { width: 11.5px; height: 11.5px; }

        .account-btn.signed-in .account-btn-face {
            color: #fff;
            background: #171410;
        }

        #it-root[data-theme="dark"] .account-btn.signed-in .account-btn-face {
            color: #0f0d0a;
            background: #f4f0e8;
        }

        .account-sheet {
            --sheet-bg: #f7f3ea;
            --fg: #191610;
            --muted: #5d564b;
            --faint: #898174;
            --line: rgba(25, 22, 16, 0.13);
            --field: rgba(25, 22, 16, 0.045);
            --field-hover: rgba(25, 22, 16, 0.08);
            --accent: #1b1813;
            --accent-ink: #fbf8f1;
            position: absolute;
            z-index: 80;
            top: 44px;
            right: 8px;
            bottom: 8px;
            left: 8px;
            display: flex;
            flex-direction: column;
            padding: 8px 8px 6px;
            border-radius: 12px;
            border: 1px solid rgba(25, 22, 16, 0.12);
            background: var(--sheet-bg);
            box-shadow: inset 0 1px 1px rgba(255, 255, 255, 0.65), 0 10px 24px rgba(24, 19, 12, 0.18);
            color: var(--fg);
            overflow: hidden;
            pointer-events: auto;
        }

        #it-root[data-theme="dark"] .account-sheet {
            --sheet-bg: #141210;
            --fg: #f2eee5;
            --muted: #b4ac9f;
            --faint: #8b8376;
            --line: rgba(255, 255, 255, 0.12);
            --field: rgba(255, 255, 255, 0.055);
            --field-hover: rgba(255, 255, 255, 0.10);
            --accent: #f1ece2;
            --accent-ink: #15120f;
            border-color: rgba(255, 255, 255, 0.11);
            background: var(--sheet-bg);
            box-shadow: inset 0 1px 1px rgba(255, 255, 255, 0.06), 0 10px 24px rgba(0, 0, 0, 0.42);
        }

        .account-sheet-head {
            flex: 0 0 auto;
            display: flex;
            align-items: center;
            gap: 4px;
            padding: 0 1px 6px;
        }

        .account-sheet-head b {
            flex: 1;
            min-width: 0;
            text-align: center;
            font-size: 11px;
            font-weight: 700;
            letter-spacing: 0.02em;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }

        .account-back svg { transform: rotate(180deg); }

        .account-sheet-body {
            flex: 1;
            min-height: 0;
            display: flex;
            flex-direction: column;
            gap: 7px;
            overflow-y: auto;
            overflow-x: hidden;
            padding: 1px 1px 4px;
            scrollbar-width: thin;
            scrollbar-color: var(--line) transparent;
        }

        .account-sheet-body::-webkit-scrollbar { width: 5px; }
        .account-sheet-body::-webkit-scrollbar-thumb { background: var(--line); border-radius: 4px; }

        .account-sheet-foot {
            flex: 0 0 auto;
            display: flex;
            align-items: center;
            justify-content: space-between;
            flex-wrap: wrap;
            gap: 6px;
            margin-top: 5px;
            padding: 7px 3px 1px;
            border-top: 1px solid var(--line);
            background: var(--sheet-bg);
        }

        .account-sheet-foot[hidden] { display: none; }

        .acct-foot-summary {
            flex: 1 1 92px;
            min-width: 0;
            display: flex;
            flex-direction: column;
            gap: 1px;
        }

        .acct-foot-status {
            font-size: 9.5px;
            font-weight: 750;
            line-height: 1.2;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }

        .acct-foot-sub {
            font-size: 8px;
            font-weight: 600;
            line-height: 1.2;
            color: var(--faint);
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }

        .acct-foot-actions {
            display: flex;
            align-items: center;
            justify-content: flex-end;
            flex-wrap: wrap;
            gap: 4px;
        }

        #it-root .account-sheet-foot .it-primary-btn {
            width: auto;
            flex: 0 0 auto;
            padding: 6px 9px;
            font-size: 9.5px;
            font-weight: 750;
            line-height: 1;
            border-radius: 3px;
        }

        #it-root .account-sheet-foot .it-primary-btn:hover:not(:disabled) { filter: brightness(1.08); }
        #it-root .account-sheet-foot .it-primary-btn.it-secondary:hover:not(:disabled) {
            background: var(--field-hover);
            filter: none;
        }

        #it-root .acct-foot-signout {
            border: 1px solid var(--line);
            border-radius: 3px;
            background: transparent;
            color: var(--muted);
            padding: 6px 9px;
            font-size: 9.5px;
            font-weight: 700;
            line-height: 1;
            cursor: pointer;
        }

        #it-root .acct-foot-signout:hover:not(:disabled) {
            border-color: var(--danger);
            color: var(--danger);
            background: var(--field-hover);
        }

        #it-root .acct-foot-signout:disabled { opacity: 0.45; cursor: default; }

        #it-root .acct-foot-link {
            border: 0;
            border-radius: 2px;
            background: transparent;
            color: var(--muted);
            padding: 5px 2px;
            font-size: 8.5px;
            font-weight: 650;
            line-height: 1.2;
            cursor: pointer;
            text-decoration: underline;
            text-underline-offset: 2px;
        }

        #it-root .acct-foot-link:hover:not(:disabled) { color: var(--fg); background: var(--field-hover); }
        #it-root .acct-foot-link:disabled { opacity: 0.5; cursor: default; }

        .acct-hero {
            display: flex;
            align-items: center;
            gap: 7px;
            padding: 7px 8px;
            border-radius: 3px;
            border: 1px solid var(--line);
            background: var(--field);
        }

        .acct-avatar {
            width: 30px;
            height: 30px;
            flex: 0 0 auto;
            display: grid;
            place-items: center;
            border-radius: 50%;
            color: #fff;
            background: #191610;
            font-size: 10.5px;
            font-weight: 750;
            line-height: 1;
            letter-spacing: 0.01em;
        }

        .acct-avatar svg { width: 14px; height: 14px; }

        #it-root[data-theme="dark"] .acct-avatar {
            color: #0f0d0a;
            background: #f3efe6;
        }

        .acct-id { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
        .acct-name { font-size: 11.5px; font-weight: 700; line-height: 1.25; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .acct-email { font-size: 9.5px; line-height: 1.3; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

        .acct-plan-badge {
            flex: 0 0 auto;
            padding: 2px 5px;
            border-radius: 3px;
            border: 1px solid var(--line);
            background: var(--field);
            color: var(--muted);
            font-size: 7px;
            font-weight: 800;
            line-height: 1;
            letter-spacing: 0.08em;
        }

        .acct-plan-badge.pro {
            border-color: var(--fg);
            background: var(--fg);
            color: var(--sheet-bg);
        }

        .acct-plan-line {
            margin: 0;
            font-size: 9.5px;
            font-weight: 600;
            line-height: 1.35;
            color: var(--muted);
        }

        .acct-stats { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; }

        .acct-stat {
            display: flex;
            flex-direction: column;
            gap: 1px;
            padding: 6px 7px;
            border-radius: 3px;
            border: 1px solid var(--line);
            background: var(--field);
        }

        .acct-stat span { font-size: 7.5px; font-weight: 800; line-height: 1.2; color: var(--faint); text-transform: uppercase; letter-spacing: 0.05em; }
        .acct-stat b { font-size: 10.5px; font-weight: 700; line-height: 1.2; }
        .acct-stat em { font-size: 8.5px; font-weight: 600; line-height: 1.3; font-style: normal; color: var(--faint); }

        .acct-section { display: flex; flex-direction: column; gap: 3px; }
        .acct-section-title {
            padding: 0 2px;
            font-size: 7.5px;
            font-weight: 800;
            line-height: 1.2;
            text-transform: uppercase;
            letter-spacing: 0.055em;
            color: var(--faint);
        }

        .acct-card {
            border: 1px solid var(--line);
            border-radius: 3px;
            background: var(--field);
            overflow: hidden;
        }

        .acct-card-pad { padding: 7px; }
        .acct-card-list { display: flex; flex-direction: column; }
        .acct-card-list .acct-row + .acct-row { border-top: 1px solid var(--line); }

        .acct-menu { display: flex; flex-direction: column; gap: 0; }

        #it-root .acct-row {
            width: 100%;
            display: flex;
            align-items: center;
            gap: 7px;
            min-height: 30px;
            padding: 5px 6px;
            border: 0;
            border-radius: 2px;
            background: transparent;
            color: var(--fg);
            font-size: 10.8px;
            font-weight: 600;
            line-height: 1.3;
            text-align: left;
            cursor: pointer;
        }

        .acct-row:hover { background: var(--field-hover); }

        .acct-row-ico { width: 15px; display: grid; place-items: center; color: var(--muted); flex: 0 0 auto; }
        .acct-row-ico svg { width: 12px; height: 12px; }
        .acct-row-txt { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 0; }
        .acct-row-sub { font-size: 8.8px; font-weight: 500; line-height: 1.3; color: var(--faint); }
        .acct-row-chev { width: 11px; flex: 0 0 auto; color: var(--faint); display: grid; place-items: center; }
        .acct-row-chev svg { width: 10px; height: 10px; }
        .acct-row.danger { color: var(--danger); }
        .acct-row.danger .acct-row-ico { color: var(--danger); }

        .acct-appearance { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
        .acct-field-label { font-size: 9.5px; font-weight: 600; line-height: 1.2; color: var(--fg); }

        .acct-segmented {
            display: flex;
            gap: 2px;
            padding: 2px;
            border: 1px solid var(--line);
            border-radius: 3px;
            background: var(--field);
        }

        #it-root .acct-seg-btn {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 4px;
            border: 1px solid transparent;
            border-radius: 2px;
            background: transparent;
            color: var(--muted);
            padding: 4px 7px;
            font-size: 8.5px;
            font-weight: 650;
            line-height: 1;
            cursor: pointer;
            transition: background 0.14s ease, color 0.14s ease, border-color 0.14s ease;
        }

        #it-root .acct-seg-btn::before {
            content: "";
            width: 5px;
            height: 5px;
            flex: 0 0 auto;
            border-radius: 50%;
            background: currentColor;
            opacity: 0;
        }

        #it-root .acct-seg-btn:hover {
            background: var(--field-hover);
            border-color: var(--line);
            color: var(--fg);
        }

        #it-root .acct-seg-btn:focus-visible {
            outline: 1px solid var(--fg);
            outline-offset: 1px;
        }

        #it-root .acct-seg-btn.active {
            background: var(--fg);
            border-color: var(--fg);
            color: var(--sheet-bg);
            font-weight: 800;
            box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.22);
        }

        #it-root .acct-seg-btn.active::before { opacity: 1; }

        #it-root .acct-seg-btn.active:hover {
            background: var(--fg);
            border-color: var(--fg);
            color: var(--sheet-bg);
            filter: brightness(1.06);
        }

        .acct-segmented-wide { width: 100%; }
        .acct-segmented-wide .acct-seg-btn { flex: 1; padding: 5px 4px; }

        .acct-effects-card { display: flex; flex-direction: column; gap: 6px; }
        .acct-effects-label { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
        .acct-effects-label .acct-row-sub { font-size: 8.2px; }

        .acct-effects-range-row { display: flex; align-items: center; gap: 8px; }
        #it-root .acct-range {
            -webkit-appearance: none;
            appearance: none;
            flex: 1;
            min-width: 0;
            height: 16px;
            margin: 0;
            padding: 0;
            background: transparent;
            cursor: pointer;
        }
        #it-root .acct-range::-webkit-slider-runnable-track {
            height: 3px;
            border-radius: 2px;
            background: var(--line);
        }
        #it-root .acct-range::-webkit-slider-thumb {
            -webkit-appearance: none;
            width: 12px;
            height: 12px;
            margin-top: -4.5px;
            border: 1px solid var(--fg);
            border-radius: 50%;
            background: var(--sheet-bg);
            box-shadow: 0 0 0 2px var(--sheet-bg);
            cursor: pointer;
        }
        #it-root .acct-range::-moz-range-track {
            height: 3px;
            border-radius: 2px;
            background: var(--line);
        }
        #it-root .acct-range::-moz-range-thumb {
            width: 10px;
            height: 10px;
            border: 1px solid var(--fg);
            border-radius: 50%;
            background: var(--sheet-bg);
            cursor: pointer;
        }
        #it-root .acct-range:focus { outline: none; }
        #it-root .acct-range:focus-visible { outline: 1px solid var(--fg); outline-offset: 2px; }
        #it-root .acct-range:disabled { opacity: 0.4; cursor: not-allowed; }

        .acct-range-val {
            flex: 0 0 auto;
            min-width: 34px;
            text-align: right;
            font-size: 9.5px;
            font-weight: 750;
            line-height: 1;
            font-variant-numeric: tabular-nums;
        }

        .acct-preview-card { display: flex; flex-direction: column; gap: 6px; }
        .acct-preview-stage {
            padding: 14px 12px;
            border: 1px solid var(--line);
            border-radius: 3px;
            transition: background 0.16s ease, border-color 0.16s ease;
        }
        .acct-preview-stage.dark { background: #0d1219; border-color: rgba(255, 255, 255, 0.16); }
        .acct-preview-stage.light { background: #eef2f7; border-color: rgba(15, 23, 42, 0.16); }
        .acct-preview-field {
            width: 100%;
            padding: 7px 9px;
            border-radius: 7px;
            font-size: 10px;
            font-weight: 600;
            line-height: 1.2;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }
        .acct-preview-stage.dark .acct-preview-field {
            color: #e7edf6;
            background: #171e28;
            border: 1px solid rgba(255, 255, 255, 0.24);
        }
        .acct-preview-stage.light .acct-preview-field {
            color: #202b3a;
            background: #ffffff;
            border: 1px solid rgba(25, 35, 50, 0.18);
        }
        #it-root .acct-effects-actions { display: flex; gap: 4px; }
        #it-root .acct-effects-actions .it-primary-btn {
            flex: 1;
            padding: 7px 8px;
            font-size: 9.5px;
            border-radius: 3px;
        }

        .acct-setting-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
        .acct-setting-row + .acct-setting-row { margin-top: 6px; }
        .acct-toggle { display: flex; align-items: center; gap: 5px; flex: 0 0 auto; }
        .acct-toggle-state { font-size: 8.5px; font-weight: 700; line-height: 1; color: var(--muted); }

        #it-root .acct-switch {
            position: relative;
            width: 26px;
            height: 15px;
            padding: 0;
            border: 1px solid var(--line);
            border-radius: 8px;
            background: var(--field);
            cursor: pointer;
        }

        .acct-switch-knob {
            position: absolute;
            top: 2px;
            left: 2px;
            width: 9px;
            height: 9px;
            border-radius: 50%;
            background: var(--muted);
            transition: left 120ms ease, background 120ms ease;
        }

        #it-root .acct-switch.on { background: var(--fg); border-color: var(--fg); }
        .acct-switch.on .acct-switch-knob { left: 13px; background: var(--sheet-bg); }

        #it-root .acct-switch:hover:not(:disabled) {
            border-color: var(--faint);
            background: var(--field-hover);
        }

        #it-root .acct-switch.on:hover:not(:disabled) {
            border-color: var(--fg);
            background: var(--fg);
            filter: brightness(1.08);
        }

        #it-root .acct-switch:disabled { opacity: 0.4; cursor: not-allowed; }

        .acct-minute-controls { display: flex; align-items: center; gap: 4px; flex: 0 0 auto; }

        #it-root .acct-number {
            width: 42px;
            padding: 3px 4px;
            border: 1px solid var(--line);
            border-radius: 3px;
            background: var(--field);
            color: var(--fg);
            font-size: 9.5px;
            font-weight: 650;
            line-height: 1.2;
            text-align: right;
        }

        #it-root .acct-number:hover:not(:disabled) { border-color: var(--faint); }
        #it-root .acct-number:focus { outline: none; border-color: var(--fg); }
        #it-root .acct-number:disabled { opacity: 0.45; cursor: not-allowed; }
        .acct-minute-unit { font-size: 8.5px; font-weight: 600; line-height: 1; color: var(--faint); }

        #it-root .acct-save-btn {
            border: 1px solid var(--line);
            border-radius: 3px;
            background: var(--fg);
            color: var(--sheet-bg);
            padding: 4px 7px;
            font-size: 8.5px;
            font-weight: 700;
            line-height: 1;
            cursor: pointer;
        }

        #it-root .acct-save-btn:hover:not(:disabled) { filter: brightness(1.08); }
        #it-root .acct-save-btn:disabled { opacity: 0.4; cursor: not-allowed; }
        .acct-hint { margin: 6px 0 0; font-size: 8.5px; font-weight: 500; line-height: 1.4; color: var(--faint); }

        .acct-placeholder {
            margin: 0;
            font-size: 9.5px;
            font-weight: 500;
            line-height: 1.45;
            color: var(--muted);
        }

        .acct-plans { display: flex; flex-direction: column; gap: 6px; }

        .acct-plan-summary { display: flex; flex-direction: column; gap: 6px; }

        .acct-plan-mini-grid {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 4px;
        }

        .acct-plan-mini {
            display: flex;
            flex-direction: column;
            gap: 1px;
            min-width: 0;
            padding: 6px 7px;
            border: 1px solid var(--line);
            border-radius: 3px;
            background: var(--sheet-bg);
        }

        .acct-plan-mini.current {
            border-color: var(--fg);
            background: var(--field-hover);
            box-shadow: inset 0 0 0 1px var(--fg);
        }

        .acct-plan-mini-name {
            font-size: 8px;
            font-weight: 800;
            line-height: 1.2;
            letter-spacing: 0.06em;
            text-transform: uppercase;
            color: var(--faint);
        }

        .acct-plan-mini.current .acct-plan-mini-name { color: var(--fg); }
        .acct-plan-mini-price { font-size: 12px; font-weight: 750; line-height: 1.2; }
        .acct-plan-mini-price small { font-size: 8px; font-weight: 600; color: var(--faint); }

        .acct-plan-mini-note {
            font-size: 8.2px;
            font-weight: 600;
            line-height: 1.3;
            color: var(--muted);
        }

        .acct-plan-mini.current .acct-plan-mini-note { color: var(--fg); font-weight: 700; }

        .acct-plan-summary-actions { display: flex; gap: 4px; }
        #it-root .acct-plan-summary-actions .it-primary-btn {
            flex: 1;
            padding: 7px 8px;
            font-size: 9.5px;
            border-radius: 3px;
        }

        .acct-plan {
            display: flex;
            flex-direction: column;
            gap: 5px;
            padding: 7px;
            border-radius: 3px;
            border: 1px solid var(--line);
            background: var(--field);
        }

        .acct-plan.pro { border-color: rgba(25, 22, 16, 0.30); }
        #it-root[data-theme="dark"] .acct-plan.pro { border-color: rgba(255, 255, 255, 0.26); }

        .acct-plan-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
        .acct-plan-head h4 { margin: 0; font-size: 11.5px; font-weight: 750; line-height: 1.2; }
        .acct-price { font-size: 12px; font-weight: 750; line-height: 1.2; white-space: nowrap; }
        .acct-price small { font-size: 8.5px; font-weight: 600; line-height: 1; color: var(--faint); }

        .acct-features { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; }
        .acct-features li { display: flex; align-items: baseline; gap: 5px; font-size: 9.6px; font-weight: 500; line-height: 1.4; color: var(--muted); }
        .acct-features li::before { content: "•"; color: var(--faint); flex: 0 0 auto; }

        #it-root .account-sheet .it-primary-btn {
            background: var(--fg);
            color: var(--sheet-bg);
            border-radius: 3px;
            font-size: 11px;
            font-weight: 700;
            box-shadow: none;
        }

        #it-root .account-sheet .it-primary-btn.it-secondary {
            background: var(--field);
            color: var(--fg);
            border: 1px solid var(--line);
            box-shadow: none;
        }

        #it-root .account-sheet .it-linkbtn {
            font-size: 10px;
            font-weight: 650;
        }

        #it-root[data-theme="dark"] .account-sheet .it-primary-btn:not(.it-secondary) {
            background: var(--fg);
            color: var(--sheet-bg);
            box-shadow: none;
        }

        #it-root[data-theme="dark"] .account-sheet .it-primary-btn.it-secondary {
            border-color: var(--line);
            box-shadow: none;
        }

        #it-root .acct-plan .it-primary-btn { padding: 8px 10px; font-size: 10.5px; border-radius: 3px; }
        #it-root .acct-plan .it-primary-btn:hover:not(:disabled),
        #it-root .acct-plan-summary .it-primary-btn:hover:not(:disabled) { filter: brightness(1.08); }
        #it-root .acct-plan .it-primary-btn.it-secondary:hover:not(:disabled),
        #it-root .acct-plan-summary .it-primary-btn.it-secondary:hover:not(:disabled) {
            background: var(--field-hover);
            filter: none;
        }

        .acct-checkout {
            display: flex;
            flex-direction: column;
            gap: 3px;
            padding: 7px 8px;
            border-radius: 3px;
            border: 1px solid var(--line);
            background: var(--field);
        }

        .acct-checkout b { font-size: 10px; font-weight: 700; line-height: 1.3; }
        .acct-checkout span { font-size: 9px; font-weight: 500; line-height: 1.35; color: var(--muted); overflow-wrap: anywhere; }
        #it-root .acct-checkout .it-primary-btn { padding: 7px 9px; font-size: 10px; border-radius: 3px; margin-top: 2px; }

        .acct-status { font-size: 10px; font-weight: 650; line-height: 1.45; }
        .acct-status.error { color: var(--danger); }
        .acct-status.success { color: var(--success); }

        .acct-note { margin: 0; font-size: 9.8px; font-weight: 500; line-height: 1.5; color: var(--muted); }
        .acct-note strong { color: var(--fg); }

        .acct-actions { display: flex; flex-direction: column; gap: 5px; }
        #it-root .acct-actions .it-primary-btn { padding: 9px 11px; font-size: 10.5px; }
        #it-root .acct-actions .it-linkbtn { text-align: center; align-self: center; }

        .acct-about { display: flex; flex-direction: column; align-items: center; gap: 5px; padding: 8px 4px 2px; text-align: center; }
        .acct-about .acct-avatar { width: 40px; height: 40px; border-radius: 3px; }
        .acct-about h4 { margin: 0; font-size: 12.5px; font-weight: 750; line-height: 1.2; }
        .acct-about p { margin: 0; }

        /* ---------- pills ---------- */
        .t-pills {
            display: flex;
            gap: 3px;
            overflow-x: auto;
            scrollbar-width: none;
            padding: 1px 2px 9px;
            flex: 0 0 auto;
        }

        .t-pills::-webkit-scrollbar { display: none; }

        .pill {
            flex: 0 0 auto;
            height: 29px;
            padding: 0 8px;
            border-radius: 999px;
            display: inline-flex;
            align-items: center;
            gap: 4px;
            font: 600 11px/1 inherit;
            color: var(--muted);
            cursor: pointer;
            border: 1px solid transparent;
            background: transparent;
            transition: background 0.16s ease, color 0.16s ease, border-color 0.16s ease;
            white-space: nowrap;
        }

        .pill:hover { background: var(--field); color: var(--fg); }

        .pill.active {
            color: var(--fg);
            border-color: rgba(255, 255, 255, 0.7);
            background: rgba(255, 255, 255, 0.46);
            box-shadow: inset 0 1px 1px rgba(255, 255, 255, 0.9), 0 4px 12px rgba(10, 18, 32, 0.10);
        }

        #it-root[data-theme="dark"] .pill.active {
            border-color: rgba(255, 255, 255, 0.2);
            background: rgba(255, 255, 255, 0.14);
            box-shadow: inset 0 1px 1px rgba(255, 255, 255, 0.18), 0 4px 12px rgba(0, 0, 0, 0.2);
        }

        .pill b { font-weight: 600; font-size: 9.5px; color: var(--faint); }
        .pill.active b { color: var(--muted); }

        /* ---------- vault chrome + list ---------- */
        .vault-chrome { display: flex; flex-direction: column; flex: 1; min-height: 0; }

        .t-list {
            flex: 1;
            min-height: 0;
            overflow-y: auto;
            overflow-x: hidden;
            padding: 2px 0 6px;
            scrollbar-width: thin;
            scrollbar-color: rgba(15, 23, 42, 0.18) transparent;
        }

        #it-root[data-theme="dark"] .t-list { scrollbar-color: rgba(255, 255, 255, 0.18) transparent; }

        .t-list::-webkit-scrollbar { width: 6px; }
        .t-list::-webkit-scrollbar-thumb { background: rgba(15, 23, 42, 0.16); border-radius: 10px; }
        #it-root[data-theme="dark"] .t-list::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.16); }

        .it-empty {
            margin: auto;
            text-align: center;
            color: var(--faint);
            font-size: 12px;
            line-height: 1.65;
            padding: 30px 10px;
        }

        .it-empty strong { color: var(--fg); display: block; font-size: 13.5px; margin-bottom: 5px; }

        .r {
            display: flex;
            align-items: center;
            gap: 9px;
            height: 42px;
            padding: 0 8px 0 7px;
            border-radius: 12px;
            cursor: grab;
            user-select: none;
            transition: background 0.14s ease;
            position: relative;
        }

        .r:hover { background: var(--row-hover); }
        .r:active { cursor: grabbing; }
        .r.pinned { background: var(--row-pin); }
        .r.pinned:hover { background: var(--field-hover); }
        .r.locked { opacity: 0.5; }
        .r.locked:hover { background: transparent; }

        .r-ico {
            width: 28px;
            height: 28px;
            flex: 0 0 auto;
            display: grid;
            place-items: center;
            border-radius: 9px;
            background: rgba(255, 255, 255, 0.28);
            border: 1px solid rgba(255, 255, 255, 0.38);
            box-shadow: inset 0 1px 1px rgba(255, 255, 255, 0.55);
        }

        .r-ico svg { width: 15px; height: 15px; }

        .r-ico[data-tone="slate"] { color: #4e5f75; background: rgba(100, 116, 139, 0.15); border-color: rgba(100, 116, 139, 0.20); }
        .r-ico[data-tone="violet"] { color: #7c3aed; background: rgba(124, 58, 237, 0.14); border-color: rgba(124, 58, 237, 0.16); }
        .r-ico[data-tone="amber"] { color: #b45309; background: rgba(245, 158, 11, 0.18); border-color: rgba(245, 158, 11, 0.2); }
        .r-ico[data-tone="orange"] { color: #c2410c; background: rgba(249, 115, 22, 0.15); border-color: rgba(249, 115, 22, 0.18); }
        .r-ico[data-tone="pink"] { color: #db2777; background: rgba(236, 72, 153, 0.14); border-color: rgba(236, 72, 153, 0.16); }
        .r-ico[data-tone="teal"] { color: #0f766e; background: rgba(20, 184, 166, 0.14); border-color: rgba(20, 184, 166, 0.16); }
        .r-ico[data-tone="rose"] { color: #e11d48; background: rgba(225, 29, 72, 0.12); border-color: rgba(225, 29, 72, 0.15); }
        .r-ico[data-tone="green"] { color: #15803d; background: rgba(22, 163, 74, 0.14); border-color: rgba(22, 163, 74, 0.16); }

        #it-root[data-theme="dark"] .r-ico { border-color: rgba(255, 255, 255, 0.10); box-shadow: inset 0 1px 1px rgba(255, 255, 255, 0.10); }
        #it-root[data-theme="dark"] .r-ico[data-tone="slate"] { background: rgba(148, 163, 184, 0.20); color: #cbd5e1; }
        #it-root[data-theme="dark"] .r-ico[data-tone="violet"] { background: rgba(124, 58, 237, 0.24); }
        #it-root[data-theme="dark"] .r-ico[data-tone="amber"] { background: rgba(245, 158, 11, 0.22); color: #fbbf24; }
        #it-root[data-theme="dark"] .r-ico[data-tone="orange"] { background: rgba(249, 115, 22, 0.22); color: #fb923c; }
        #it-root[data-theme="dark"] .r-ico[data-tone="pink"] { background: rgba(236, 72, 153, 0.22); color: #f472b6; }
        #it-root[data-theme="dark"] .r-ico[data-tone="teal"] { background: rgba(20, 184, 166, 0.22); color: #2dd4bf; }
        #it-root[data-theme="dark"] .r-ico[data-tone="rose"] { background: rgba(225, 29, 72, 0.22); color: #fb7185; }
        #it-root[data-theme="dark"] .r-ico[data-tone="green"] { background: rgba(22, 163, 74, 0.22); color: #4ade80; }

        .r-main { min-width: 0; flex: 1; display: flex; flex-direction: column; }

        .r-top { display: flex; align-items: baseline; gap: 6px; min-width: 0; }

        .r-label {
            font-size: 12.7px;
            font-weight: 600;
            letter-spacing: -0.005em;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }

        .r-tag {
            font-size: 9px;
            font-weight: 650;
            letter-spacing: 0.04em;
            text-transform: uppercase;
            color: var(--faint);
            flex: 0 0 auto;
        }

        .r-val {
            margin-top: 2px;
            font-size: 10.8px;
            color: var(--faint);
            letter-spacing: 0.03em;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }

        .r-val.masked { letter-spacing: 0.18em; }

        .r-pin {
            flex: 0 0 auto;
            display: grid;
            place-items: center;
            color: var(--star);
            filter: drop-shadow(0 1px 2px rgba(245, 158, 11, 0.3));
        }

        .r-acts { display: flex; gap: 0; flex: 0 0 auto; opacity: 0; transition: opacity 0.14s ease; }
        .r:hover .r-acts, .r:focus-within .r-acts { opacity: 1; }

        /* Touch devices have no hover, so keep the row actions visible. */
        @media (hover: none) {
            .r-acts { opacity: 1; }
        }

        .r-acts button {
            width: 22px;
            height: 24px;
            border: 0;
            border-radius: 7px;
            background: transparent;
            color: var(--faint);
            cursor: pointer;
            display: grid;
            place-items: center;
            padding: 0;
        }

        .r-acts button:hover { background: var(--field-hover); color: var(--fg); }

        /* Dark vault rows: keep labels, values, tags and actions readable. */
        #it-root[data-theme="dark"] .r-label { color: #ffffff; }
        #it-root[data-theme="dark"] .r-val { color: rgba(255, 255, 255, 0.92); }
        #it-root[data-theme="dark"] .r-tag { color: rgba(255, 255, 255, 0.72); }
        #it-root[data-theme="dark"] .r-acts button { color: rgba(255, 255, 255, 0.88); }
        #it-root[data-theme="dark"] .r-acts button:hover { color: #ffffff; background: rgba(255, 255, 255, 0.18); }
        #it-root[data-theme="dark"] .r-acts button:active { background: rgba(255, 255, 255, 0.24); }
        #it-root[data-theme="dark"] .r-acts button:disabled { color: rgba(255, 255, 255, 0.36); background: transparent; cursor: default; }

        /* ---------- footer ---------- */
        .it-footer {
            flex: 0 0 auto;
            min-height: 74px;
            padding-top: 8px;
            border-top: 1px solid var(--line);
            display: flex;
            flex-direction: column;
        }

        .new-btn {
            height: 32px;
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 6px;
            border: 1px solid rgba(255, 255, 255, 0.55);
            border-radius: 11px;
            background: var(--field);
            color: var(--fg);
            font: 650 12px/1 inherit;
            cursor: pointer;
            box-shadow: inset 0 1px 1px rgba(255, 255, 255, 0.55);
            transition: background 0.15s ease;
        }

        .new-btn:hover { background: var(--field-hover); }

        .new-btn svg { width: 13px; height: 13px; }

        #it-root[data-theme="dark"] .new-btn {
            border-color: rgba(255, 255, 255, 0.14);
            box-shadow: inset 0 1px 1px rgba(255, 255, 255, 0.1);
        }

        /* ---------- auth / editor ---------- */
        .it-auth {
            display: none;
            flex: 1;
            min-height: 0;
            overflow-y: auto;
            flex-direction: column;
            gap: 13px;
            padding: 12px 6px 4px;
        }

        .it-auth.active { display: flex; }

        .it-auth-icon {
            width: 54px;
            height: 54px;
            margin: 18px auto 2px;
            display: grid;
            place-items: center;
            border-radius: 17px;
            background: var(--icon-bg);
            border: 1px solid rgba(255, 255, 255, 0.55);
            box-shadow: inset 0 1px 1px rgba(255, 255, 255, 0.65), 0 10px 24px rgba(10, 18, 32, 0.10);
            color: var(--accent);
        }

        #it-root[data-theme="dark"] .it-auth-icon {
            border-color: rgba(255, 255, 255, 0.14);
            box-shadow: inset 0 1px 1px rgba(255, 255, 255, 0.12), 0 10px 24px rgba(0, 0, 0, 0.24);
        }

        .it-auth-icon svg { width: 26px; height: 26px; }

        .it-auth h2 {
            margin: 0;
            font-size: 19px;
            font-weight: 750;
            letter-spacing: -0.02em;
            text-align: center;
        }

        .it-sub {
            margin: 0;
            text-align: center;
            color: var(--muted);
            font-size: 12px;
            line-height: 1.55;
        }

        .it-auth-error {
            min-height: 16px;
            color: var(--danger);
            font-size: 11.5px;
            font-weight: 600;
            line-height: 1.4;
        }

        .it-auth-note {
            color: var(--muted);
            font-size: 10.5px;
            line-height: 1.5;
            text-align: center;
            margin: 2px 0 0;
            opacity: 0.9;
        }

        .it-editor {
            display: none;
            flex: 1;
            min-height: 0;
            overflow-y: auto;
            flex-direction: column;
            gap: 15px;
            padding: 12px 6px 4px;
        }

        .it-editor.active { display: flex; }

        /* Scroll stays functional, but the native bar is not painted over the
           glass. Short trays and very tall forms still scroll by wheel, keys
           and trackpad. */
        .it-auth,
        .it-editor,
        .it-modal-card {
            scrollbar-width: none;
            -ms-overflow-style: none;
        }

        .it-auth::-webkit-scrollbar,
        .it-editor::-webkit-scrollbar,
        .it-modal-card::-webkit-scrollbar {
            width: 0;
            height: 0;
        }

        .it-input-group { display: flex; flex-direction: column; gap: 7px; }

        .it-input-group label {
            font-size: 10px;
            font-weight: 800;
            color: var(--muted);
            text-transform: uppercase;
            letter-spacing: 0.06em;
        }

        .it-pairs { display: flex; flex-direction: column; gap: 14px; }

        .it-pair {
            display: flex;
            flex-direction: column;
            gap: 12px;
            padding-top: 14px;
            border-top: 1px dashed var(--line);
        }

        .it-pair:first-child { padding-top: 0; border-top: 0; }

        .pair-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }

        .pair-rm {
            width: 20px;
            height: 20px;
            display: grid;
            place-items: center;
            border: 0;
            border-radius: 6px;
            background: transparent;
            color: var(--faint);
            padding: 0;
            cursor: pointer;
            font: 600 12px/1 inherit;
        }

        .pair-rm:hover { background: var(--field-hover); color: var(--fg); }
        .pair-rm.it-hidden, .pair-rm[hidden] { display: none; }

        .add-field {
            height: 34px;
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 6px;
            border: 1px dashed rgba(120, 134, 150, 0.55);
            border-radius: 11px;
            background: transparent;
            color: var(--muted);
            font: 600 11.5px/1 inherit;
            cursor: pointer;
            transition: background 0.15s ease, color 0.15s ease;
        }

        .add-field svg { width: 13px; height: 13px; }
        .add-field:hover { background: var(--field); color: var(--fg); }

        .it-input {
            width: 100%;
            background: var(--field);
            border: 1px solid rgba(255, 255, 255, 0.42);
            color: var(--fg);
            padding: 11px 13px;
            border-radius: 12px;
            font-size: 13px;
            outline: none;
            box-shadow: inset 0 1px 1px rgba(255, 255, 255, 0.42);
            transition: background 0.16s ease, border-color 0.16s ease, box-shadow 0.16s ease;
        }

        #it-root[data-theme="dark"] .it-input {
            border-color: rgba(255, 255, 255, 0.14);
            box-shadow: inset 0 1px 1px rgba(255, 255, 255, 0.08);
        }

        #it-root:not([data-theme="dark"]) .it-input,
        #it-root:not([data-theme="dark"]) .it-file-row {
            background: rgba(255, 255, 255, 0.55);
            border-color: rgba(15, 23, 42, 0.12);
            box-shadow: inset 0 1px 1px rgba(255, 255, 255, 0.7);
        }

        .it-input::placeholder { color: var(--faint); }

        .it-input:focus {
            border-color: rgba(91, 107, 128, 0.7);
            box-shadow: 0 0 0 4px rgba(91, 107, 128, 0.16);
        }

        textarea.it-input { resize: vertical; min-height: 82px; }

        select.it-input {
            appearance: none;
            -webkit-appearance: none;
            background-image: linear-gradient(45deg, transparent 50%, var(--faint) 50%), linear-gradient(135deg, var(--faint) 50%, transparent 50%);
            background-position: calc(100% - 15px) 52%, calc(100% - 11px) 52%;
            background-size: 4px 4px, 4px 4px;
            background-repeat: no-repeat;
            padding-right: 30px;
        }

        select.it-input option { background: #111827; color: #fff; }

        .it-hint { font-size: 10px; color: var(--muted); opacity: 0.9; line-height: 1.45; }

        .it-creds-fields { display: none; flex-direction: column; gap: 15px; }
        .it-creds-fields.active { display: flex; }

        .it-file-row {
            display: flex;
            align-items: center;
            gap: 8px;
            background: var(--field);
            border: 1px solid rgba(255, 255, 255, 0.42);
            border-radius: 12px;
            padding: 8px 10px;
        }

        #it-root[data-theme="dark"] .it-file-row { border-color: rgba(255, 255, 255, 0.14); }

        .it-file-btn {
            border: 1px solid rgba(255, 255, 255, 0.5);
            background: rgba(255, 255, 255, 0.28);
            color: var(--fg);
            border-radius: 9px;
            padding: 7px 10px;
            font-size: 11px;
            font-weight: 700;
            cursor: pointer;
            flex: 0 0 auto;
        }

        .it-file-btn:hover { background: var(--field-hover); }

        .it-file-name {
            flex: 1;
            min-width: 0;
            font-size: 11px;
            color: var(--muted);
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }

        .it-file-remove {
            border: 0;
            background: transparent;
            color: var(--muted);
            cursor: pointer;
            font-size: 13px;
            padding: 4px 5px;
            border-radius: 8px;
            flex: 0 0 auto;
        }

        .it-file-remove:hover { color: var(--danger); background: var(--field); }

        .it-btn-row { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 2px; }

        .it-toggle {
            display: flex;
            align-items: center;
            gap: 10px;
            font-size: 12.5px;
            font-weight: 600;
            color: var(--fg);
            cursor: pointer;
            user-select: none;
            padding: 2px;
        }

        .it-toggle input {
            position: absolute;
            width: 0;
            height: 0;
            opacity: 0;
            pointer-events: none;
        }

        .it-toggle-track {
            position: relative;
            flex: 0 0 auto;
            width: 34px;
            height: 20px;
            border-radius: 999px;
            background: var(--field);
            border: 1px solid var(--line);
            transition: background 0.18s ease, border-color 0.18s ease;
        }

        .it-toggle-track::after {
            content: "";
            position: absolute;
            top: 2px;
            left: 2px;
            width: 14px;
            height: 14px;
            border-radius: 50%;
            background: #fff;
            box-shadow: 0 1px 3px rgba(0, 0, 0, 0.28);
            transition: transform 0.18s ease;
        }

        .it-toggle input:checked + .it-toggle-track {
            background: var(--accent);
            border-color: transparent;
        }

        .it-toggle input:checked + .it-toggle-track::after { transform: translateX(14px); }

        .it-toggle input:focus-visible + .it-toggle-track {
            outline: 2px solid var(--accent);
            outline-offset: 2px;
        }

        .it-primary-btn {
            background: linear-gradient(180deg, #74849a, #5b6b80);
            color: var(--accent-ink);
            border: 0;
            padding: 12px 16px;
            border-radius: 12px;
            font-size: 13px;
            font-weight: 700;
            cursor: pointer;
            width: 100%;
            box-shadow: 0 10px 24px rgba(120, 135, 155, 0.30), inset 0 1px 0 rgba(255, 255, 255, 0.4);
            transition: filter 0.16s ease, transform 0.16s ease, opacity 0.16s ease;
        }

        .it-primary-btn:hover:not(:disabled) { filter: brightness(1.06); }
        .it-primary-btn:disabled { opacity: 0.55; cursor: default; }

        .it-primary-btn.it-secondary {
            background: var(--field);
            color: var(--fg);
            border: 1px solid rgba(255, 255, 255, 0.46);
            box-shadow: inset 0 1px 1px rgba(255, 255, 255, 0.5);
        }

        #it-root[data-theme="dark"] .it-primary-btn.it-secondary {
            border-color: rgba(255, 255, 255, 0.14);
            box-shadow: inset 0 1px 1px rgba(255, 255, 255, 0.1);
        }

        #it-root[data-theme="dark"] .it-primary-btn:not(.it-secondary) {
            background: linear-gradient(180deg, #b7c4d4, #a3b2c4);
            color: #10151d;
            box-shadow: 0 10px 24px rgba(0, 0, 0, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.5);
        }

        .it-linkbtn {
            border: 0;
            background: transparent;
            color: var(--accent);
            font-size: 11px;
            font-weight: 650;
            cursor: pointer;
            padding: 4px 2px;
            text-align: left;
        }

        .it-linkbtn:hover { text-decoration: underline; }

        /* ---------- handle ---------- */
        .handle {
            position: fixed;
            top: 50%;
            right: 14px;
            transform: translateY(-50%);
            z-index: 55;
            width: 34px;
            height: 92px;
            border-radius: 17px;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            gap: 5px;
            color: var(--fg);
            cursor: pointer;
            pointer-events: auto;
            appearance: none;
            -webkit-appearance: none;
            border: 0;
            padding: 0;
            background: transparent;
            transition: transform 0.28s ease, opacity 0.2s ease;
        }

        .handle .h-ico { display: grid; place-items: center; }
        .handle .h-ico svg { width: 17px; height: 17px; }

        .handle .h-txt {
            writing-mode: vertical-rl;
            font: 650 9px/1 inherit;
            letter-spacing: 0.14em;
            color: var(--muted);
        }

        .handle:hover { transform: translateY(-50%) translateX(-2px); }

        .handle.hidden {
            opacity: 0;
            pointer-events: none;
            transform: translateY(-50%) translateX(22px);
        }

        /* ---------- drag ghost ---------- */
        #it-root.it-dragging #it-tray { opacity: 0.78; }

        .ghost {
            position: fixed;
            left: 0;
            top: 0;
            z-index: 200;
            width: 216px;
            height: 46px;
            border-radius: 23px;
            display: none;
            align-items: center;
            gap: 9px;
            padding: 0 14px 0 10px;
            color: var(--fg);
            pointer-events: none;
            will-change: left, top;
        }

        .ghost.show { display: flex; }
        .ghost .r-ico { width: 28px; height: 28px; }
        .ghost .g-label { font: 650 12.5px/1 inherit; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 118px; }
        .ghost .g-val { margin-left: auto; font: 10px/1 inherit; color: var(--faint); letter-spacing: 0.14em; white-space: nowrap; }

        /* ---------- modal ---------- */
        .it-modal {
            position: fixed;
            inset: 0;
            z-index: 2147483647;
            background: rgba(6, 10, 18, 0.38);
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 20px;
            pointer-events: auto;
        }

        .it-modal-card {
            width: min(330px, calc(100vw - 40px));
            max-height: calc(100vh - 32px);
            max-height: calc(100dvh - 32px);
            overflow-y: auto;
            background: transparent;
            border-radius: 24px;
            padding: 20px;
            display: flex;
            flex-direction: column;
            gap: 12px;
        }

        .it-modal-card h3 { margin: 0; font-size: 16px; font-weight: 750; letter-spacing: -0.01em; }
        .it-modal-card p { margin: 0; color: var(--muted); font-size: 12px; line-height: 1.5; }
        .it-modal-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 4px; }

        /* ---------- toast ---------- */
        .it-toast {
            position: fixed;
            left: 50%;
            bottom: 28px;
            transform: translateX(-50%) translateY(10px);
            max-width: min(340px, calc(100vw - 40px));
            padding: 11px 16px;
            border-radius: 100px;
            background: rgba(10, 12, 18, 0.92);
            border: 1px solid rgba(255, 255, 255, 0.14);
            box-shadow: 0 18px 50px rgba(0, 0, 0, 0.55);
            color: #fff;
            font-size: 12px;
            font-weight: 650;
            text-align: center;
            z-index: 2147483647;
            pointer-events: none;
            opacity: 0;
            transition: opacity 0.2s ease, transform 0.2s ease;
        }

        .it-toast.show { opacity: 1; transform: translateX(-50%) translateY(0); }
        .it-toast.error { border-color: rgba(248, 113, 113, 0.5); color: #fecaca; }
        .it-toast.success { border-color: rgba(74, 222, 128, 0.4); color: #dcfce7; }

        /* ---------- responsive ---------- */
        /* Below 620 px the free-floating tray would cover most of the page, so
           it docks to the bottom with side margins. Geometry is restored when
           the viewport widens again. */
        .tray.it-compact {
            top: auto;
            bottom: 12px;
            left: 12px;
            right: 12px;
            width: auto;
            height: 560px;
            height: min(560px, calc(100dvh - 24px));
            max-height: calc(100vh - 24px);
            max-height: calc(100dvh - 24px);
        }

        .tray.it-compact .rz { display: none; }

        @media (max-width: 1100px) {
            .tray { width: 300px; top: 10px; bottom: 10px; right: 10px; border-radius: 26px; }
            .handle { right: 10px; }
            .ghost { width: 200px; }
            .ghost .g-label { max-width: 104px; }
        }

        @media (max-width: 520px) {
            .tray { width: calc(100vw - 20px); }
        }

        @media (max-width: 380px) {
            .tray.it-compact .t-title { display: none; }
        }
    `;

    const HTML_TEMPLATE = `
        <div id="it-root" data-theme="light">
            <span id="it-scheme-probe" aria-hidden="true"></span>
            <button id="it-pill" class="handle hidden" type="button" title="Open Infotray (Alt+I)" aria-label="Open Infotray">
                <span class="h-ico" data-ico="shield"></span>
                <span class="h-txt">INFO</span>
            </button>

            <aside id="it-tray" class="tray closed" tabindex="-1" aria-label="Infotray vault">
                <span class="rz rz-n" aria-hidden="true"></span>
                <span class="rz rz-s" aria-hidden="true"></span>
                <span class="rz rz-e" aria-hidden="true"></span>
                <span class="rz rz-w" aria-hidden="true"></span>
                <span class="rz rz-nw" aria-hidden="true"></span>
                <span class="rz rz-ne" aria-hidden="true"></span>
                <span class="rz rz-sw" aria-hidden="true"></span>
                <span class="rz rz-se" aria-hidden="true"></span>
                <div class="t-head" id="it-drag-header">
                    <div class="t-logo" id="it-logo" data-ico="shield" aria-hidden="true"></div>
                    <div class="t-title">
                        <b>Infotray</b>
                    </div>
                    <div class="t-actions">
                        <button type="button" class="icon-btn" id="it-theme" title="Toggle light / dark" aria-label="Toggle theme"></button>
                        <button type="button" class="profile-btn" id="it-profile-btn" title="Profiles" aria-label="Profiles" data-ico="profiles"></button>
                        <button type="button" class="icon-btn" id="it-undo" title="Undo last action" aria-label="Undo last action" data-ico="undo" disabled></button>
                        <button type="button" class="icon-btn refresh-mini" id="it-refresh" title="Refresh vault" aria-label="Refresh vault" data-ico="refresh" disabled></button>
                        <button type="button" class="lock-mini" id="it-lock" title="Lock vault" aria-label="Lock vault" data-ico="lock"></button>
                        <button type="button" class="account-btn" id="it-account-btn" title="Account — Guest" aria-label="Account — Guest" aria-expanded="false" data-plan="guest">
                            <span class="account-btn-face" id="it-account-face" data-ico="account" aria-hidden="true"></span>
                        </button>
                        <button type="button" class="icon-btn" id="it-minimize" title="Close" aria-label="Close" data-ico="x"></button>
                    </div>
                </div>

                <div id="it-auth-view" class="it-auth">
                    <div class="it-auth-icon" id="it-auth-icon" data-ico="lock"></div>
                    <h2 id="it-auth-title">Unlock vault</h2>
                    <p class="it-sub" id="it-auth-sub"></p>
                    <div class="it-input-group">
                        <label for="it-auth-pass">Master password</label>
                        <input type="password" id="it-auth-pass" class="it-input" autocomplete="current-password" spellcheck="false" />
                    </div>
                    <div class="it-input-group" id="it-auth-confirm-group" hidden>
                        <label for="it-auth-confirm">Confirm password</label>
                        <input type="password" id="it-auth-confirm" class="it-input" autocomplete="new-password" spellcheck="false" />
                    </div>
                    <div class="it-auth-error" id="it-auth-error" role="alert"></div>
                    <button type="button" class="it-primary-btn" id="it-auth-submit">Unlock</button>
                    <button type="button" class="it-linkbtn" id="it-auth-import">Import encrypted backup…</button>
                    <p class="it-auth-note" id="it-auth-note">AES-GCM via WebCrypto. Your master password is never stored. The vault stays unlocked until you lock it or close the browser.</p>
                </div>

                <div id="it-vault-chrome" class="vault-chrome">
                    <div class="t-pills" id="it-tabs-container"></div>
                    <div id="it-vault-view" class="t-list"></div>

                    <div class="it-footer" id="it-footer">
                        <button type="button" class="new-btn" id="it-add-new-btn"><span data-ico="plus" aria-hidden="true"></span>New field</button>
                    </div>
                </div>

                <div id="it-editor-view" class="it-editor">
                    <div id="it-pairs" class="it-pairs"></div>

                    <button type="button" class="add-field" id="it-add-field"><span data-ico="plus" aria-hidden="true"></span>Add field</button>

                    <div class="it-auth-error" id="it-editor-error" role="alert"></div>

                    <div class="it-btn-row">
                        <button type="button" class="it-primary-btn it-secondary" id="it-cancel-btn">Cancel</button>
                        <button type="button" class="it-primary-btn" id="it-submit-btn">Save field</button>
                    </div>
                </div>

                <section id="it-account-sheet" class="account-sheet" tabindex="-1" hidden aria-label="Account">
                    <div class="account-sheet-head">
                        <button type="button" class="icon-btn account-back" id="it-account-back" title="Back" aria-label="Back" data-ico="chevron" hidden></button>
                        <b id="it-account-title">Account</b>
                        <button type="button" class="icon-btn" id="it-account-close" title="Close account" aria-label="Close account" data-ico="x"></button>
                    </div>
                    <div class="account-sheet-body" id="it-account-body"></div>
                    <div class="account-sheet-foot" id="it-account-foot" hidden></div>
                </section>

                <section id="it-profile-menu" class="menu" tabindex="-1" hidden aria-label="Profiles">
                    <div class="menu-head">
                        <b>Profiles</b>
                        <button type="button" class="icon-btn" id="it-profile-close" title="Close profiles" aria-label="Close profiles" data-ico="x"></button>
                    </div>
                    <div class="menu-body" id="it-profile-menu-body"></div>
                </section>
            </aside>

            <div id="it-ghost" class="ghost" aria-hidden="true">
                <span class="r-ico" id="it-ghost-ico" data-tone="slate"></span>
                <span class="g-label" id="it-ghost-label">Field</span>
                <span class="g-val" id="it-ghost-value">••••••</span>
            </div>

            <div id="it-modal" class="it-modal" hidden>
                <div class="it-modal-card" role="dialog" aria-modal="true" aria-labelledby="it-modal-title" aria-describedby="it-modal-msg">
                    <h3 id="it-modal-title"></h3>
                    <p id="it-modal-msg"></p>
                    <input type="text" id="it-modal-input" class="it-input it-hidden" />
                    <div class="it-modal-actions">
                        <button type="button" class="it-primary-btn it-secondary" id="it-modal-cancel">Cancel</button>
                        <button type="button" class="it-primary-btn" id="it-modal-ok">OK</button>
                    </div>
                </div>
            </div>

            <div id="it-toast" class="it-toast" role="status"></div>
            <input type="file" id="it-import-file" class="it-hidden" accept="application/json,.json" />
            <input type="file" id="it-profile-import-file" class="it-hidden" accept="application/json,.json" />
            <input type="file" id="it-settings-import-file" class="it-hidden" accept="application/json,.json" />
        </div>
    `;

    /* ------------------------------------------------------------------ */
    /* UI                                                                  */
    /* ------------------------------------------------------------------ */

    function mountUI() {
        const host = document.createElement('div');
        host.style.cssText = [
            'all: initial !important',
            'position: fixed !important',
            'top: 0 !important',
            'left: 0 !important',
            'width: 0 !important',
            'height: 0 !important',
            'overflow: visible !important',
            'z-index: 2147483647 !important',
            'pointer-events: auto !important',
            'display: block !important'
        ].join('; ');

        const shadow = host.attachShadow({ mode: 'closed' });
        shadow.innerHTML = HTML_TEMPLATE;

        let usedAdoptedSheet = false;
        try {
            const sheet = new CSSStyleSheet();
            sheet.replaceSync(CSS_TEXT);
            shadow.adoptedStyleSheets = [sheet];
            usedAdoptedSheet = true;
        } catch (_) {
            usedAdoptedSheet = false;
        }

        if (!usedAdoptedSheet) {
            const style = document.createElement('style');
            style.textContent = CSS_TEXT;
            shadow.appendChild(style);
        }

        document.documentElement.appendChild(host);

        return { host, shadow };
    }

    let vault = null;
    let vaultUpdatedAt = null;
    let vaultSyncPending = false;
    let vaultRefreshBusy = false;
    let vaultSaveInFlight = 0;
    let vaultDeferredUpdatedAt = null;
    let vaultStaleRefreshTimer = null;
    let autoLockBusy = false;
    let activeProfileId = null;
    let savedActiveProfileId = null;
    let currentTab = 'all';
    let editingIndex = -1;
    let undoStack = [];
    let isOpen = false;
    let idleTimer = null;
    let lastActivity = Date.now();
    let lastActivityWrite = 0;
    let lastSessionTouch = 0;
    let authMode = 'locked';
    let authBusy = false;
    let fillResultSession = null;
    let lastFillUndoAt = 0;
    let lastVaultUndoAt = 0;
    let fillUndoAvailable = false;

    let pendingDrag = null;
    let dragMoveHandler = null;
    let dragUpHandler = null;
    let dragKeyHandler = null;
    let preventSelectionHandler = null;

    const approvedDropHosts = new Set();
    let dropPromptOpen = false;

        let modalResolver = null;
        let modalMode = 'confirm';
        let modalReturnFocus = null;

        let authFocusLocked = false;
        let authFocusField = null;
        let authFocusTimerIds = [];
        let authFocusIntervalId = null;

    function initUI() {
        const mounted = mountUI();
        const shadow = mounted.shadow;

        /* Some SPAs (TikTok and other hydration-driven pages) replace the
         * document's DOM shortly after document_idle, which detaches the fixed
         * host. Reappend the same host so its closed shadow root, listeners and
         * tray state survive. The observer is throttled so reappend mutations
         * cannot loop, and the 1.5s fallback covers a replaced documentElement.
         * Closing the tray only toggles classes and never removes the host, so
         * this guard does not fight an intentional close. */
        let hostReattachTimer = null;
        let hostReattachAt = 0;
        let hostObserver = null;
        let hostObserverRoot = null;
        const HOST_REATTACH_DELAY_MS = 500;

        function watchHostRoot() {
            const root = document.documentElement;
            if (!root) return;
            if (!hostObserver) {
                hostObserver = new MutationObserver(() => {
                    if (!mounted.host.isConnected) queueHostReattach();
                });
            }
            if (root === hostObserverRoot) return;
            hostObserverRoot = root;
            try {
                hostObserver.disconnect();
                hostObserver.observe(root, { childList: true, subtree: true });
            } catch (_) {
                hostObserverRoot = null;
            }
        }

        function reattachHost() {
            const host = mounted.host;
            if (!host || host.isConnected) {
                watchHostRoot();
                return;
            }
            const root = document.documentElement;
            if (!root) return;
            const now = Date.now();
            if (now - hostReattachAt < HOST_REATTACH_DELAY_MS) return;
            hostReattachAt = now;
            try {
                root.appendChild(host);
                watchHostRoot();
            } catch (_) {
                /* ignore */
            }
        }

        function queueHostReattach() {
            if (hostReattachTimer) return;
            hostReattachTimer = setTimeout(() => {
                hostReattachTimer = null;
                reattachHost();
            }, HOST_REATTACH_DELAY_MS);
        }

        watchHostRoot();
        setInterval(reattachHost, 1500);

        const byId = (id) => shadow.getElementById(id);

        const root = byId('it-root');
        const tray = byId('it-tray');
        const header = byId('it-drag-header');
        const logo = byId('it-logo');
        const pill = byId('it-pill');
        const ghost = byId('it-ghost');
        const ghostIcon = byId('it-ghost-ico');
        const ghostLabel = byId('it-ghost-label');
        const ghostValue = byId('it-ghost-value');
        const authView = byId('it-auth-view');
        const vaultChrome = byId('it-vault-chrome');
        const vaultView = byId('it-vault-view');
        const editorView = byId('it-editor-view');
        const footer = byId('it-footer');
        const tabsContainer = byId('it-tabs-container');
        const themeButton = byId('it-theme');

        const authTitle = byId('it-auth-title');
        const authSub = byId('it-auth-sub');
        const authNote = byId('it-auth-note');
        const authIcon = byId('it-auth-icon');
        const authPass = byId('it-auth-pass');
        const authConfirm = byId('it-auth-confirm');
        const authConfirmGroup = byId('it-auth-confirm-group');
        const authError = byId('it-auth-error');
        const authSubmit = byId('it-auth-submit');
        const authImport = byId('it-auth-import');

        const profileButton = byId('it-profile-btn');
        const profileMenu = byId('it-profile-menu');
        const profileMenuBody = byId('it-profile-menu-body');
        const profileClose = byId('it-profile-close');
        const profileImportFile = byId('it-profile-import-file');

        const accountButton = byId('it-account-btn');
        const accountFace = byId('it-account-face');
        const accountSheet = byId('it-account-sheet');
        const accountSheetTitle = byId('it-account-title');
        const accountSheetBody = byId('it-account-body');
        const accountFoot = byId('it-account-foot');
        const accountBackButton = byId('it-account-back');
        const accountClose = byId('it-account-close');
        const settingsImportFile = byId('it-settings-import-file');

        const undoButton = byId('it-undo');
        const refreshButton = byId('it-refresh');
        const lockButton = byId('it-lock');
        const minimizeButton = byId('it-minimize');

        const cancelButton = byId('it-cancel-btn');
        const submitButton = byId('it-submit-btn');
        const addButton = byId('it-add-new-btn');

        const pairsContainer = byId('it-pairs');
        const addFieldButton = byId('it-add-field');
        const editorError = byId('it-editor-error');

        const importFile = byId('it-import-file');

        const toast = byId('it-toast');
        const modal = byId('it-modal');
        const modalCard = shadow.querySelector('.it-modal-card');
        const modalTitle = byId('it-modal-title');
        const modalMessage = byId('it-modal-msg');
        const modalInput = byId('it-modal-input');
        const modalCancel = byId('it-modal-cancel');
        const modalOk = byId('it-modal-ok');

        let toastTimer = null;
        const dragFillSessions = new Set();

        /* -------------------------------------------------------------- */
        /* tray geometry: free move, 8-side resize, persistence           */
        /* -------------------------------------------------------------- */

        const GEOMETRY_KEY = 'infotray_tray_geom_v1';
        const MIN_TRAY_W = 260;
        const MIN_TRAY_H = 220;
        const COMPACT_MAX_WIDTH = 620;
        const EDGE_GAP = 8;
        const DRAG_THRESHOLD = 3;

        let trayGeometry = null;
        let trayGeometryPromise = null;
        let geometryPersistTimer = null;
        let geometryFitFrame = 0;
        let trayDrag = null;
        let trayResize = null;

        function isCompactViewport() {
            return window.innerWidth <= COMPACT_MAX_WIDTH;
        }

        function clearGeometryStyles() {
            ['left', 'top', 'right', 'bottom', 'width', 'height'].forEach((prop) => {
                tray.style.removeProperty(prop);
            });
        }

        function normalizeGeometry(raw) {
            if (!raw || typeof raw !== 'object') return null;
            const left = Math.round(Number(raw.left));
            const top = Math.round(Number(raw.top));
            const w = Math.round(Number(raw.w));
            const h = Math.round(Number(raw.h));
            if (![left, top, w, h].every((value) => Number.isFinite(value))) return null;
            if (w <= 0 || h <= 0) return null;
            return { left, top, w, h };
        }

        function applyTrayGeometry() {
            if (!tray || !tray.isConnected) return;

            if (isCompactViewport()) {
                tray.classList.add('it-compact');
                clearGeometryStyles();
                return;
            }

            tray.classList.remove('it-compact');

            if (!trayGeometry) {
                clearGeometryStyles();
                return;
            }

            const vw = window.innerWidth;
            const vh = window.innerHeight;
            const maxW = Math.max(1, vw - EDGE_GAP * 2);
            const maxH = Math.max(1, vh - EDGE_GAP * 2);
            const w = Math.min(Math.max(MIN_TRAY_W, trayGeometry.w), maxW);
            const h = Math.min(Math.max(MIN_TRAY_H, trayGeometry.h), maxH);
            const left = Math.min(Math.max(EDGE_GAP, trayGeometry.left), Math.max(EDGE_GAP, vw - w - EDGE_GAP));
            const top = Math.min(Math.max(EDGE_GAP, trayGeometry.top), Math.max(EDGE_GAP, vh - h - EDGE_GAP));

            tray.style.left = Math.round(left) + 'px';
            tray.style.top = Math.round(top) + 'px';
            tray.style.width = Math.round(w) + 'px';
            tray.style.height = Math.round(h) + 'px';
            tray.style.right = 'auto';
            tray.style.bottom = 'auto';
        }

        function persistTrayGeometry() {
            if (!trayGeometry) return;
            if (geometryPersistTimer) clearTimeout(geometryPersistTimer);
            geometryPersistTimer = setTimeout(() => {
                geometryPersistTimer = null;
                try {
                    chrome.storage.local.set({ [GEOMETRY_KEY]: trayGeometry });
                } catch (_) {
                    /* storage unavailable */
                }
            }, 120);
        }

        function saveTrayGeometry() {
            if (!tray || !tray.isConnected || isCompactViewport()) return;
            const rect = tray.getBoundingClientRect();
            const next = normalizeGeometry({
                left: rect.left, top: rect.top, w: rect.width, h: rect.height
            });
            if (!next) return;
            trayGeometry = next;
            persistTrayGeometry();
        }

        function loadTrayGeometry() {
            if (trayGeometryPromise) return trayGeometryPromise;
            trayGeometryPromise = new Promise((resolve) => {
                try {
                    chrome.storage.local.get([GEOMETRY_KEY], (items) => {
                        trayGeometry = normalizeGeometry(items && items[GEOMETRY_KEY]);
                        applyTrayGeometry();
                        resolve();
                    });
                } catch (_) {
                    resolve();
                }
            });
            return trayGeometryPromise;
        }

        function scheduleGeometryFit() {
            if (geometryFitFrame) return;
            geometryFitFrame = requestAnimationFrame(() => {
                geometryFitFrame = 0;
                if (trayDrag || trayResize) return;
                applyTrayGeometry();
            });
        }

        function canStartTrayDrag(event) {
            if (!isOpen || event.button !== 0 || event.isPrimary === false) return false;
            if (isCompactViewport()) return false;
            const target = event.target;
            if (!target || typeof target.closest !== 'function') return false;
            if (target.closest('.rz, button, a, input, select, textarea, label, [contenteditable="true"], [draggable="true"], .r, .pill, .t-pills, .menu, .account-sheet')) return false;
            if (event.pointerType && event.pointerType !== 'mouse' && !target.closest('.t-head')) return false;
            return true;
        }

        function onTrayPointerDown(event) {
            if (trayDrag || trayResize) return;
            if (!canStartTrayDrag(event)) return;

            const rect = tray.getBoundingClientRect();
            trayDrag = {
                pointerId: event.pointerId,
                startX: event.clientX,
                startY: event.clientY,
                left: rect.left,
                top: rect.top,
                w: rect.width,
                h: rect.height,
                moved: false
            };

            try { tray.setPointerCapture(event.pointerId); } catch (_) { /* ignore */ }
            root.classList.add('it-gesture');
            tray.classList.add('it-moving');
            document.addEventListener('pointermove', onTrayPointerMove, { passive: false });
            document.addEventListener('pointerup', onTrayPointerUp, true);
            document.addEventListener('pointercancel', onTrayPointerUp, true);
            event.preventDefault();
        }

        function onTrayPointerMove(event) {
            if (!trayDrag) return;
            if (event.pointerId !== trayDrag.pointerId) return;

            const dx = event.clientX - trayDrag.startX;
            const dy = event.clientY - trayDrag.startY;

            if (!trayDrag.moved) {
                if (Math.abs(dx) + Math.abs(dy) < DRAG_THRESHOLD) {
                    event.preventDefault();
                    return;
                }
                trayDrag.moved = true;
            }

            const vw = window.innerWidth;
            const vh = window.innerHeight;
            const w = Math.min(trayDrag.w, Math.max(1, vw - EDGE_GAP * 2));
            const h = Math.min(trayDrag.h, Math.max(1, vh - EDGE_GAP * 2));
            const maxLeft = Math.max(0, vw - w - EDGE_GAP);
            const maxTop = Math.max(0, vh - h - EDGE_GAP);
            const left = Math.min(Math.max(EDGE_GAP, trayDrag.left + dx), Math.max(EDGE_GAP, maxLeft));
            const top = Math.min(Math.max(EDGE_GAP, trayDrag.top + dy), Math.max(EDGE_GAP, maxTop));

            tray.style.left = Math.round(left) + 'px';
            tray.style.top = Math.round(top) + 'px';
            tray.style.width = Math.round(w) + 'px';
            tray.style.height = Math.round(h) + 'px';
            tray.style.right = 'auto';
            tray.style.bottom = 'auto';
            event.preventDefault();
        }

        function onTrayPointerUp(event) {
            if (!trayDrag) return;
            if (event && event.pointerId !== undefined && event.pointerId !== trayDrag.pointerId) return;

            const moved = trayDrag.moved;
            const pointerId = trayDrag.pointerId;
            trayDrag = null;

            document.removeEventListener('pointermove', onTrayPointerMove, { passive: false });
            document.removeEventListener('pointerup', onTrayPointerUp, true);
            document.removeEventListener('pointercancel', onTrayPointerUp, true);
            root.classList.remove('it-gesture');
            tray.classList.remove('it-moving');
            try { tray.releasePointerCapture(pointerId); } catch (_) { /* ignore */ }

            if (moved) saveTrayGeometry();
        }

        function resizeDirection(handle) {
            let dir = '';
            const cls = handle.classList;
            if (cls.contains('rz-n') || cls.contains('rz-nw') || cls.contains('rz-ne')) dir += 'n';
            if (cls.contains('rz-s') || cls.contains('rz-sw') || cls.contains('rz-se')) dir += 's';
            if (cls.contains('rz-e') || cls.contains('rz-ne') || cls.contains('rz-se')) dir += 'e';
            if (cls.contains('rz-w') || cls.contains('rz-nw') || cls.contains('rz-sw')) dir += 'w';
            return dir;
        }

        function onTrayResizeDown(event) {
            if (trayDrag || trayResize || !isOpen || isCompactViewport()) return;
            if (event.button !== 0 || event.isPrimary === false) return;

            const dir = resizeDirection(event.currentTarget);
            if (!dir) return;

            const rect = tray.getBoundingClientRect();
            trayResize = {
                pointerId: event.pointerId,
                dir,
                startX: event.clientX,
                startY: event.clientY,
                left: rect.left,
                top: rect.top,
                w: rect.width,
                h: rect.height,
                moved: false
            };

            try { event.currentTarget.setPointerCapture(event.pointerId); } catch (_) { /* ignore */ }
            root.classList.add('it-gesture');
            tray.classList.add('it-resizing');
            document.addEventListener('pointermove', onTrayResizeMove, { passive: false });
            document.addEventListener('pointerup', onTrayResizeUp, true);
            document.addEventListener('pointercancel', onTrayResizeUp, true);
            event.preventDefault();
            event.stopPropagation();
        }

        function onTrayResizeMove(event) {
            if (!trayResize) return;
            if (event.pointerId !== trayResize.pointerId) return;

            const dx = event.clientX - trayResize.startX;
            const dy = event.clientY - trayResize.startY;

            if (!trayResize.moved) {
                if (Math.abs(dx) + Math.abs(dy) < 2) {
                    event.preventDefault();
                    return;
                }
                trayResize.moved = true;
            }

            const vw = window.innerWidth;
            const vh = window.innerHeight;
            const maxRight = vw - EDGE_GAP;
            const maxBottom = vh - EDGE_GAP;
            const start = trayResize;
            let left = start.left;
            let top = start.top;
            let w = start.w;
            let h = start.h;

            if (start.dir.indexOf('e') !== -1) {
                w = Math.max(MIN_TRAY_W, Math.min(start.w + dx, maxRight - start.left));
            }
            if (start.dir.indexOf('s') !== -1) {
                h = Math.max(MIN_TRAY_H, Math.min(start.h + dy, maxBottom - start.top));
            }
            if (start.dir.indexOf('w') !== -1) {
                const right = start.left + start.w;
                w = Math.max(MIN_TRAY_W, Math.min(start.w - dx, right - EDGE_GAP));
                left = right - w;
            }
            if (start.dir.indexOf('n') !== -1) {
                const bottom = start.top + start.h;
                h = Math.max(MIN_TRAY_H, Math.min(start.h - dy, bottom - EDGE_GAP));
                top = bottom - h;
            }

            if (left + w > maxRight) w = Math.max(MIN_TRAY_W, maxRight - left);
            if (top + h > maxBottom) h = Math.max(MIN_TRAY_H, maxBottom - top);
            if (left < EDGE_GAP) left = EDGE_GAP;
            if (top < EDGE_GAP) top = EDGE_GAP;

            tray.style.left = Math.round(left) + 'px';
            tray.style.top = Math.round(top) + 'px';
            tray.style.width = Math.round(w) + 'px';
            tray.style.height = Math.round(h) + 'px';
            tray.style.right = 'auto';
            tray.style.bottom = 'auto';
            event.preventDefault();
        }

        function onTrayResizeUp(event) {
            if (!trayResize) return;
            if (event && event.pointerId !== undefined && event.pointerId !== trayResize.pointerId) return;

            const moved = trayResize.moved;
            const pointerId = trayResize.pointerId;
            trayResize = null;

            document.removeEventListener('pointermove', onTrayResizeMove, { passive: false });
            document.removeEventListener('pointerup', onTrayResizeUp, true);
            document.removeEventListener('pointercancel', onTrayResizeUp, true);
            root.classList.remove('it-gesture');
            tray.classList.remove('it-resizing');
            try { tray.releasePointerCapture(pointerId); } catch (_) { /* ignore */ }

            if (moved) saveTrayGeometry();
        }

        function cancelTrayGesture() {
            if (trayDrag) onTrayPointerUp(null);
            if (trayResize) onTrayResizeUp(null);
        }

        function wireTrayGeometry() {
            applyTrayGeometry();
            tray.addEventListener('pointerdown', onTrayPointerDown);
            tray.querySelectorAll('.rz').forEach((handle) => {
                handle.addEventListener('pointerdown', onTrayResizeDown);
            });
            window.addEventListener('resize', scheduleGeometryFit, { passive: true });
            if (window.visualViewport) {
                window.visualViewport.addEventListener('resize', scheduleGeometryFit, { passive: true });
            }
            loadTrayGeometry();
        }

        /* -------------------------------------------------------------- */
        /* theme + liquid glass                                           */
        /* -------------------------------------------------------------- */

        let themePref = 'light';
        let resolvedTheme = 'light';
        let revealValues = false;

        const glassInstances = new Map();
        const themeQuery = typeof window.matchMedia === 'function'
            ? window.matchMedia('(prefers-color-scheme: dark)')
            : null;

        /*
         * In an isolated content-script world matchMedia can report the wrong
         * scheme (Chromium bug), so the shadow DOM carries a zero-size CSS
         * probe whose colour flips with the OS preference. Reading it is the
         * most reliable way to follow the system theme on every browser.
         */
        function detectTheme() {
            try {
                const probe = shadow && shadow.getElementById('it-scheme-probe');
                if (probe) {
                    const color = getComputedStyle(probe).color || '';
                    if (color.indexOf('44') !== -1 || color.indexOf('55') !== -1) return 'dark';
                    if (color.indexOf('11') !== -1) return 'light';
                }
            } catch (_) {
                /* fall through to matchMedia */
            }
            if (themeQuery && typeof themeQuery.matches === 'boolean') {
                return themeQuery.matches ? 'dark' : 'light';
            }
            return 'light';
        }

        function tint(light, dark) {
            return resolvedTheme === 'dark' ? dark : light;
        }

        function trayGlassOptions() {
            return {
                profile: 'panel', variant: 'regular', preset: 'vivid', quality: 'high',
                radius: 28, thickness: 90, refraction: 64, chromaticAberration: 0.07,
                blur: 22, saturation: resolvedTheme === 'dark' ? 122 : 128,
                specularIntensity: 0.95,
                tint: tint('rgba(255, 255, 255, 0.46)', 'rgba(18, 22, 30, 0.52)'),
                scheme: resolvedTheme, root: shadow
            };
        }

        function handleGlassOptions() {
            return {
                profile: 'control', variant: 'regular', preset: 'vivid', quality: 'high',
                radius: 17, thickness: 38, refraction: 30, chromaticAberration: 0.06,
                blur: 10, saturation: 150, specularIntensity: 0.9,
                tint: tint('rgba(255, 255, 255, 0.34)', 'rgba(18, 22, 30, 0.44)'),
                scheme: resolvedTheme, root: shadow
            };
        }

        function ghostGlassOptions() {
            return {
                profile: 'control', variant: 'regular', preset: 'vivid', quality: 'high',
                radius: 23, thickness: 44, refraction: 32, chromaticAberration: 0.07,
                blur: 10, saturation: 150, specularIntensity: 0.98,
                tint: tint('rgba(255, 255, 255, 0.40)', 'rgba(18, 22, 30, 0.50)'),
                scheme: resolvedTheme, root: shadow
            };
        }

        function modalGlassOptions() {
            return {
                profile: 'card', variant: 'regular', preset: 'vivid', quality: 'high',
                radius: 24, thickness: 58, refraction: 40, chromaticAberration: 0.05,
                blur: 16, saturation: 140, specularIntensity: 0.82,
                tint: tint('rgba(255, 255, 255, 0.52)', 'rgba(18, 22, 30, 0.54)'),
                scheme: resolvedTheme, root: shadow
            };
        }

        function glassFor(element, options) {
            const Ctor = window.LiquidGlass && window.LiquidGlass.LiquidGlass;
            if (!Ctor || !element) return null;

            if (glassInstances.has(element)) {
                const existing = glassInstances.get(element);
                if (existing) existing.update(options);
                return existing;
            }

            try {
                const instance = new Ctor(element, options);
                glassInstances.set(element, instance);
                return instance;
            } catch (error) {
                console.warn('[Infotray] Liquid glass unavailable:', error);
                return null;
            }
        }

        function buildGlass() {
            glassFor(tray, trayGlassOptions());
            glassFor(pill, handleGlassOptions());
            if (glassInstances.has(ghost)) glassFor(ghost, ghostGlassOptions());
            if (glassInstances.has(modalCard)) glassFor(modalCard, modalGlassOptions());
        }

        function ensureGhostGlass() {
            if (!ghost.classList.contains('show')) return;
            if (glassInstances.has(ghost)) {
                glassFor(ghost, ghostGlassOptions());
                return;
            }
            requestAnimationFrame(() => {
                if (!ghost.classList.contains('show')) return;
                glassFor(ghost, ghostGlassOptions());
            });
        }

        function ensureModalGlass() {
            if (modal.hidden) return;
            requestAnimationFrame(() => {
                if (modal.hidden) return;
                glassFor(modalCard, modalGlassOptions());
            });
        }

        function applyTheme() {
            root.setAttribute('data-theme', resolvedTheme);
            themeButton.innerHTML = iconSvg(resolvedTheme === 'dark' ? 'sun' : 'moon');
            themeButton.title = resolvedTheme === 'dark' ? 'Switch to light' : 'Switch to dark';
            buildGlass();
        }

        function setThemePreference(pref, persist) {
            themePref = pref === 'dark'
                ? 'dark'
                : (pref === 'light' ? 'light' : (pref === 'auto' ? 'auto' : 'light'));
            resolvedTheme = themePref === 'auto'
                ? detectTheme()
                : themePref;
            applyTheme();
            if (persist) {
                try {
                    chrome.storage.local.set({ [THEME_KEY]: themePref });
                } catch (_) {
                    /* ignore */
                }
            }
        }

        function cycleTheme() {
            setThemePreference(resolvedTheme === 'dark' ? 'light' : 'dark', true);
        }

        // Reveal state lives on the row action buttons, so there is no global
        // toolbar toggle to keep in sync any more.
        function syncReveal() {}

        if (themeQuery) {
            const onScheme = () => {
                if (themePref !== 'auto') return;
                resolvedTheme = themeQuery.matches ? 'dark' : 'light';
                applyTheme();
            };
            if (typeof themeQuery.addEventListener === 'function') themeQuery.addEventListener('change', onScheme);
            else if (typeof themeQuery.addListener === 'function') themeQuery.addListener(onScheme);
        }

        /* -------------------------------------------------------------- */
        /* view helpers                                                   */
        /* -------------------------------------------------------------- */

        function activeProfile() {
            if (!vault) return null;
            return vault.profiles.find((profile) => profile.id === activeProfileId) || vault.profiles[0] || null;
        }

        function setView(view) {
            const isAuth = view === 'auth';
            const isEditor = view === 'editor';

            if (!isAuth) releaseAuthFocus();

            authView.classList.toggle('active', isAuth);
            vaultChrome.style.display = view === 'vault' ? 'flex' : 'none';
            editorView.classList.toggle('active', isEditor);
            footer.style.display = view === 'vault' ? 'flex' : 'none';
            tabsContainer.style.display = view === 'vault' ? 'flex' : 'none';

            profileButton.hidden = !vault || isAuth;
            lockButton.disabled = !vault;
            updateRefreshButton();
            if (isAuth) closeProfileMenu();

            if (view === 'vault') {
                renderTabs();
                if (isOpen) requestAnimationFrame(settleTrayFocus);
            }
        }

        function showToast(message, kind) {
            toast.textContent = String(message || '');
            toast.className = 'it-toast show' + (kind ? ' ' + kind : '');
            if (toastTimer) clearTimeout(toastTimer);
            toastTimer = setTimeout(() => {
                toast.className = 'it-toast' + (kind ? ' ' + kind : '');
            }, 2800);
        }

        function showAuthError(message) {
            authError.textContent = message || '';
        }

        function showEditorError(message) {
            editorError.textContent = message || '';
        }

        /* -------------------------------------------------------------- */
        /* modal                                                          */
        /* -------------------------------------------------------------- */

        function closeModal(result) {
            modal.hidden = true;
            modalInput.classList.add('it-hidden');
            const resolver = modalResolver;
            modalResolver = null;

            const back = modalReturnFocus;
            modalReturnFocus = null;
            if (back && back.isConnected) {
                try { back.focus({ preventScroll: true }); } catch (_) { /* ignore */ }
            }

            if (resolver) resolver(result);
        }

        function openModal(options) {
            if (modalResolver) closeModal(null);

            // The modal owns focus while it is open (backup password prompts,
            // confirmations). Never let the auth focus lock fight it.
            releaseAuthFocus();

            const focused = shadow.activeElement;
            modalReturnFocus = focused && focused !== shadow.body ? focused : null;

            modalMode = options.mode || 'confirm';
            modalTitle.textContent = options.title || 'Confirm';
            modalMessage.textContent = options.message || '';

            if (modalMode === 'prompt') {
                modalInput.classList.remove('it-hidden');
                modalInput.type = options.inputType || 'text';
                modalInput.value = options.value || '';
                modalInput.placeholder = options.placeholder || '';
            } else {
                modalInput.classList.add('it-hidden');
                modalInput.value = '';
            }

            modal.hidden = false;
            ensureModalGlass();

            const promise = new Promise((resolve) => {
                modalResolver = resolve;
            });

            if (modalMode === 'prompt') {
                setTimeout(() => {
                    modalInput.focus();
                    modalInput.select();
                }, 20);
            } else {
                setTimeout(() => modalOk.focus(), 20);
            }

            return promise;
        }

        function askConfirm(message, title) {
            return openModal({ mode: 'confirm', title: title || 'Confirm', message });
        }

        function askPrompt(title, message, value, inputType, placeholder) {
            return openModal({
                mode: 'prompt',
                title,
                message,
                value,
                inputType: inputType || 'text',
                placeholder: placeholder || (inputType === 'password' ? 'Master password' : '')
            });
        }

        modalCancel.addEventListener('click', () => {
            closeModal(modalMode === 'prompt' ? null : false);
        });

        modalOk.addEventListener('click', () => {
            closeModal(modalMode === 'prompt' ? modalInput.value : true);
        });

        modalInput.addEventListener('keydown', (event) => {
            if (event.key === 'Enter') {
                event.preventDefault();
                closeModal(modalInput.value);
            } else if (event.key === 'Escape') {
                event.preventDefault();
                closeModal(null);
            }
        });

        /* -------------------------------------------------------------- */
        /* idle lock                                                      */
        /* -------------------------------------------------------------- */

        function clearIdle() {
            if (idleTimer) {
                clearTimeout(idleTimer);
                idleTimer = null;
            }
        }

        function scheduleIdle() {
            clearIdle();
            if (!vault || !autoLockEnabled) return;
            const elapsed = Math.max(0, Date.now() - lastActivity);
            const wait = Math.max(500, autoLockIntervalMs() - elapsed);
            idleTimer = setTimeout(autoLock, wait);
        }

        function autoLockLabel() {
            return autoLockMinutes === 1 ? '1 minute' : autoLockMinutes + ' minutes';
        }

        function autoLockNoteText() {
            return autoLockEnabled
                ? 'The vault auto-locks after ' + autoLockLabel() + ' of inactivity.'
                : 'Auto-lock is off. Use the lock icon to lock manually.';
        }

        function autoLockSubText() {
            return autoLockEnabled
                ? 'Enter your master password. The vault auto-locks after ' + autoLockLabel() + ' of inactivity.'
                : 'Enter your master password. Auto-lock is off. Use the lock icon to lock manually.';
        }

        function syncAutoLockCopy() {
            if (authNote) {
                authNote.textContent = 'AES-GCM via WebCrypto. Your master password is never stored. ' + autoLockNoteText();
            }
            if (authSub && authMode === 'locked') {
                authSub.textContent = autoLockSubText();
            }
        }

        function touchActivity() {
            const now = Date.now();
            lastActivity = now;
            if (!vault) return;

            scheduleIdle();

            if (now - lastActivityWrite >= GLOBAL_ACTIVITY_WRITE_MS) {
                lastActivityWrite = now;
                try {
                    const pending = chrome.storage.local.set({ [GLOBAL_ACTIVITY_KEY]: now });
                    if (pending && typeof pending.catch === 'function') pending.catch(() => {});
                } catch (_) {}
            }

            // Keep the background session alive while the user is actively using
            // the tray. Without this the background key would expire during a
            // long form-filling session.
            if (now - lastSessionTouch > 30000) {
                lastSessionTouch = now;
                send({ action: 'vault_touch' }).then((response) => {
                    if (response && response.error === 'LOCKED' && vault) {
                        lockUI(false);
                        showToast('Vault locked. Unlock to continue.', 'error');
                    }
                }).catch(() => {});
            }
        }

        async function autoLock() {
            if (!vault || autoLockBusy) return false;

            autoLockBusy = true;
            let draftSaved = null;

            try {
                let enabled = autoLockEnabled;
                let minutes = autoLockMinutes;
                let activity = lastActivity;

                try {
                    const stored = await chrome.storage.local.get([
                        AUTO_LOCK_ENABLED_KEY,
                        AUTO_LOCK_MINUTES_KEY,
                        GLOBAL_ACTIVITY_KEY
                    ]);
                    enabled = stored[AUTO_LOCK_ENABLED_KEY] === true;
                    if (stored[AUTO_LOCK_MINUTES_KEY] != null) {
                        minutes = clampAutoLockMinutes(stored[AUTO_LOCK_MINUTES_KEY]);
                    }
                    const stamp = Number(stored[GLOBAL_ACTIVITY_KEY]);
                    if (Number.isFinite(stamp) && stamp > 0) {
                        activity = Math.max(activity, Math.min(stamp, Date.now()));
                    }
                } catch (_) {}

                autoLockEnabled = enabled;
                autoLockMinutes = minutes;
                lastActivity = activity;

                if (!vault || !enabled) return false;
                if (Date.now() - lastActivity < minutes * 60 * 1000) {
                    scheduleIdle();
                    return false;
                }

                if (editorView.classList.contains('active') && editorHasDraft()) {
                    draftSaved = await saveEditor({ autoLockDraft: true });
                    if (!vault) return false;
                }

                if (!vault || !autoLockEnabled) return false;

                await send({ action: 'vault_lock' }).catch(() => {});
                lockUI(false);

                if (draftSaved === false) {
                    showToast('Draft could not be saved. Vault locked.', 'error');
                } else if (draftSaved === true) {
                    showToast('Draft saved. Vault locked after ' + autoLockLabel() + ' of inactivity.', 'info');
                } else {
                    showToast('Vault locked after ' + autoLockLabel() + ' of inactivity.', 'info');
                }
                return true;
            } finally {
                autoLockBusy = false;
            }
        }

        /* -------------------------------------------------------------- */
        /* auth                                                           */
        /* -------------------------------------------------------------- */

        /* Some pages (ChatGPT) move focus to their own composer from
           document-level pointer, key and focus handlers. A closed shadow
           root hides our fields from those handlers but cannot stop them from
           focusing the page, so the auth view owns focus while it is open. */

        function authFocusActive() {
            return isOpen
                && authView.classList.contains('active')
                && (authMode === 'locked' || authMode === 'setup')
                && !authBusy;
        }

        function authEventInsideHost(event) {
            if (!event) return false;
            if (event.target === mounted.host) return true;
            try {
                const path = typeof event.composedPath === 'function' ? event.composedPath() : null;
                if (path && path.indexOf(mounted.host) !== -1) return true;
            } catch (_) {
                /* ignore */
            }
            return false;
        }

        function authFocusInsideExtension() {
            if (document.activeElement === mounted.host) return true;
            try {
                const active = shadow.activeElement;
                return !!active && active !== shadow.body;
            } catch (_) {
                return false;
            }
        }

        function authFocusTarget() {
            if (authFocusField === authConfirm
                && authMode === 'setup'
                && authConfirmGroup
                && !authConfirmGroup.hidden) {
                return authConfirm;
            }
            return authPass;
        }

        function clearAuthFocusTimers() {
            authFocusTimerIds.forEach((id) => clearTimeout(id));
            authFocusTimerIds = [];
            if (authFocusIntervalId != null) {
                clearInterval(authFocusIntervalId);
                authFocusIntervalId = null;
            }
        }

        function focusAuthTarget(force) {
            const target = authFocusTarget();
            if (!target || !target.isConnected) return;
            if (!force && authFocusInsideExtension()) return;
            try {
                target.focus({ preventScroll: true });
            } catch (_) {
                try { target.focus(); } catch (_) { /* ignore */ }
            }
        }

        function refocusAuthIfStolen() {
            if (!authFocusLocked || !authFocusActive()) return;
            if (!modal.hidden) {
                releaseAuthFocus();
                return;
            }
            if (authFocusInsideExtension()) return;
            focusAuthTarget(true);
        }

        function scheduleAuthFocus(delays) {
            delays.forEach((delay) => {
                const id = setTimeout(() => {
                    authFocusTimerIds = authFocusTimerIds.filter((timer) => timer !== id);
                    refocusAuthIfStolen();
                }, delay);
                authFocusTimerIds.push(id);
            });
        }

        function lockAuthFocus(field) {
            if (!authFocusActive()) return;
            if (field === authPass || field === authConfirm) authFocusField = field;
            authFocusLocked = true;
            focusAuthTarget(true);
            scheduleAuthFocus([0, 40, 120, 300, 600]);
            if (authFocusIntervalId == null) {
                authFocusIntervalId = setInterval(refocusAuthIfStolen, 125);
            }
        }

        function releaseAuthFocus() {
            authFocusLocked = false;
            authFocusField = null;
            clearAuthFocusTimers();
        }

        async function showAuth(mode) {
            authMode = mode;
            authBusy = false;
            authFocusField = authPass;

            authConfirmGroup.hidden = mode !== 'setup';
            authConfirm.value = '';
            authPass.value = '';
            showAuthError('');
            setView('auth');

            if (mode === 'setup') {
                authIcon.innerHTML = iconSvg('shield');
                authTitle.textContent = 'Create master password';
                authSubmit.textContent = 'Create encrypted vault';
                authSub.textContent = 'Create a master password. It encrypts the vault with AES-GCM and is never stored.';

                let legacyCount = 0;
                try {
                    const stored = await chrome.storage.local.get(LEGACY_KEY);
                    legacyCount = legacyItems(stored[LEGACY_KEY]).length;
                } catch (_) {
                    legacyCount = 0;
                }

                if (legacyCount) {
                    authSub.textContent = 'Found ' + legacyCount + ' field(s) in old plaintext storage. Create a master password to encrypt them. The old plaintext copy will be deleted.';
                }
            } else {
                authIcon.innerHTML = iconSvg('lock');
                authTitle.textContent = 'Unlock vault';
                authSubmit.textContent = 'Unlock';
                authSub.textContent = autoLockSubText();
            }

            if (isOpen) {
                lockAuthFocus(authPass);
            }
        }

        async function submitAuth() {
            if (authBusy) return;

            const password = authPass.value;
            showAuthError('');

            if (authMode === 'setup') {
                if (password.length < 8) {
                    showAuthError('Use at least 8 characters.');
                    authPass.focus();
                    return;
                }
                if (password !== authConfirm.value) {
                    showAuthError('The two passwords do not match.');
                    authConfirm.focus();
                    return;
                }
            } else if (!password) {
                showAuthError('Enter your master password.');
                authPass.focus();
                return;
            }

            authBusy = true;
            authSubmit.disabled = true;
            authSubmit.textContent = authMode === 'setup' ? 'Encrypting…' : 'Unlocking…';

            try {
                let response;

                if (authMode === 'setup') {
                    let imported = [];
                    try {
                        const stored = await chrome.storage.local.get(LEGACY_KEY);
                        imported = legacyItems(stored[LEGACY_KEY]);
                    } catch (_) {
                        imported = [];
                    }

                    const initialVault = {
                        version: 2,
                        profiles: [{ id: 'p_self', name: 'Self', items: imported }]
                    };

                    response = await send({
                        action: 'vault_setup',
                        password,
                        vault: initialVault
                    });

                    if (response && response.error) {
                        if (response.error === 'ALREADY_EXISTS') {
                            authMode = 'locked';
                            await showAuth('locked');
                            showAuthError('A vault already exists. Unlock it instead.');
                        } else if (response.error === 'WEAK_PASSWORD') {
                            showAuthError('Use at least 8 characters.');
                        } else {
                            showAuthError('Could not create the vault. Try again.');
                        }
                        return;
                    }

                    setVault(
                        response && response.vault ? response.vault : initialVault,
                        response && response.updatedAt
                    );
                    setView('vault');
                    touchActivity();
                    showToast(imported.length ? 'Vault encrypted and imported.' : 'Encrypted vault created.', 'success');
                } else {
                    response = await send({ action: 'vault_unlock', password });

                    if (response && response.error) {
                        if (response.error === 'BAD_PASSWORD') showAuthError('Wrong master password.');
                        else if (response.error === 'NOT_INITIALIZED') showAuthError('No vault found. Reload the page.');
                        else if (response.error === 'DEVICE_KEY_MISSING') {
                            showAuthError('This browser profile no longer holds the vault device key. Restore an encrypted backup or use the original profile.');
                        } else showAuthError('Could not unlock the vault. Try again.');
                        authPass.select();
                        return;
                    }

                    setVault(response && response.vault, response && response.updatedAt);
                    setView('vault');
                    touchActivity();
                    showToast('Vault unlocked.', 'success');
                }

                authPass.value = '';
                authConfirm.value = '';
            } catch (error) {
                showAuthError('Extension background is unavailable. Reload the page and try again.');
            } finally {
                authBusy = false;
                authSubmit.disabled = false;
                authSubmit.textContent = authMode === 'setup' ? 'Create encrypted vault' : 'Unlock';

                // A failed attempt leaves the auth view open. Re-arm the local
                // lock and return focus to the password field for the retry.
                if (authView.classList.contains('active') && !vault) {
                    lockAuthFocus(authFocusField || authPass);
                }
            }
        }

        async function refreshStatus() {
            try {
                const status = await send({ action: 'vault_status' });
                if (!status || status.error) throw new Error('status failed');

                if (!status.initialized) {
                    await showAuth('setup');
                    return;
                }

                if (status.unlocked) {
                    const response = await send({ action: 'vault_get' });
                    if (response && response.ok) {
                        setVault(response.vault, response.updatedAt);
                        setView('vault');
                        touchActivity();
                        return;
                    }
                    if (response && response.error === 'DEVICE_KEY_MISSING') {
                        await showAuth('locked');
                        showAuthError('This browser profile no longer holds the vault device key. Restore an encrypted backup or use the original profile.');
                        return;
                    }
                }

                await showAuth('locked');
            } catch (_) {
                await showAuth('locked');
            }
        }

        function resetUndoState() {
            undoStack = [];
            lastFillUndoAt = 0;
            lastVaultUndoAt = 0;
            fillUndoAvailable = false;
            fillUndoStack.length = 0;
        }

        function lockUI(notifyBackground) {
            vault = null;
            vaultUpdatedAt = null;
            vaultSyncPending = false;
            vaultDeferredUpdatedAt = null;
            if (vaultStaleRefreshTimer) {
                clearTimeout(vaultStaleRefreshTimer);
                vaultStaleRefreshTimer = null;
            }
            activeProfileId = null;
            resetUndoState();
            editingIndex = -1;
            fillResultSession = null;
            if (modalResolver) closeModal(modalMode === 'prompt' ? null : false);
            clearIdle();
            cancelDrag();
            updateUndoButton();
            setView('auth');
            showAuth('locked');
            if (notifyBackground) {
                send({ action: 'vault_lock' }).catch(() => {});
            }
        }

        function onLocked() {
            if (!vault && authMode === 'locked') return;
            vault = null;
            vaultUpdatedAt = null;
            vaultSyncPending = false;
            vaultDeferredUpdatedAt = null;
            if (vaultStaleRefreshTimer) {
                clearTimeout(vaultStaleRefreshTimer);
                vaultStaleRefreshTimer = null;
            }
            activeProfileId = null;
            resetUndoState();
            editingIndex = -1;
            if (modalResolver) closeModal(modalMode === 'prompt' ? null : false);
            clearIdle();
            cancelDrag();
            updateUndoButton();
            setView('auth');
            showAuth('locked');
        }

        /* -------------------------------------------------------------- */
        /* vault state                                                    */
        /* -------------------------------------------------------------- */

        function setVault(raw, updatedAt) {
            const stamp = Number(updatedAt);
            vaultUpdatedAt = updatedAt != null && Number.isFinite(stamp) ? stamp : null;
            vault = normalizeVault(raw);
            vaultSyncPending = false;
            vaultDeferredUpdatedAt = null;

            if (savedActiveProfileId && vault.profiles.some((profile) => profile.id === savedActiveProfileId)) {
                activeProfileId = savedActiveProfileId;
            } else {
                activeProfileId = vault.profiles[0].id;
            }

            /* A vault refresh invalidates vault snapshots but not a pending
             * page-field undo; that stays valid until lock or another fill. */
            undoStack = [];
            lastVaultUndoAt = 0;
            updateUndoButton();
            updateRefreshButton();
            renderProfiles();
            renderVault();
        }

        function persistActiveProfile() {
            try {
                chrome.storage.local.set({ [ACTIVE_PROFILE_KEY]: activeProfileId });
            } catch (_) {
                /* ignore */
            }
        }

        async function persistVault() {
            if (!vault) return false;

            let snapshot;
            try {
                const serialized = JSON.stringify(vault);
                if (serializedJsonByteSize(serialized) > MAX_VAULT_JSON_BYTES) {
                    showToast('This vault is too large to save (40 MB limit).', 'error');
                    return false;
                }
                snapshot = JSON.parse(serialized);
            } catch (_) {
                showToast('Could not save the vault.', 'error');
                return false;
            }
            vaultSaveInFlight += 1;

            try {
                const response = await send({
                    action: 'vault_save',
                    vault: snapshot,
                    expectedUpdatedAt: vaultUpdatedAt
                });
                if (response && response.ok) {
                    const stamp = Number(response.updatedAt);
                    if (response.updatedAt != null && Number.isFinite(stamp)) {
                        vaultUpdatedAt = stamp;
                    }
                    scheduleDeferredVaultRefresh();
                    touchActivity();
                    return true;
                }
                if (response && response.error === 'STALE_VAULT') {
                    vaultDeferredUpdatedAt = null;
                    showToast('Vault changed in another tab. Latest vault will be loaded; your last change was not saved.', 'error');
                    scheduleStaleVaultRefresh();
                    return false;
                }
                if (response && response.error === 'LOCKED') {
                    lockUI(false);
                    showToast('Vault locked. Unlock to save changes.', 'error');
                    return false;
                }
                if (response && response.error === 'VAULT_TOO_LARGE') {
                    showToast('This vault is too large to save (40 MB limit).', 'error');
                    return false;
                }
                showToast('Could not save the vault.', 'error');
                return false;
            } catch (_) {
                showToast('Could not save the vault.', 'error');
                return false;
            } finally {
                vaultSaveInFlight = Math.max(0, vaultSaveInFlight - 1);
            }
        }

        function scheduleStaleVaultRefresh() {
            if (vaultStaleRefreshTimer) return;
            vaultStaleRefreshTimer = setTimeout(() => {
                vaultStaleRefreshTimer = null;
                if (!vault) return;
                void refreshVaultFromBackground('stale', { notify: false, force: true });
            }, 0);
        }

        function scheduleDeferredVaultRefresh() {
            const deferred = vaultDeferredUpdatedAt;
            if (deferred == null) return;
            if (!vault || vaultUpdatedAt == null || deferred <= vaultUpdatedAt) {
                vaultDeferredUpdatedAt = null;
                return;
            }
            setTimeout(() => {
                if (!vault || vaultUpdatedAt == null) {
                    vaultDeferredUpdatedAt = null;
                    return;
                }
                if (vaultDeferredUpdatedAt == null || vaultDeferredUpdatedAt <= vaultUpdatedAt) return;
                vaultDeferredUpdatedAt = null;
                void refreshVaultFromBackground('other-tab', { notify: false });
            }, 0);
        }

        function updateRefreshButton() {
            if (!refreshButton) return;
            refreshButton.disabled = !vault;
            refreshButton.classList.toggle('on', !!vaultSyncPending);
            refreshButton.title = vaultSyncPending ? 'Vault changed in another tab — refresh' : 'Refresh vault';
            refreshButton.setAttribute(
                'aria-label',
                vaultSyncPending ? 'Vault changed in another tab — refresh' : 'Refresh vault'
            );
        }

        async function refreshVaultFromBackground(reason, options) {
            const opts = options && typeof options === 'object' ? options : {};
            const notify = opts.notify !== false;
            const force = opts.force === true;

            if (!vault) return false;

            if (!force && editorView.classList.contains('active')) {
                vaultSyncPending = true;
                updateRefreshButton();
                showToast('Vault changed in another tab. Save/close and refresh.', 'info');
                return false;
            }

            if (vaultRefreshBusy) return false;
            vaultRefreshBusy = true;
            updateRefreshButton();

            try {
                const response = await send({ action: 'vault_get' });
                if (!vault) return false;

                if (response && response.ok) {
                    if (editorView.classList.contains('active') && !force) {
                        vaultSyncPending = true;
                        updateRefreshButton();
                        showToast('Vault changed in another tab. Save/close and refresh.', 'info');
                        return false;
                    }

                    const stamp = Number(response.updatedAt);
                    if (response.updatedAt != null
                        && Number.isFinite(stamp)
                        && vaultUpdatedAt != null
                        && stamp < vaultUpdatedAt) {
                        return true;
                    }

                    const wasEditing = editorView.classList.contains('active');
                    const deferredBefore = vaultDeferredUpdatedAt;
                    setVault(response.vault, response.updatedAt);
                    if (deferredBefore != null
                        && vaultUpdatedAt != null
                        && deferredBefore > vaultUpdatedAt) {
                        vaultDeferredUpdatedAt = deferredBefore;
                    }
                    if (wasEditing && force) closeEditor();
                    vaultSyncPending = false;
                    updateRefreshButton();
                    if (notify && reason === 'manual') {
                        showToast('Vault refreshed.', 'success');
                    }
                    void accountRefreshUsage();
                    if (accountSignedIn()) void accountRefreshStatus();
                    return true;
                }

                if (response && (response.error === 'LOCKED' || response.error === 'DEVICE_KEY_MISSING')) {
                    lockUI(false);
                    if (notify) showToast('Vault locked. Unlock to refresh.', 'error');
                    return false;
                }

                if (notify) showToast('Could not refresh the vault.', 'error');
                return false;
            } catch (_) {
                if (notify) showToast('Could not refresh the vault.', 'error');
                return false;
            } finally {
                vaultRefreshBusy = false;
                updateRefreshButton();
                scheduleDeferredVaultRefresh();
            }
        }

        function pushUndo() {
            if (!vault) return;
            undoStack.push(JSON.stringify(vault));
            if (undoStack.length > 20) undoStack.shift();
            lastVaultUndoAt = Date.now();
            updateUndoButton();
        }

        function updateUndoButton() {
            const vaultUndo = !!vault && undoStack.length > 0;
            const fillUndo = !!vault && fillUndoAvailable && lastFillUndoAt > 0;
            undoButton.disabled = !vaultUndo && !fillUndo;
            undoButton.title = 'Undo last action';
            undoButton.setAttribute('aria-label', 'Undo last action');
        }

        function restoreVaultSnapshot(snapshot, preferredProfileId) {
            if (!snapshot) return false;
            try {
                vault = normalizeVault(JSON.parse(snapshot));
            } catch (_) {
                return false;
            }
            const preferred = preferredProfileId || activeProfileId;
            activeProfileId = vault.profiles.some((profile) => profile.id === preferred)
                ? preferred
                : vault.profiles[0].id;
            persistActiveProfile();
            updateUndoButton();
            renderProfiles();
            return true;
        }

        async function undo() {
            if (!vault || !undoStack.length) return;
            const before = JSON.stringify(vault);
            const snapshot = undoStack.pop();
            let restored;
            try {
                restored = normalizeVault(JSON.parse(snapshot));
            } catch (_) {
                undoStack.push(snapshot);
                updateUndoButton();
                showToast('Could not restore the last change.', 'error');
                return;
            }

            vault = restored;
            if (!vault.profiles.some((profile) => profile.id === activeProfileId)) {
                activeProfileId = vault.profiles[0].id;
            }

            updateUndoButton();
            renderProfiles();
            renderVault();
            const saved = await persistVault();
            if (!saved) {
                if (vault) {
                    try {
                        vault = normalizeVault(JSON.parse(before));
                    } catch (_) {
                        /* Keep the restored snapshot if the previous state is unreadable. */
                    }
                    undoStack.push(snapshot);
                    updateUndoButton();
                    renderProfiles();
                    renderVault();
                }
                return;
            }
            if (!undoStack.length) lastVaultUndoAt = 0;
            updateUndoButton();
            showToast('Last change undone.', 'info');
        }

        async function undoLastAction() {
            if (!vault) return;

            const vaultUndo = undoStack.length > 0;
            const fillUndo = fillUndoAvailable && lastFillUndoAt > 0;

            if (!vaultUndo && !fillUndo) {
                showToast('Nothing to undo.', 'info');
                return;
            }

            /* The newest action wins. A page fill is only preferred when it is
             * at least as recent as the last vault edit. */
            if (fillUndo && (!vaultUndo || lastFillUndoAt >= lastVaultUndoAt)) {
                let response = null;
                try {
                    response = await send({ action: 'fill_undo_request' });
                } catch (_) {
                    response = null;
                }

                if (response && response.ok) {
                    const remaining = Math.max(0, Math.floor(Number(response.remaining) || 0));
                    lastFillUndoAt = remaining > 0 ? Date.now() : 0;
                    fillUndoAvailable = remaining > 0;
                    updateUndoButton();
                    showToast('Last drop undone.', 'success');
                    return;
                }

                /* Stale frame, expired entry or a disconnected field: fall
                 * back to the vault undo stack instead of blocking Undo. */
                lastFillUndoAt = 0;
                fillUndoAvailable = false;
                updateUndoButton();
            }

            if (undoStack.length) {
                await undo();
                return;
            }

            showToast('Nothing to undo.', 'info');
        }

        /* -------------------------------------------------------------- */
        /* profiles                                                       */
        /* -------------------------------------------------------------- */

        function renderProfiles() {
            if (!vault) {
                profileMenuBody.replaceChildren();
                closeProfileMenu();
                return;
            }

            const fragment = document.createDocumentFragment();

            vault.profiles.forEach((profile) => {
                const row = el('div', 'm-row');
                row.dataset.pid = profile.id;

                const name = el('button', 'm-name', profile.name);
                name.type = 'button';
                name.title = 'Switch to ' + profile.name;
                name.addEventListener('click', (event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    switchProfile(profile);
                });
                row.appendChild(name);

                const check = el('span', 'm-check');
                if (profile.id === activeProfileId) check.innerHTML = iconSvg('check');
                row.appendChild(check);

                const acts = el('span', 'm-acts');

                const rename = menuAction('pencil', 'Update profile', 'm-edit', () => {
                    closeProfileMenu();
                    renameProfile(profile);
                });
                acts.appendChild(rename);

                const exp = menuAction('download', 'Export this profile', 'm-exp', () => {
                    closeProfileMenu();
                    exportProfile(profile);
                });
                acts.appendChild(exp);

                const imp = menuAction('upload', 'Import into this profile', 'm-imp', () => {
                    closeProfileMenu();
                    importProfileInto(profile);
                });
                acts.appendChild(imp);

                const del = menuAction('trash', 'Delete profile', 'm-del', () => {
                    closeProfileMenu();
                    deleteProfile(profile);
                });
                if (vault.profiles.length < 2) {
                    del.disabled = true;
                    del.classList.add('disabled');
                    del.title = 'Keep at least one profile';
                }
                acts.appendChild(del);

                row.appendChild(acts);
                fragment.appendChild(row);
            });

            const update = el('button', 'm-new m-upd');
            update.type = 'button';
            update.innerHTML = iconSvg('pencil') + '<span>Update profile</span>';
            update.title = 'Update the active profile name';
            update.addEventListener('click', (event) => {
                event.preventDefault();
                const profile = activeProfile();
                closeProfileMenu();
                if (profile) renameProfile(profile);
            });
            fragment.appendChild(update);

            const add = el('button', 'm-new');
            add.type = 'button';
            add.innerHTML = iconSvg('plus') + '<span>Add profile</span>';
            add.addEventListener('click', (event) => {
                event.preventDefault();
                closeProfileMenu();
                addProfile();
            });
            fragment.appendChild(add);

            profileMenuBody.replaceChildren(fragment);
        }

        function menuAction(icon, title, className, handler) {
            const button = el('button', className);
            button.type = 'button';
            button.title = title;
            button.setAttribute('aria-label', title);
            button.innerHTML = iconSvg(icon);
            button.addEventListener('click', (event) => {
                event.preventDefault();
                event.stopPropagation();
                handler();
            });
            return button;
        }

        function openProfileMenu() {
            if (!vault || authView.classList.contains('active')) return;
            if (!profileMenu.hidden) {
                closeProfileMenu();
                return;
            }
            closeAccountSheet(true);
            renderProfiles();
            profileMenu.hidden = false;
            profileButton.classList.add('on');
            profileButton.setAttribute('aria-expanded', 'true');
            touchActivity();
        }

        function closeProfileMenu() {
            profileMenu.hidden = true;
            profileButton.classList.remove('on');
            profileButton.setAttribute('aria-expanded', 'false');
        }

        function switchProfile(profile) {
            if (!vault || !profile) return;
            closeProfileMenu();
            if (profile.id === activeProfileId) return;

            activeProfileId = profile.id;
            persistActiveProfile();
            if (editorView.classList.contains('active')) closeEditor();
            else renderVault();
            touchActivity();
        }

        function profileLimit() {
            if (accountPro()) return Infinity;
            const raw = accountLimits().profiles;
            if (raw == null || raw === '') return 2;
            const limit = Number(raw);
            if (!Number.isFinite(limit)) return 2;
            if (limit < 0) return Infinity;
            return Math.floor(limit);
        }

        async function addProfile() {
            if (!vault) return;

            if (vault.profiles.length >= profileLimit()) {
                accountOpen('plans', 'Free includes 2 profiles. Upgrade to Pro for unlimited profiles.');
                return;
            }

            const name = await askPrompt('New profile', 'Give this profile a name (Self, Papa, Client…).', 'New profile');
            if (name == null || !vault) return;

            const clean = String(name).trim().slice(0, 40);
            if (!clean) {
                showToast('Profile name cannot be empty.', 'error');
                return;
            }

            const previousActive = activeProfileId;
            pushUndo();
            const snapshot = undoStack[undoStack.length - 1];
            const profile = { id: genId('p'), name: clean, items: [] };
            vault.profiles.push(profile);
            activeProfileId = profile.id;
            renderProfiles();
            renderVault();
            const saved = await persistVault();
            if (!saved) {
                undoStack.pop();
                updateUndoButton();
                if (vault) {
                    restoreVaultSnapshot(snapshot, previousActive);
                    renderVault();
                }
                return;
            }
            persistActiveProfile();
            accountRender();
            showToast('Profile "' + clean + '" created.', 'success');
        }

        async function renameProfile(target) {
            if (!vault) return;
            const profile = target || activeProfile();
            if (!profile) return;

            const name = await askPrompt('Update profile', 'Enter a new display name (1-40 characters).', profile.name);
            if (name == null) return;

            const clean = String(name).trim();
            if (!clean) {
                showToast('Profile name cannot be empty.', 'error');
                return;
            }
            if (clean.length > 40) {
                showToast('Profile name must be 1-40 characters.', 'error');
                return;
            }

            const previousName = profile.name;
            pushUndo();
            profile.name = clean;
            renderProfiles();
            if (!await persistVault()) {
                if (vault && profile.name === clean) {
                    profile.name = previousName;
                    undoStack.pop();
                    updateUndoButton();
                    renderProfiles();
                }
                return;
            }
            showToast('Profile updated.', 'success');
        }

        async function deleteProfile(target) {
            if (!vault || vault.profiles.length < 2) return;
            const profile = target || activeProfile();
            if (!profile) return;

            const confirmed = await askConfirm(
                'Delete profile "' + profile.name + '" and all of its fields?',
                'Delete profile'
            );
            if (!confirmed || !vault) return;

            const previousActive = activeProfileId;
            pushUndo();
            const snapshot = undoStack[undoStack.length - 1];
            vault.profiles = vault.profiles.filter((item) => item.id !== profile.id);
            if (!vault.profiles.some((item) => item.id === activeProfileId)) {
                activeProfileId = vault.profiles[0].id;
            }
            renderProfiles();
            renderVault();
            const saved = await persistVault();
            if (!saved) {
                undoStack.pop();
                updateUndoButton();
                if (vault) {
                    restoreVaultSnapshot(snapshot, previousActive);
                    renderVault();
                }
                return;
            }
            persistActiveProfile();
            accountRender();
            showToast('Profile deleted.', 'info');
        }

        /* -------------------------------------------------------------- */
        /* per-profile encrypted backup                                   */
        /* -------------------------------------------------------------- */

        const PROFILE_BACKUP_ITERATIONS = 600000;
        let profileImportTargetId = null;

        function bytesToBase64(bytes) {
            let binary = '';
            for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
            return btoa(binary);
        }

        function base64ToBytes(value) {
            const binary = atob(String(value));
            const bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
            return bytes;
        }

        async function deriveBackupKey(password, salt, iterations) {
            const material = await crypto.subtle.importKey(
                'raw',
                new TextEncoder().encode(password),
                { name: 'PBKDF2' },
                false,
                ['deriveKey']
            );
            return crypto.subtle.deriveKey(
                { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
                material,
                { name: 'AES-GCM', length: 256 },
                false,
                ['encrypt', 'decrypt']
            );
        }

        function readProfileBackup(raw) {
            if (!raw || typeof raw !== 'object') return null;
            if (raw.kind !== 'profile-backup' || raw.v !== 1) return null;
            const kdf = raw.kdf;
            if (!kdf || kdf.name !== 'PBKDF2' || kdf.hash !== 'SHA-256') return null;
            if (typeof kdf.salt !== 'string' || !kdf.salt) return null;
            const iterations = Number(kdf.iterations);
            if (!Number.isInteger(iterations) || iterations < 100000 || iterations > 2000000) return null;
            if (typeof raw.iv !== 'string' || typeof raw.data !== 'string') return null;
            return raw;
        }

        async function encryptProfileBackup(profile, password) {
            const salt = crypto.getRandomValues(new Uint8Array(16));
            const iv = crypto.getRandomValues(new Uint8Array(12));
            const key = await deriveBackupKey(password, salt, PROFILE_BACKUP_ITERATIONS);
            const plaintext = new TextEncoder().encode(JSON.stringify({
                name: profile.name,
                items: profile.items
            }));
            const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext);

            return {
                app: 'Infotray',
                kind: 'profile-backup',
                v: 1,
                exportedAt: new Date().toISOString(),
                kdf: {
                    name: 'PBKDF2',
                    hash: 'SHA-256',
                    iterations: PROFILE_BACKUP_ITERATIONS,
                    salt: bytesToBase64(salt)
                },
                iv: bytesToBase64(iv),
                data: bytesToBase64(new Uint8Array(ciphertext))
            };
        }

        async function decryptProfileBackup(backup, password) {
            const key = await deriveBackupKey(
                password,
                base64ToBytes(backup.kdf.salt),
                Number(backup.kdf.iterations)
            );
            const plaintext = await crypto.subtle.decrypt(
                { name: 'AES-GCM', iv: base64ToBytes(backup.iv) },
                key,
                base64ToBytes(backup.data)
            );
            return JSON.parse(new TextDecoder().decode(plaintext));
        }

        function profileItemKey(item) {
            return [
                normalizeText(item.label),
                normalizeText(item.value),
                normalizeText(item.email),
                normalizeText(item.pass),
                normalizeText(item.file && item.file.name)
            ].join('|');
        }

        async function exportProfile(profile) {
            if (!vault || !profile) return;

            if (!profile.items.length) {
                showToast('This profile has no fields to export.', 'info');
                return;
            }

            const password = await askPrompt(
                'Backup password',
                'Encrypt the fields in "' + profile.name + '" with a password. Remember it — it cannot be recovered.',
                '',
                'password',
                'Backup password'
            );
            if (password == null) return;

            if (String(password).length < 8) {
                showToast('Use a backup password of at least 8 characters.', 'error');
                return;
            }

            try {
                const backup = await encryptProfileBackup(profile, String(password));
                if (!vault) return;
                const slug = String(profile.name)
                    .toLowerCase()
                    .replace(/[^a-z0-9]+/g, '-')
                    .replace(/^-+|-+$/g, '')
                    .slice(0, 30) || 'profile';
                const date = new Date().toISOString().slice(0, 10);
                downloadJson(backup, 'infotray-' + slug + '-' + date + '.json');
                showToast('Encrypted profile backup downloaded.', 'success');
            } catch (_) {
                showToast('Could not export this profile.', 'error');
            }
        }

        function importProfileInto(profile) {
            if (!vault || !profile) return;
            profileImportTargetId = profile.id;
            profileImportFile.value = '';
            profileImportFile.click();
        }

        async function importProfileFile(file) {
            if (!file) return;

            const target = vault && vault.profiles.find((profile) => profile.id === profileImportTargetId);
            if (!target) {
                showToast('Choose a profile first.', 'error');
                return;
            }

            let backup;
            try {
                backup = JSON.parse(await file.text());
            } catch (_) {
                showToast('That file is not a valid profile backup.', 'error');
                return;
            }

            if (!readProfileBackup(backup)) {
                showToast('That file is not an Infotray profile backup.', 'error');
                return;
            }

            const confirmed = await askConfirm(
                'Merge fields into "' + target.name + '"? Existing fields are kept.',
                'Import profile backup'
            );
            if (!confirmed) return;

            const password = await askPrompt(
                'Backup password',
                'Enter the password used when this profile was exported.',
                '',
                'password',
                'Backup password'
            );
            if (password == null) return;

            let data;
            try {
                data = await decryptProfileBackup(backup, String(password));
            } catch (_) {
                showToast('Wrong password or damaged backup file.', 'error');
                return;
            }
            if (!vault) return;

            const incoming = data && Array.isArray(data.items) ? data.items : [];
            const cleaned = incoming.map(sanitizeItem).filter(Boolean);
            if (!cleaned.length) {
                showToast('That backup contains no fields.', 'info');
                return;
            }

            const seen = new Set(target.items.map(profileItemKey));
            const additions = [];
            cleaned.forEach((item) => {
                const key = profileItemKey(item);
                if (seen.has(key)) return;
                seen.add(key);
                item.id = genId('i');
                item.useCount = 0;
                additions.push(item);
            });

            if (!additions.length) {
                showToast('Those fields are already in this profile.', 'info');
                return;
            }

            const targetId = target.id;
            pushUndo();
            const snapshot = undoStack[undoStack.length - 1];
            target.items.push(...additions);

            const saved = await persistVault();
            if (!saved) {
                undoStack.pop();
                updateUndoButton();
                if (vault) {
                    restoreVaultSnapshot(snapshot, activeProfileId);
                    if (targetId === activeProfileId) renderVault();
                }
                return;
            }

            if (targetId === activeProfileId) renderVault();
            const count = additions.length;
            showToast(count + (count === 1 ? ' field' : ' fields') + ' imported into "' + target.name + '".', 'success');
        }

        /* -------------------------------------------------------------- */
        /* rendering                                                      */
        /* -------------------------------------------------------------- */

        function categoryEntries() {
            const custom = vault && vault.settings && vault.settings.categories
                ? vault.settings.categories
                : DEFAULT_CATEGORIES;

            return [{ key: 'all', label: 'All' }].concat(
                CATEGORY_KEYS.map((key) => ({ key, label: custom[key] || DEFAULT_CATEGORIES[key] }))
            );
        }

        function renderTabs() {
            tabsContainer.replaceChildren();
            if (!vault) return;

            const profile = activeProfile();
            if (!profile) return;

            const categories = categoryEntries().filter((cat) => {
                // Keep the bar tidy: "Custom" only appears once the user saves a
                // custom field; empty categories still show for the core groups.
                if (cat.key === 'custom') {
                    return profile.items.some((item) => item.cat === 'custom');
                }
                return true;
            });

            categories.forEach((cat) => {
                const count = cat.key === 'all'
                    ? profile.items.length
                    : profile.items.filter((item) => item.cat === cat.key).length;

                const button = el('button', 'pill' + (currentTab === cat.key ? ' active' : ''));
                button.type = 'button';
                button.appendChild(document.createTextNode(cat.label + ' '));
                button.appendChild(el('b', '', String(count)));

                button.addEventListener('click', () => {
                    currentTab = cat.key;
                    renderTabs();
                    renderVault();
                    touchActivity();
                });
                button.addEventListener('dblclick', () => renameCategory(cat));

                tabsContainer.appendChild(button);
            });
        }

        async function renameCategory(cat) {
            if (!vault || cat.key === 'all') return;

            const name = await askPrompt(
                'Rename category',
                'This changes the label on the "' + cat.label + '" pill.',
                cat.label
            );
            if (name == null) return;

            const clean = String(name).trim().slice(0, 24);
            if (!clean) {
                showToast('Category name cannot be empty.', 'error');
                return;
            }

            if (!vault) return;
            pushUndo();
            const snapshot = undoStack[undoStack.length - 1];
            vault.settings.categories[cat.key] = clean;
            renderTabs();
            const saved = await persistVault();
            if (!saved) {
                undoStack.pop();
                updateUndoButton();
                if (vault) {
                    restoreVaultSnapshot(snapshot, activeProfileId);
                    renderTabs();
                    renderVault();
                }
                return;
            }
            showToast('Category renamed.', 'success');
        }

        function iconFor(item, variant) {
            if (variant === 'email') return { icon: 'mail', tone: 'violet' };
            if (variant === 'pass') return { icon: 'key', tone: 'amber' };

            const label = String(item.label || '').toLowerCase();

            if (/pass|pin\b|otp/.test(label)) return { icon: 'key', tone: 'amber' };
            if (/e-?mail|mail|username/.test(label)) return { icon: 'mail', tone: 'violet' };
            if (/phone|mobile|whats|tel\b/.test(label)) return { icon: 'phone', tone: 'teal' };
            if (/date|birth|dob|expiry|valid|due/.test(label)) return { icon: 'calendar', tone: 'orange' };
            if (/address|city|state|country|zip|pincode|pin code/.test(label)) return { icon: 'tag', tone: 'pink' };
            if (item.file || item.cat === 'docs') return { icon: 'file', tone: 'rose' };
            if (item.cat === 'custom') return { icon: 'message', tone: 'green' };
            if (item.cat === 'login') return { icon: 'key', tone: 'amber' };
            if (/name|full/.test(label)) return { icon: 'user', tone: 'slate' };

            return { icon: 'tag', tone: 'pink' };
        }

        function maskValue(value, kind) {
            const text = value == null ? '' : String(value);
            if (!text) return '—';
            if (revealValues) return text;
            if (kind === 'file') return text;
            return '••••••';
        }

        function searchText(item) {
            const parts = [item.label, item.value, item.email, item.pass];
            if (item.file && item.file.name) parts.push(item.file.name);
            return parts.filter(Boolean).join(' ').toLowerCase();
        }

        function rowEntries(item, index) {
            const domainOk = itemMatchesCurrentSite(item);

            if (item.type === 'creds') {
                return [
                    {
                        item, index, domainOk, first: true,
                        icon: 'mail', tone: 'violet', label: item.label, tag: 'email',
                        value: item.email || '', kind: 'email',
                        payload: {
                            value: item.email || '',
                            label: item.label + ' (Email)',
                            kind: 'email', icon: 'mail', tone: 'violet'
                        }
                    },
                    {
                        item, index, domainOk, first: false,
                        icon: 'key', tone: 'amber', label: item.label, tag: 'pass',
                        value: item.pass || '', kind: 'password',
                        payload: {
                            value: item.pass || '',
                            label: item.label + ' (Pass)',
                            kind: 'password', icon: 'key', tone: 'amber'
                        }
                    }
                ];
            }

            const meta = iconFor(item);
            const fileLabel = item.file
                ? (String(item.file.name || '').trim() || 'File')
                : '';
            const hasText = String(item.value || '').trim().length > 0;
            return [{
                item, index, domainOk,
                icon: meta.icon, tone: meta.tone, label: item.label,
                tag: item.file ? 'file' : '',
                value: item.file ? (hasText ? item.value : fileLabel) : (item.value || ''),
                kind: item.file ? 'file' : 'text',
                payload: {
                    value: item.value || '',
                    label: item.label,
                    kind: item.file ? 'file' : 'text',
                    file: item.file || null,
                    icon: meta.icon, tone: meta.tone
                }
            }];
        }

        function makeIconButton(icon, title, handler) {
            const button = el('button');
            button.type = 'button';
            button.title = title;
            button.setAttribute('aria-label', title);
            button.innerHTML = iconSvg(icon);
            button.addEventListener('click', (event) => {
                event.preventDefault();
                event.stopPropagation();
                handler();
            });
            return button;
        }

        // Keyboard equivalent of a drag: focus a row, press Enter to copy its
        // value, then paste it into the page. execCommand is used because the
        // Clipboard API is unavailable in non-secure page contexts.
        function copyText(text) {
            if (!text) return false;
            try {
                const area = document.createElement('textarea');
                area.value = text;
                area.setAttribute('readonly', '');
                area.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;padding:0;border:0;opacity:0;pointer-events:none;';
                shadow.appendChild(area);
                area.select();
                const ok = document.execCommand('copy');
                area.remove();
                if (ok) return true;
            } catch (_) { /* fall through */ }

            try {
                if (navigator.clipboard && navigator.clipboard.writeText) {
                    navigator.clipboard.writeText(text).catch(() => {});
                    return true;
                }
            } catch (_) { /* ignore */ }
            return false;
        }

        function buildRow(entry) {
            const row = el('div', 'r');
            if (entry.item.pinned) row.classList.add('pinned');
            if (!entry.domainOk) {
                row.classList.add('locked');
                row.title = 'Locked to ' + (entry.item.domains || []).join(', ');
            }

            const ico = el('span', 'r-ico');
            ico.dataset.tone = entry.tone;
            ico.innerHTML = iconSvg(entry.icon);

            const main = el('span', 'r-main');
            const top = el('span', 'r-top');
            top.appendChild(el('span', 'r-label', entry.label));
            if (entry.tag) top.appendChild(el('span', 'r-tag', entry.tag));
            main.appendChild(top);

            const shown = maskValue(entry.value, entry.kind);
            main.appendChild(el('span', 'r-val' + (shown.charAt(0) === '\u2022' ? ' masked' : ''), shown));

            row.appendChild(ico);
            row.appendChild(main);

            if (entry.item.pinned && entry.first !== false) {
                const pin = el('span', 'r-pin');
                pin.innerHTML = iconSvg('star', true);
                row.appendChild(pin);
            }

            const acts = el('span', 'r-acts');
            acts.appendChild(makeIconButton(revealValues ? 'eyeOff' : 'eye', revealValues ? 'Hide' : 'Reveal', () => {
                revealValues = !revealValues;
                syncReveal();
                renderVault();
            }));
            acts.appendChild(makeIconButton('pencil', 'Edit', () => openEditor(entry.index)));
            acts.appendChild(makeIconButton('trash', 'Delete', () => deleteItem(entry.index)));
            row.appendChild(acts);

            row.addEventListener('mousedown', (event) => {
                if (event.button !== 0) return;
                if (event.target.closest('button')) return;
                try { row.focus({ preventScroll: true }); } catch (_) { /* ignore */ }
                beginDrag(event, entry.payload, entry.item, entry.domainOk);
            });

            row.tabIndex = 0;
            row.setAttribute('role', 'button');
            row.setAttribute('aria-label', entry.kind === 'file'
                ? entry.label + ', attached file. Drag it onto a file field.'
                : entry.payload.label + '. Press Enter to copy.');

            row.addEventListener('keydown', (event) => {
                if (event.target !== row) return;
                if (event.key !== 'Enter' && event.key !== ' ') return;
                event.preventDefault();

                if (entry.kind === 'file') {
                    showToast('Attached files can only be dragged onto a file field.', 'info');
                    return;
                }

                const value = String(entry.payload.value || '');
                if (!value) {
                    showToast('Nothing to copy for "' + entry.payload.label + '".', 'error');
                    return;
                }

                if (copyText(value)) showToast('Copied "' + entry.payload.label + '".', 'success');
                else showToast('Could not copy to the clipboard.', 'error');
            });

            return row;
        }

        // Keep keyboard focus inside the tray after actions re-render the list,
        // so Escape and Tab keep working without stealing focus from the page.
        function settleTrayFocus() {
            if (!isOpen) return;
            if (shadow.activeElement) return;
            try { tray.focus({ preventScroll: true }); } catch (_) { /* ignore */ }
        }

        function renderVault() {
            if (!vault) {
                vaultView.replaceChildren();
                renderTabs();
                return;
            }
            const profile = activeProfile();
            if (!profile) return;

            if (currentTab !== 'all' && !CATEGORY_KEYS.includes(currentTab)) currentTab = 'all';
            renderTabs();

            const previousScroll = vaultView.scrollTop;

            let visible = profile.items.map((item, index) => ({ item, index }));
            if (currentTab !== 'all') visible = visible.filter(({ item }) => item.cat === currentTab);

            visible.sort((a, b) => (Number(b.item.pinned) - Number(a.item.pinned))
                || (b.item.useCount - a.item.useCount)
                || a.item.label.localeCompare(b.item.label));

            vaultView.replaceChildren();

            if (!visible.length) {
                const empty = el('div', 'it-empty');
                empty.appendChild(el('strong', '', currentTab === 'all' ? 'No fields yet' : 'Nothing in this category'));
                empty.appendChild(el('span', '', 'Add a field with + New field, then drag it onto any form input.'));
                vaultView.appendChild(empty);
                settleTrayFocus();
                return;
            }

            const fragment = document.createDocumentFragment();
            visible.forEach(({ item, index }) => {
                rowEntries(item, index).forEach((entry) => fragment.appendChild(buildRow(entry)));
            });
            vaultView.appendChild(fragment);
            vaultView.scrollTop = previousScroll;
            settleTrayFocus();
        }

        function closeEditor() {
            editingIndex = -1;
            setView('vault');
            renderVault();
        }

        function editorHasDraft() {
            const pairs = pairsContainer.querySelectorAll('.it-pair');
            for (let i = 0; i < pairs.length; i += 1) {
                const pair = pairs[i];
                const label = pair.querySelector('.pair-label');
                const value = pair.querySelector('.pair-value');
                const state = pairFileStates.get(pair);
                if ((label && label.value.trim())
                    || (value && value.value.trim())
                    || (state && state.file)) {
                    return true;
                }
            }
            return false;
        }

        function updatePairRemoveButtons() {
            const pairs = pairsContainer.querySelectorAll('.it-pair');
            pairs.forEach((pair) => {
                const button = pair.querySelector('.pair-rm');
                if (button) button.hidden = pairs.length <= 1;
            });
        }

        const pairFileStates = new WeakMap();

        function fieldLimit() {
            if (accountPro()) return Infinity;
            if (!accountSignedIn()) return 2;
            const raw = accountLimits().savedFields;
            if (raw == null || raw === '') return 10;
            const limit = Number(raw);
            if (!Number.isFinite(limit)) return 10;
            if (limit < 0) return Infinity;
            return Math.floor(limit);
        }

        function totalFieldCount() {
            if (!vault) return 0;
            return vault.profiles.reduce((sum, profile) => sum + profile.items.length, 0);
        }

        function editorNewPairCount() {
            const count = pairsContainer.querySelectorAll('.it-pair').length;
            const profile = activeProfile();
            const editing = profile && editingIndex >= 0 && editingIndex < profile.items.length;
            return Math.max(0, count - (editing ? 1 : 0));
        }

        function blockNewFields() {
            if (accountSignedIn()) {
                accountOpen('plans', 'You have reached the Free plan limit of 10 saved fields. Upgrade to Pro for unlimited fields.');
            } else {
                accountOpen('login', 'Sign in with Google to add more than 2 fields.');
            }
        }

        function attachmentLimit() {
            const raw = accountLimits().attachments;
            if (raw == null || raw === '') return 10;
            const limit = Number(raw);
            if (!Number.isFinite(limit) || limit < 0) return 10;
            return Math.floor(limit);
        }

        function attachmentMaxMb() {
            const limit = Number(accountLimits().attachmentMb);
            return Number.isFinite(limit) && limit > 0
                ? limit
                : MAX_FILE_BYTES / (1024 * 1024);
        }

        function totalAttachmentCount() {
            let count = 0;
            if (vault) {
                count += vault.profiles.reduce(
                    (sum, profile) => sum + profile.items.filter((item) => !!item.file).length,
                    0
                );
            }
            pairsContainer.querySelectorAll('.it-pair').forEach((pair) => {
                const state = pairFileStates.get(pair);
                if (state && state.file && !state.stored) count += 1;
            });
            return count;
        }

        function createPair(values) {
            const data = values || {};
            const storedFile = data.file && typeof data.file === 'object' && data.file.dataUrl
                ? data.file
                : null;
            const fileState = {
                file: storedFile,
                stored: !!storedFile,
                reading: false,
                token: 0
            };

            const pair = el('div', 'it-pair');

            const labelGroup = el('div', 'it-input-group');
            const head = el('div', 'pair-head');
            head.appendChild(el('label', '', 'Label'));

            const remove = el('button', 'pair-rm', '✕');
            remove.type = 'button';
            remove.title = 'Remove field';
            remove.setAttribute('aria-label', 'Remove field');
            remove.addEventListener('click', (event) => {
                event.preventDefault();
                if (pairsContainer.querySelectorAll('.it-pair').length <= 1) return;
                pair.remove();
                updatePairRemoveButtons();
                const next = pairsContainer.querySelector('.pair-label');
                if (next) next.focus();
            });
            head.appendChild(remove);
            labelGroup.appendChild(head);

            const label = el('input', 'it-input pair-label');
            label.type = 'text';
            label.placeholder = 'e.g. College Portal';
            label.autocomplete = 'off';
            label.spellcheck = false;
            label.value = data.label || '';
            labelGroup.appendChild(label);
            pair.appendChild(labelGroup);

            const valueGroup = el('div', 'it-input-group');
            valueGroup.appendChild(el('label', '', 'Value'));
            const value = el('textarea', 'it-input pair-value');
            value.rows = 2;
            value.placeholder = 'The value to fill';
            value.value = data.value || '';
            valueGroup.appendChild(value);
            pair.appendChild(valueGroup);

            const fileGroup = el('div', 'it-input-group');
            fileGroup.appendChild(el('label', '', 'Attachment'));
            const fileRow = el('div', 'it-file-row');

            const attach = el('button', 'it-file-btn', 'Attach file (Pro)');
            attach.type = 'button';
            attach.title = 'Attach a file to this field';

            const fileInput = el('input', 'it-hidden');
            fileInput.type = 'file';

            const fileName = el('span', 'it-file-name');
            const fileRemove = el('button', 'it-file-remove', '✕');
            fileRemove.type = 'button';
            fileRemove.title = 'Remove attached file';
            fileRemove.setAttribute('aria-label', 'Remove attached file');

            const refreshFile = () => {
                fileName.textContent = fileState.reading
                    ? 'Reading file…'
                    : (fileState.file ? (fileState.file.name || 'File') : 'No file attached');
                fileRemove.hidden = !fileState.file && !fileState.reading;
            };

            attach.addEventListener('click', (event) => {
                event.preventDefault();
                if (!accountPro()) {
                    accountOpen('plans', 'File uploads are a Pro feature.');
                    return;
                }
                fileInput.value = '';
                fileInput.click();
            });

            fileRemove.addEventListener('click', (event) => {
                event.preventDefault();
                fileState.token += 1;
                fileState.reading = false;
                fileState.file = null;
                fileInput.value = '';
                refreshFile();
            });

            fileInput.addEventListener('change', () => {
                const file = fileInput.files && fileInput.files[0];
                fileInput.value = '';
                if (!file) return;

                if (!accountPro()) {
                    accountOpen('plans', 'File uploads are a Pro feature.');
                    return;
                }

                const maxMb = attachmentMaxMb();
                if (file.size > maxMb * 1024 * 1024) {
                    showToast('Attach a file up to ' + maxMb + ' MB.', 'error');
                    return;
                }

                const replacing = !!fileState.file || fileState.stored;
                if (!replacing && totalAttachmentCount() >= attachmentLimit()) {
                    showToast('You can attach up to ' + attachmentLimit() + ' files.', 'error');
                    return;
                }

                const reader = new FileReader();
                const token = fileState.token + 1;
                fileState.token = token;
                fileState.reading = true;
                refreshFile();

                reader.onload = () => {
                    if (token !== fileState.token) return;
                    fileState.reading = false;
                    const dataUrl = typeof reader.result === 'string' ? reader.result : '';
                    if (!/^data:[^,]*;base64,/i.test(dataUrl)) {
                        showToast('That file could not be attached.', 'error');
                        refreshFile();
                        return;
                    }
                    fileState.file = {
                        name: String(file.name || 'file').slice(0, 200),
                        type: String(file.type || ''),
                        dataUrl
                    };
                    refreshFile();
                };
                reader.onerror = () => {
                    if (token !== fileState.token) return;
                    fileState.reading = false;
                    refreshFile();
                    showToast('That file could not be read.', 'error');
                };
                reader.readAsDataURL(file);
            });

            fileRow.appendChild(attach);
            fileRow.appendChild(fileName);
            fileRow.appendChild(fileRemove);
            fileRow.appendChild(fileInput);
            fileGroup.appendChild(fileRow);
            pair.appendChild(fileGroup);

            pairsContainer.appendChild(pair);
            pairFileStates.set(pair, fileState);
            refreshFile();
            updatePairRemoveButtons();

            return { pair, label, value };
        }

        function resetPairs(values) {
            pairsContainer.replaceChildren();
            return createPair(values);
        }

        function openEditor(index) {
            if (!vault) return;

            const profile = activeProfile();
            if (!profile) return;

            const wantsNew = typeof index !== 'number'
                || index < 0
                || index >= profile.items.length;
            if (wantsNew && totalFieldCount() >= fieldLimit()) {
                blockNewFields();
                return;
            }

            editingIndex = wantsNew ? -1 : index;
            const item = editingIndex >= 0 ? profile.items[editingIndex] : null;

            showEditorError('');
            const first = resetPairs(item ? {
                label: item.label || '',
                value: item.type === 'creds' ? (item.pass || '') : (item.value || ''),
                file: item.file || null
            } : null);

            setView('editor');
            first.label.focus();
        }

        async function saveEditor(options) {
            const opts = options && typeof options === 'object' ? options : {};
            const autoLockDraft = opts.autoLockDraft === true;

            if (!vault) return false;

            const profile = activeProfile();
            if (!profile) return false;

            showEditorError('');

            const pairs = Array.from(pairsContainer.querySelectorAll('.it-pair')).map((pair) => ({
                el: pair,
                label: pair.querySelector('.pair-label'),
                value: pair.querySelector('.pair-value')
            }));

            const readingFile = pairs.some((pair) => {
                const state = pairFileStates.get(pair.el);
                return !!(state && state.reading);
            });
            if (readingFile) {
                showEditorError('Wait for the attached file to finish loading.');
                return false;
            }

            const read = (pair) => {
                const state = pairFileStates.get(pair.el);
                return {
                    label: pair.label.value.trim(),
                    value: pair.value.value,
                    file: state && state.file ? state.file : null
                };
            };

            const editing = editingIndex >= 0 && editingIndex < profile.items.length;
            const primary = pairs.length ? read(pairs[0]) : { label: '', value: '', file: null };

            const fresh = pairs.slice(editing ? 1 : 0)
                .map(read)
                .filter((pair) => pair.label || pair.value || pair.file);

            if (fresh.length && totalFieldCount() + fresh.length > fieldLimit()) {
                blockNewFields();
                return false;
            }

            const previousItem = editing ? profile.items[editingIndex] : null;
            const addsOrReplacesFile = fresh.some((pair) => !!pair.file)
                || (!!previousItem && !!primary.file && (!previousItem.file
                    || primary.file.dataUrl !== previousItem.file.dataUrl));
            const addsNewFile = fresh.some((pair) => !!pair.file)
                || (!!previousItem && !!primary.file && !previousItem.file);

            if (addsOrReplacesFile && !accountPro()) {
                accountOpen('plans', 'File uploads are a Pro feature.');
                return false;
            }

            if (addsNewFile && totalAttachmentCount() > attachmentLimit()) {
                showToast('You can attach up to ' + attachmentLimit() + ' files.', 'error');
                return false;
            }

            if (editing && !primary.label) {
                showEditorError('Label is required.');
                if (pairs[0]) pairs[0].label.focus();
                return false;
            }

            for (let i = 0; i < fresh.length; i += 1) {
                if (!fresh[i].label) {
                    showEditorError('Every field needs a label, and a value or a file.');
                    const node = pairs[(editing ? i + 1 : i)].label;
                    if (node) node.focus();
                    return false;
                }
                if (!fresh[i].value.trim() && !fresh[i].file) {
                    showEditorError('Every field needs a label, and a value or a file.');
                    const node = pairs[(editing ? i + 1 : i)].value;
                    if (node) node.focus();
                    return false;
                }
            }

            if (!editing && !fresh.length) {
                showEditorError('Add a label and a value first.');
                if (pairs[0]) pairs[0].label.focus();
                return false;
            }

            if (!editing && fresh.length === 1) {
                if (!fresh[0].label) {
                    showEditorError('Label is required.');
                    if (pairs[0]) pairs[0].label.focus();
                    return false;
                }
                if (!fresh[0].value.trim() && !fresh[0].file) {
                    showEditorError('Value is required.');
                    if (pairs[0]) pairs[0].value.focus();
                    return false;
                }
            }

            const fallbackCat = currentTab !== 'all' && CATEGORY_KEYS.includes(currentTab)
                ? currentTab
                : 'personal';

            pushUndo();
            const snapshot = undoStack[undoStack.length - 1];
            let savedCount = 0;

            if (editing) {
                const previous = profile.items[editingIndex];
                const base = Object.assign({}, previous, {
                    label: primary.label
                });
                if (previous.type === 'creds') base.pass = primary.value;
                else base.value = primary.value;
                if (primary.file) base.file = primary.file;
                else delete base.file;

                const stored = sanitizeItem(base);
                if (!stored) {
                    undoStack.pop();
                    updateUndoButton();
                    showEditorError('That field could not be saved.');
                    return false;
                }

                stored.id = previous.id;
                stored.useCount = Number.isFinite(Number(previous.useCount))
                    ? Math.max(0, Math.min(1000000, Math.floor(Number(previous.useCount))))
                    : 0;
                profile.items[editingIndex] = stored;
                savedCount += 1;

                fresh.forEach((pair) => {
                    const extra = sanitizeItem({
                        label: pair.label,
                        value: pair.value,
                        cat: previous.cat || fallbackCat,
                        pinned: false,
                        file: pair.file || undefined
                    });
                    if (!extra) return;
                    extra.useCount = 0;
                    profile.items.push(extra);
                    savedCount += 1;
                });
            } else {
                fresh.forEach((pair) => {
                    const item = sanitizeItem({
                        label: pair.label,
                        value: pair.value,
                        cat: fallbackCat,
                        pinned: false,
                        file: pair.file || undefined
                    });
                    if (!item) return;
                    item.useCount = 0;
                    profile.items.push(item);
                    savedCount += 1;
                });
            }

            if (!savedCount) {
                undoStack.pop();
                updateUndoButton();
                showEditorError('Nothing to save.');
                return false;
            }

            const saved = await persistVault();
            if (!saved) {
                undoStack.pop();
                updateUndoButton();
                if (vault) restoreVaultSnapshot(snapshot, activeProfileId);
                return false;
            }

            editingIndex = -1;
            setView('vault');
            renderVault();
            accountRender();
            if (!autoLockDraft) {
                showToast(savedCount === 1 ? 'Field saved.' : savedCount + ' fields saved.', 'success');
            }
            return true;
        }

        async function deleteItem(index) {
            if (!vault) return;
            const profile = activeProfile();
            if (!profile) return;
            const item = profile.items[index];
            if (!item) return;

            const confirmed = await askConfirm('Delete "' + item.label + '" from this profile?', 'Delete field');
            if (!confirmed || !vault) return;

            pushUndo();
            profile.items.splice(index, 1);
            renderVault();

            const saved = await persistVault();
            if (!saved) {
                const snapshot = undoStack.pop();
                if (snapshot) {
                    vault = normalizeVault(JSON.parse(snapshot));
                    renderProfiles();
                    renderVault();
                }
                updateUndoButton();
                return;
            }

            showToast('Field deleted. Use Undo to restore it.', 'info');
            accountRender();
        }

        /* -------------------------------------------------------------- */
        /* drag and drop (mouse events only)                              */
        /* -------------------------------------------------------------- */

        function cleanupDragListeners() {
            if (dragMoveHandler) window.removeEventListener('mousemove', dragMoveHandler, true);
            if (dragUpHandler) window.removeEventListener('mouseup', dragUpHandler, true);
            if (dragKeyHandler) window.removeEventListener('keydown', dragKeyHandler, true);
            if (preventSelectionHandler) document.removeEventListener('selectstart', preventSelectionHandler, true);

            dragMoveHandler = null;
            dragUpHandler = null;
            dragKeyHandler = null;
            preventSelectionHandler = null;
        }

        function endDragVisuals() {
            ghost.classList.remove('show');
            root.classList.remove('it-dragging');
            pendingDrag = null;
            cleanupDragListeners();
        }

        function cancelDrag() {
            if (!pendingDrag) {
                endDragVisuals();
                return;
            }

            const session = pendingDrag.session;
            const active = pendingDrag.active;
            endDragVisuals();

            if (active) {
                agent.onDragEnd(session);
                send({
                    action: 'it_relay',
                    payload: { action: 'it_drag_end', session }
                }).catch(() => {});
            }
        }

        function isSensitivePayload(payload) {
            if (!payload) return false;
            /* SECURITY: any drag that carries a file needs site confirmation,
             * even when its label does not look like a credential. */
            if (payload.kind === 'file' || payload.file) return true;
            if (payload.kind === 'password' || payload.kind === 'email') return true;
            return /pass|login|email|user/i.test(String(payload.label || ''));
        }

        function currentHost() {
            try {
                return String(location.hostname || '');
            } catch (_) {
                return '';
            }
        }

        async function confirmSensitiveDrop(payload, fileTarget) {
            if (!fileTarget && !isSensitivePayload(payload)) return true;

            const host = currentHost();
            if (!host) return true;
            if (approvedDropHosts.has(host)) return true;

            if (siteApprovalMode === 'never') {
                showToast('Site approvals are set to Never ask. Sensitive and file drops are blocked on this site.', 'error');
                return false;
            }

            if (siteApprovalMode === 'auto') {
                approvedDropHosts.add(host);
                return true;
            }

            if (dropPromptOpen) return false;

            dropPromptOpen = true;
            try {
                /* First credential or file drop on a site in this page load
                 * asks for consent, so a malicious/typo'd page cannot silently
                 * receive a password or attachment. Approval lasts until the
                 * page is reloaded. */
                const isFileDrop = !!fileTarget || (payload && (payload.kind === 'file' || !!payload.file));
                const ok = await askConfirm(
                    (isFileDrop ? 'Attach this file on "' : 'Fill this credential on "') +
                        host + '"? Only continue if you trust this site.',
                    'Fill on this site'
                );
                if (ok) approvedDropHosts.add(host);
                return !!ok;
            } finally {
                dropPromptOpen = false;
            }
        }

        function dragLimit() {
            if (accountPro()) return Infinity;
            const raw = accountLimits().dragDrops;
            if (raw == null || raw === '') return 50;
            const limit = Number(raw);
            if (!Number.isFinite(limit)) return 50;
            if (limit < 0) return Infinity;
            return Math.floor(limit);
        }

        function trackDragSession(session) {
            if (!session) return;
            dragFillSessions.add(session);
            setTimeout(() => dragFillSessions.delete(session), 20000);
        }

        function recordDragFill() {
            usageState.drags = Math.max(0, Math.floor(Number(usageState.drags) || 0)) + 1;
            accountRender();
            send({ action: 'usage_increment', counter: 'drags' }).then((result) => {
                const usage = result && result.ok ? result.usage : null;
                if (usage) {
                    const drags = Number(usage.drags);
                    if (Number.isFinite(drags)) {
                        usageState.drags = Math.max(0, Math.floor(drags));
                    }
                }
                accountRender();
            }).catch(() => {
                /* keep the optimistic count until the next usage sync */
            });
        }

        function beginDrag(event, payload, item, domainOk) {
            if (!vault) return;
            if (!domainOk) {
                showToast('Locked to ' + (item.domains || []).join(', ') + '. Open that site to drag it.', 'error');
                return;
            }
            if (usageState.drags >= dragLimit()) {
                event.preventDefault();
                showToast('You have used all 50 Free drag-and-drop fills.', 'error');
                accountOpen('plans', 'You have used all 50 Free drag-and-drop fills. Upgrade to Pro for unlimited drag-to-fill.');
                return;
            }
            if (pendingDrag) return;

            event.preventDefault();
            event.stopPropagation();

            pendingDrag = {
                startX: event.clientX,
                startY: event.clientY,
                session: genId('drag'),
                payload,
                active: false
            };

            dragMoveHandler = (moveEvent) => {
                if (!pendingDrag) return;
                const dx = moveEvent.clientX - pendingDrag.startX;
                const dy = moveEvent.clientY - pendingDrag.startY;

                if (!pendingDrag.active && Math.hypot(dx, dy) >= DRAG_THRESHOLD) {
                    pendingDrag.active = true;
                    trackDragSession(pendingDrag.session);

                    ghostIcon.dataset.tone = payload.tone || 'slate';
                    ghostIcon.innerHTML = iconSvg(payload.icon || 'tag');
                    ghostLabel.textContent = payload.label || 'Field';
                    ghostValue.textContent = maskValue(payload.value, payload.kind);

                    ghost.classList.add('show');
                    root.classList.add('it-dragging');
                    ghost.style.left = (moveEvent.clientX - ghost.offsetWidth / 2) + 'px';
                    ghost.style.top = (moveEvent.clientY - ghost.offsetHeight / 2) + 'px';
                    ensureGhostGlass();

                    agent.onDragStart(pendingDrag.session);
                    send({
                        action: 'it_relay',
                        payload: { action: 'it_drag_start', session: pendingDrag.session }
                    }).catch(() => {});
                }

                if (pendingDrag.active) {
                    ghost.style.left = (moveEvent.clientX - ghost.offsetWidth / 2) + 'px';
                    ghost.style.top = (moveEvent.clientY - ghost.offsetHeight / 2) + 'px';
                    agent.updatePosition(moveEvent.clientX, moveEvent.clientY);
                }
            };

            dragUpHandler = async (upEvent) => {
                if (!pendingDrag) return;
                const active = pendingDrag.active;
                const session = pendingDrag.session;
                const dragPayload = pendingDrag.payload;

                endDragVisuals();

                if (!active) return;

                agent.updatePosition(upEvent.clientX, upEvent.clientY);

                const dropTarget = findFillableAt(upEvent.clientX, upEvent.clientY);
                const isFileTarget = !!(dropTarget
                    && dropTarget.tagName
                    && dropTarget.tagName.toLowerCase() === 'input'
                    && String(dropTarget.type).toLowerCase() === 'file');
                if (!(await confirmSensitiveDrop(dragPayload, isFileTarget))) {
                    agent.onDragEnd(session);
                    send({
                        action: 'it_relay',
                        payload: { action: 'it_drag_end', session }
                    }).catch(() => {});
                    return;
                }

                if (dragPayload && dragPayload.file) {
                    agent.updatePosition(upEvent.clientX, upEvent.clientY);
                }

                agent.onDrop({ session, payload: dragPayload }).then((result) => {
                    if (!result || !result.handled) {
                        // If the pointer is not over a field in this frame, iframes will handle it.
                    }
                }).catch(() => {});

                send({
                    action: 'it_relay',
                    payload: { action: 'it_frame_drop', session, payload: dragPayload }
                }).catch(() => {
                    agent.fillAt(upEvent.clientX, upEvent.clientY, dragPayload, session);
                });
            };

            dragKeyHandler = (keyEvent) => {
                if (keyEvent.key === 'Escape') {
                    keyEvent.preventDefault();
                    cancelDrag();
                }
            };

            preventSelectionHandler = (selectionEvent) => {
                selectionEvent.preventDefault();
            };

            window.addEventListener('mousemove', dragMoveHandler, true);
            window.addEventListener('mouseup', dragUpHandler, true);
            window.addEventListener('keydown', dragKeyHandler, true);
            document.addEventListener('selectstart', preventSelectionHandler, true);
        }

        function bumpUsage(label) {
            if (!vault || !label) return;
            const profile = activeProfile();
            if (!profile) return;

            let match = null;
            if (/ \(email\)$/i.test(label)) {
                match = profile.items.find((item) => item.type === 'creds'
                    && (item.label + ' (Email)').toLowerCase() === label.toLowerCase());
            } else if (/ \(pass\)$/i.test(label)) {
                match = profile.items.find((item) => item.type === 'creds'
                    && (item.label + ' (Pass)').toLowerCase() === label.toLowerCase());
            } else {
                match = profile.items.find((item) => item.type !== 'creds'
                    && item.label.toLowerCase() === label.toLowerCase());
            }
            if (!match) return;

            match.useCount = Math.min(1000000, (match.useCount || 0) + 1);
            renderVault();
            persistVault().catch(() => {});
        }

        function showFillResult(message) {
            if (!message) return;

            if (message.ok) {
                const at = Number(message.at);
                const stamp = Number.isFinite(at) && at > 0 ? Math.min(at, Date.now()) : Date.now();
                lastFillUndoAt = Math.max(lastFillUndoAt, stamp);
                fillUndoAvailable = true;
                updateUndoButton();
            }

            if (message.session === fillResultSession) return;
            fillResultSession = message.session;

            const dragSession = !!message.session && dragFillSessions.has(message.session);
            if (message.session) dragFillSessions.delete(message.session);

            if (message.ok) bumpUsage(message.label);
            if (message.ok && dragSession) recordDragFill();

            const label = message.label ? '"' + message.label + '"' : 'field';

            if (message.ok) {
                showToast('Filled ' + label + '.', 'success');
                return;
            }

            const reasons = {
                'no-file': 'No file is attached to this field.',
                'file-target-required': 'Drop the file on a file upload control.',
                'not-matched': 'Could not match that value to the field options.',
                'not-a-field': 'Drop onto a form field.',
                'not-supported': 'That field cannot be filled automatically.'
            };

            showToast(reasons[message.reason] || 'Could not fill that field.', 'error');
        }

        /* -------------------------------------------------------------- */
        /* import / export                                                */
        /* -------------------------------------------------------------- */

        function downloadJson(value, filename) {
            const blob = new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const anchor = document.createElement('a');
            anchor.href = url;
            anchor.download = filename;
            anchor.style.display = 'none';
            shadow.appendChild(anchor);
            anchor.click();
            anchor.remove();
            setTimeout(() => URL.revokeObjectURL(url), 5000);
        }

        async function exportVault() {
            if (!vault) return;

            const saved = await persistVault();
            if (!saved) return;

            try {
                const response = await send({ action: 'vault_export' });
                if (!response || response.error) {
                    showToast(response && response.error === 'LOCKED'
                        ? 'Unlock the vault before exporting.'
                        : 'Could not export the backup.', 'error');
                    return;
                }

                const date = new Date().toISOString().slice(0, 10);
                downloadJson(response.backup, 'infotray-encrypted-backup-' + date + '.json');
                showToast('Encrypted backup downloaded. Keep the password safe.', 'success');
            } catch (_) {
                showToast('Could not export the backup.', 'error');
            }
        }

        async function importVaultFile(file) {
            if (!file) return;

            let backup;
            try {
                const text = await file.text();
                backup = JSON.parse(text);
            } catch (_) {
                showToast('That file is not a valid Infotray backup.', 'error');
                return;
            }

            if (!backup || !backup.blob || backup.kind !== 'encrypted-vault') {
                if (!backup || typeof backup !== 'object' || !backup.kdf) {
                    showToast('That file is not a valid Infotray backup.', 'error');
                    return;
                }
            }

            const confirmed = await askConfirm(
                'Importing a backup replaces the vault in this browser. Continue?',
                'Import encrypted backup'
            );
            if (!confirmed) return;

            const password = await askPrompt(
                'Backup password',
                'Enter the master password that was used for this backup.',
                '',
                'password',
                'Backup password'
            );
            if (password == null) return;

            try {
                const response = await send({
                    action: 'vault_import',
                    backup: backup,
                    password
                });

                if (!response || response.error) {
                    if (response && response.error === 'BAD_PASSWORD') {
                        showToast('Wrong password for this backup.', 'error');
                    } else if (response && response.error === 'BAD_BACKUP') {
                        showToast('That backup file is not valid.', 'error');
                    } else if (response && response.error === 'VAULT_TOO_LARGE') {
                        showToast('That backup is too large to import (40 MB limit).', 'error');
                    } else {
                        showToast('Could not import the backup.', 'error');
                    }
                    return;
                }
                if (!vault) return;

                setVault(response.vault, response.updatedAt);
                setView('vault');
                touchActivity();
                showToast('Encrypted backup imported.', 'success');
            } catch (_) {
                showToast('Could not import the backup.', 'error');
            }
        }

        const ACCOUNT_VIEWS = ['home', 'settings', 'effects', 'login', 'referral', 'plans', 'bug', 'about'];
        const ACCOUNT_VIEW_TITLES = {
            home: 'Account',
            settings: 'Settings',
            effects: 'Animation effects',
            login: 'Sign in',
            referral: 'Referral code',
            plans: 'Plans',
            bug: 'Report a bug',
            about: 'About Infotray'
        };
        const ACCOUNT_FREE_LIMITS = {
            profiles: 2,
            savedFields: 10,
            dragDrops: 50,
            fileUpload: false,
            attachments: 0,
            attachmentMb: 0
        };
        const ACCOUNT_PRO_LIMITS = {
            profiles: -1,
            savedFields: -1,
            dragDrops: -1,
            fileUpload: true,
            attachments: -1,
            attachmentMb: 2.5
        };
        const ACCOUNT_PAYMENT_POLL_MS = 4000;
        /* Ask the background for status regularly; its five-minute TTL decides
         * when an actual plan refresh request is made. */
        const ACCOUNT_STATUS_POLL_MS = 60 * 1000;

        let accountState = { loading: true, signedIn: false, user: null, plan: null };
        let usageState = { drags: 0 };
        let accountSheetOpen = false;
        let accountView = 'home';
        let accountReason = '';
        let accountBusy = false;
        let accountStatusMessage = '';
        let accountStatusKind = '';
        let accountCheckout = null;
        let accountPaymentTimer = null;
        let accountPaymentChecking = false;
        let accountReferral = '';
        let accountReferralInput = '';
        let accountBugDraft = '';
        let accountEffectsPreviewTone = 'dark';
        let accountEffectsPreviewField = null;
        let accountEffectsPreviewTimer = 0;
        let accountEffectsPreviewToken = 0;
        let accountEffectsReturnView = 'home';

        function accountSignedIn() {
            return accountState.signedIn === true;
        }

        function accountPro() {
            const plan = accountState.plan;
            if (!plan) return false;
            if (typeof plan === 'string') return /pro|lifetime/i.test(plan);
            if (plan.pro === true || plan.lifetime === true) return true;
            if (plan.limits && plan.limits.fileUpload === true) return true;
            const label = String(plan.id || plan.tier || plan.slug || plan.name || plan.code || plan.plan || '').toLowerCase();
            return label.indexOf('pro') !== -1 || label.indexOf('lifetime') !== -1;
        }

        function accountLimits() {
            const plan = accountState.plan;
            if (plan && typeof plan === 'object' && plan.limits && typeof plan.limits === 'object') {
                return plan.limits;
            }
            return accountPro() ? ACCOUNT_PRO_LIMITS : ACCOUNT_FREE_LIMITS;
        }

        function accountUsage() {
            const usage = {
                drags: Math.max(0, Math.floor(Number(usageState.drags) || 0)),
                profiles: null,
                fields: null,
                files: null
            };
            if (vault) {
                usage.profiles = vault.profiles.length;
                usage.fields = vault.profiles.reduce((sum, profile) => sum + profile.items.length, 0);
                usage.files = vault.profiles.reduce(
                    (sum, profile) => sum + profile.items.filter((item) => !!item.file).length,
                    0
                );
            }
            return usage;
        }

        function accountVersion() {
            try {
                const manifest = chrome.runtime.getManifest();
                return manifest && manifest.version ? String(manifest.version) : '';
            } catch (_) {
                return '';
            }
        }

        function accountSanitizeUser(raw) {
            if (!raw || typeof raw !== 'object') return null;
            const user = {};
            ['id', 'name', 'displayName', 'fullName', 'email'].forEach((key) => {
                if (typeof raw[key] === 'string' && raw[key].trim()) {
                    user[key] = raw[key].trim().slice(0, 200);
                }
            });
            return Object.keys(user).length ? user : null;
        }

        function accountUserName() {
            const user = accountState.user;
            if (!user) return '';
            const name = typeof user.name === 'string' && user.name.trim()
                ? user.name
                : (typeof user.displayName === 'string' && user.displayName.trim()
                    ? user.displayName
                    : (typeof user.fullName === 'string' ? user.fullName : ''));
            return name.trim();
        }

        function accountUserEmail() {
            const user = accountState.user;
            return user && typeof user.email === 'string' ? user.email.trim() : '';
        }

        function accountInitials() {
            const source = (accountUserName() || accountUserEmail()).trim();
            if (!source) return '';
            const first = Array.from(source)[0] || '';
            return first.toUpperCase();
        }

        function accountPlanLabel() {
            const plan = accountState.plan;
            if (plan && typeof plan === 'object') {
                if (typeof plan.name === 'string' && plan.name.trim()) return plan.name.trim();
                if (typeof plan.label === 'string' && plan.label.trim()) return plan.label.trim();
            }
            return accountPro() ? 'Pro lifetime' : 'Free plan';
        }

        function accountLimitLabel(value) {
            if (value == null || value === '') return 'unlimited';
            const number = Number(value);
            if (!Number.isFinite(number) || number < 0) return 'unlimited';
            return String(number);
        }

        function accountLimitSuffix(value) {
            const label = accountLimitLabel(value);
            return label === 'unlimited' ? 'unlimited' : 'of ' + label;
        }

        function accountSetPlan(plan) {
            accountState.plan = plan || null;
            accountRender();
        }

        function accountApplyStatus(result) {
            if (!result || result.ok === false) return false;
            accountState.loading = false;
            accountState.user = accountSanitizeUser(result.user);
            accountState.signedIn = result.signedIn === true || !!accountState.user;
            accountState.plan = result.plan || null;
            if (accountPro() && accountCheckout) {
                accountCheckout = null;
                stopAccountPaymentPolling();
            }
            accountRender();
            return true;
        }

        function accountResetState() {
            accountState.loading = false;
            accountState.signedIn = false;
            accountState.user = null;
            accountState.plan = null;
            accountCheckout = null;
            stopAccountPaymentPolling();
            accountRender();
        }

        async function accountRefreshStatus() {
            try {
                const result = await send({ action: 'account_status' });
                if (!result || result.ok === false || result.error) {
                    accountState.loading = false;
                    if (result && result.signedOut) {
                        accountState.signedIn = false;
                        accountState.user = null;
                        accountState.plan = null;
                        accountCheckout = null;
                        stopAccountPaymentPolling();
                    }
                    accountRender();
                    return;
                }
                accountApplyStatus(result);
            } catch (_) {
                accountState.loading = false;
                accountRender();
            }
        }

        async function accountRefreshUsage() {
            try {
                const result = await send({ action: 'usage_get' });
                if (result && result.ok && result.usage) {
                    const drags = Number(result.usage.drags);
                    usageState.drags = Number.isFinite(drags) ? Math.max(0, Math.floor(drags)) : 0;
                    accountRender();
                }
            } catch (_) {
                /* usage is non-critical */
            }
        }

        function accountSetMessage(message, kind) {
            accountStatusMessage = message == null ? '' : String(message);
            accountStatusKind = kind || '';
            if (accountSheetOpen) accountRenderSheet();
        }

        function accountErrorText(result, fallback) {
            if (result && typeof result.message === 'string' && result.message.trim()) return result.message.trim();
            return fallback;
        }

        function accountRender() {
            if (!accountButton || !accountFace) return;

            const signedIn = accountSignedIn();
            const planState = !signedIn ? 'guest' : (accountPro() ? 'pro' : 'free');
            const initials = signedIn ? accountInitials() : '';

            accountFace.classList.toggle('has-initials', !!initials);
            accountButton.classList.toggle('signed-in', signedIn);
            if (initials) accountFace.textContent = initials;
            else accountFace.innerHTML = iconSvg('account');

            accountButton.dataset.plan = planState;
            const planName = planState === 'pro' ? 'Pro' : (planState === 'free' ? 'Free' : 'Guest');
            const label = 'Account — ' + planName;
            accountButton.title = label;
            accountButton.setAttribute('aria-label', label);

            accountButton.classList.toggle('on', accountSheetOpen);
            accountButton.setAttribute('aria-expanded', accountSheetOpen ? 'true' : 'false');

            if (accountSheetOpen) accountRenderSheet();
        }

        function accountStatusNode() {
            if (!accountStatusMessage) return null;
            const node = el('div', 'acct-status' + (accountStatusKind ? ' ' + accountStatusKind : ''), accountStatusMessage);
            node.setAttribute('role', 'status');
            return node;
        }

        function accountReasonNode() {
            if (!accountReason) return null;
            return el('p', 'acct-note', accountReason);
        }

        function accountButtonRow(icon, label, sub, handler, options) {
            const row = el('button', 'acct-row' + (options && options.danger ? ' danger' : ''));
            row.type = 'button';
            const ico = el('span', 'acct-row-ico');
            ico.innerHTML = iconSvg(icon);
            row.appendChild(ico);
            const text = el('span', 'acct-row-txt');
            text.appendChild(el('span', 'acct-row-label', label));
            if (sub) text.appendChild(el('span', 'acct-row-sub', sub));
            row.appendChild(text);
            if (options && options.chev) {
                const chevron = el('span', 'acct-row-chev');
                chevron.innerHTML = iconSvg('chevron');
                row.appendChild(chevron);
            }
            row.addEventListener('click', (event) => {
                event.preventDefault();
                event.stopPropagation();
                handler();
            });
            return row;
        }

        function accountGoogleButton() {
            const button = el('button', 'it-primary-btn', accountBusy ? 'Signing in…' : 'Sign in with Google');
            button.type = 'button';
            button.disabled = accountBusy;
            button.addEventListener('click', (event) => {
                event.preventDefault();
                startGoogleLogin(accountReferral || '');
            });
            return button;
        }

        function accountFieldsDataRows() {
            const unlocked = !!vault;
            return [
                accountButtonRow(
                    'upload',
                    'Import settings + fields',
                    'Encrypted fields backup included; backup master password required.',
                    () => {
                        settingsImportFile.value = '';
                        settingsImportFile.click();
                    },
                    { chev: true }
                ),
                accountButtonRow(
                    'download',
                    'Export settings + fields',
                    unlocked
                        ? 'Encrypted fields backup included; master password required.'
                        : 'Settings only until you unlock the vault to include fields.',
                    () => exportSettings(),
                    { chev: true }
                )
            ];
        }

        function accountBuildSignedOut() {
            const nodes = [];

            const hero = el('div', 'acct-hero');
            const avatar = el('div', 'acct-avatar');
            avatar.innerHTML = iconSvg('account');
            hero.appendChild(avatar);
            const ident = el('div', 'acct-id');
            ident.appendChild(el('div', 'acct-name', 'Sign in to Infotray'));
            ident.appendChild(el('div', 'acct-email', 'Plan, usage and support in one place.'));
            hero.appendChild(ident);
            nodes.push(hero);

            const status = accountStatusNode();
            if (status) nodes.push(status);

            nodes.push(el(
                'p',
                'acct-note',
                accountState.loading
                    ? 'Checking your account…'
                    : 'Your vault stays encrypted on this device. Signing in only manages your plan and usage — it never uploads field names, values or files.'
            ));

            const actions = el('div', 'acct-actions');
            actions.appendChild(accountGoogleButton());

            const referral = el('button', 'it-primary-btn it-secondary', 'Have a referral code?');
            referral.type = 'button';
            referral.disabled = accountBusy;
            referral.addEventListener('click', (event) => {
                event.preventDefault();
                accountOpen('referral');
            });
            actions.appendChild(referral);

            const localSettings = el('button', 'it-linkbtn', 'Local settings');
            localSettings.type = 'button';
            localSettings.addEventListener('click', (event) => {
                event.preventDefault();
                accountOpen('settings');
            });
            actions.appendChild(localSettings);

            const close = el('button', 'it-linkbtn', 'Close');
            close.type = 'button';
            close.addEventListener('click', (event) => {
                event.preventDefault();
                closeAccountSheet();
            });
            actions.appendChild(close);
            nodes.push(actions);

            const plans = accountSection('Plans');
            plans.appendChild(accountPlanSummaryCard());
            nodes.push(plans);

            const data = accountSection('Settings data');
            data.appendChild(accountCardRows(accountFieldsDataRows()));
            nodes.push(data);

            return nodes;
        }

        function accountBuildLogin() {
            const nodes = [];

            nodes.push(el('p', 'acct-note', 'Sign in with Google to manage your Infotray plan. Your vault and fields stay encrypted on this device.'));
            if (accountReferral) {
                nodes.push(el('p', 'acct-note', 'Referral code ' + accountReferral + ' will be applied when you continue.'));
            }

            const status = accountStatusNode();
            if (status) nodes.push(status);

            const actions = el('div', 'acct-actions');
            actions.appendChild(accountGoogleButton());

            const referral = el('button', 'it-primary-btn it-secondary', 'Have a referral code?');
            referral.type = 'button';
            referral.disabled = accountBusy;
            referral.addEventListener('click', (event) => {
                event.preventDefault();
                accountOpen('referral');
            });
            actions.appendChild(referral);

            const back = el('button', 'it-linkbtn', 'Back to account');
            back.type = 'button';
            back.addEventListener('click', (event) => {
                event.preventDefault();
                accountBack();
            });
            actions.appendChild(back);
            nodes.push(actions);

            return nodes;
        }

        function accountBuildReferral() {
            const nodes = [];

            nodes.push(el('p', 'acct-note', 'Enter a referral code. It is applied when you sign in with Google.'));

            const group = el('div', 'it-input-group');
            const label = el('label', '', 'Referral code');
            label.setAttribute('for', 'it-account-referral-code');
            group.appendChild(label);
            const input = el('input', 'it-input');
            input.id = 'it-account-referral-code';
            input.type = 'text';
            input.autocomplete = 'off';
            input.spellcheck = false;
            input.placeholder = 'e.g. INFOTRAY-XXXX';
            input.value = accountReferralInput || accountReferral;
            input.addEventListener('input', () => {
                accountReferralInput = input.value;
            });
            group.appendChild(input);
            nodes.push(group);

            const status = accountStatusNode();
            if (status) nodes.push(status);

            const actions = el('div', 'acct-actions');
            const validate = el('button', 'it-primary-btn', accountBusy ? 'Checking…' : 'Validate code');
            validate.type = 'button';
            validate.disabled = accountBusy;
            const submit = () => {
                if (accountBusy) return;
                const code = input.value.trim();
                if (!code) {
                    accountSetMessage('Enter a referral code first.', 'error');
                    input.focus();
                    return;
                }
                validateReferral(code);
            };
            validate.addEventListener('click', (event) => {
                event.preventDefault();
                submit();
            });
            input.addEventListener('keydown', (event) => {
                if (event.key === 'Enter') {
                    event.preventDefault();
                    submit();
                }
            });
            actions.appendChild(validate);

            const back = el('button', 'it-linkbtn', 'Back to account');
            back.type = 'button';
            back.addEventListener('click', (event) => {
                event.preventDefault();
                accountBack();
            });
            actions.appendChild(back);
            nodes.push(actions);

            return nodes;
        }

        function accountStat(label, value, sub) {
            const box = el('div', 'acct-stat');
            box.appendChild(el('span', '', label));
            box.appendChild(el('b', '', value));
            if (sub) box.appendChild(el('em', '', sub));
            return box;
        }

        function accountStatsNode() {
            const limits = accountLimits();
            const usage = accountUsage();
            const grid = el('div', 'acct-stats');
            const unlocked = !!vault;

            grid.appendChild(accountStat(
                'Fields',
                unlocked ? String(usage.fields) : '—',
                unlocked ? accountLimitSuffix(limits.savedFields) : 'Unlock vault'
            ));
            grid.appendChild(accountStat(
                'Profiles',
                unlocked ? String(usage.profiles) : '—',
                unlocked ? accountLimitSuffix(limits.profiles) : 'Unlock vault'
            ));
            grid.appendChild(accountStat(
                'Drags',
                String(usage.drags),
                accountLimitSuffix(limits.dragDrops)
            ));
            grid.appendChild(accountStat(
                'File uploads',
                accountPro() ? (unlocked ? String(usage.files) : '—') : '—',
                accountPro() ? '2.5 MB each' : 'Pro only'
            ));

            return grid;
        }

        function accountSection(title) {
            const section = el('div', 'acct-section');
            section.appendChild(el('div', 'acct-section-title', title));
            return section;
        }

        function accountCardRows(rows) {
            const card = el('div', 'acct-card');
            const list = el('div', 'acct-card-list');
            rows.forEach((row) => list.appendChild(row));
            card.appendChild(list);
            return card;
        }

        function accountPlaceholderCard(text) {
            const card = el('div', 'acct-card acct-card-pad');
            card.appendChild(el('p', 'acct-placeholder', text));
            return card;
        }

        function accountAppearanceCard() {
            const card = el('div', 'acct-card acct-card-pad');
            const row = el('div', 'acct-appearance');
            row.appendChild(el('span', 'acct-field-label', 'Appearance'));
            const segmented = el('div', 'acct-segmented');
            [
                ['light', 'Light'],
                ['dark', 'Dark'],
                ['auto', 'Auto']
            ].forEach(([pref, label]) => {
                const active = themePref === pref;
                const button = el('button', 'acct-seg-btn' + (active ? ' active' : ''), label);
                button.type = 'button';
                button.setAttribute('aria-pressed', active ? 'true' : 'false');
                button.addEventListener('click', (event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    setThemePreference(pref, true);
                    accountRenderSheet();
                });
                segmented.appendChild(button);
            });
            row.appendChild(segmented);
            card.appendChild(row);
            return card;
        }

        function persistAutoLockPrefs() {
            try {
                chrome.storage.local.set({
                    [AUTO_LOCK_ENABLED_KEY]: autoLockEnabled,
                    [AUTO_LOCK_MINUTES_KEY]: autoLockMinutes
                });
            } catch (_) {}
        }

        function persistSiteApprovalMode() {
            try {
                chrome.storage.local.set({ [SITE_APPROVAL_KEY]: siteApprovalMode });
            } catch (_) {}
        }

        function accountAutoLockCard() {
            const card = el('div', 'acct-card acct-card-pad');

            const toggleRow = el('div', 'acct-setting-row');
            toggleRow.appendChild(el('span', 'acct-field-label', 'Auto-lock'));
            const toggleGroup = el('div', 'acct-toggle');
            const stateLabel = el('span', 'acct-toggle-state', autoLockEnabled ? 'On' : 'Off');
            const toggle = el('button', 'acct-switch' + (autoLockEnabled ? ' on' : ''));
            toggle.type = 'button';
            toggle.id = 'it-auto-lock-toggle';
            toggle.setAttribute('role', 'switch');
            toggle.setAttribute('aria-checked', autoLockEnabled ? 'true' : 'false');
            toggle.setAttribute('aria-label', 'Auto-lock');
            toggle.appendChild(el('span', 'acct-switch-knob'));
            toggle.addEventListener('click', (event) => {
                event.preventDefault();
                event.stopPropagation();
                autoLockEnabled = !autoLockEnabled;
                persistAutoLockPrefs();
                syncAutoLockCopy();
                scheduleIdle();
                accountRenderSheet();
                showToast(
                    autoLockEnabled
                        ? 'Auto-lock enabled.'
                        : 'Auto-lock off. Use the lock icon to lock manually.',
                    'success'
                );
            });
            toggleGroup.appendChild(stateLabel);
            toggleGroup.appendChild(toggle);
            toggleRow.appendChild(toggleGroup);
            card.appendChild(toggleRow);

            const minutesRow = el('div', 'acct-setting-row');
            minutesRow.appendChild(el('span', 'acct-field-label', 'Lock after'));
            const controls = el('div', 'acct-minute-controls');
            const input = el('input', 'acct-number');
            input.id = 'it-auto-lock-minutes';
            input.type = 'number';
            input.min = String(AUTO_LOCK_MIN_MINUTES);
            input.max = String(AUTO_LOCK_MAX_MINUTES);
            input.step = '1';
            input.value = String(autoLockMinutes);
            input.disabled = !autoLockEnabled;
            input.setAttribute('aria-label', 'Auto-lock minutes');
            const unit = el('span', 'acct-minute-unit', 'min');
            const save = el('button', 'acct-save-btn', 'Save');
            save.type = 'button';
            save.id = 'it-auto-lock-save';
            save.disabled = !autoLockEnabled;
            const commit = () => {
                if (!autoLockEnabled) return;
                autoLockMinutes = clampAutoLockMinutes(input.value);
                persistAutoLockPrefs();
                syncAutoLockCopy();
                scheduleIdle();
                accountRenderSheet();
                showToast('Auto-lock settings saved.', 'success');
            };
            save.addEventListener('click', (event) => {
                event.preventDefault();
                event.stopPropagation();
                commit();
            });
            input.addEventListener('keydown', (event) => {
                if (event.key === 'Enter') {
                    event.preventDefault();
                    commit();
                }
            });
            controls.appendChild(input);
            controls.appendChild(unit);
            controls.appendChild(save);
            minutesRow.appendChild(controls);
            card.appendChild(minutesRow);

            card.appendChild(el('p', 'acct-hint', autoLockEnabled
                ? 'Idle minutes before the vault locks itself.'
                : 'Turn auto-lock on to choose an idle timeout.'));
            return card;
        }

        function siteApprovalDescription(mode) {
            if (mode === 'auto') return 'No prompt. Trusts each site for this page load and fills sensitive or file drops.';
            if (mode === 'never') return 'No prompt. Blocks sensitive and file payloads on unapproved sites.';
            return 'Prompts once per site each page load before a sensitive or file drop.';
        }

        function accountSiteApprovalCard() {
            const card = el('div', 'acct-card acct-card-pad');
            const segmented = el('div', 'acct-segmented acct-segmented-wide');
            [
                ['auto', 'Auto-trust'],
                ['ask', 'Ask every time'],
                ['never', 'Never ask']
            ].forEach(([mode, label]) => {
                const active = siteApprovalMode === mode;
                const button = el('button', 'acct-seg-btn' + (active ? ' active' : ''), label);
                button.type = 'button';
                button.setAttribute('aria-pressed', active ? 'true' : 'false');
                button.addEventListener('click', (event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    if (siteApprovalMode === mode) return;
                    siteApprovalMode = mode;
                    approvedDropHosts.clear();
                    persistSiteApprovalMode();
                    accountRenderSheet();
                    showToast(
                        'Site approvals set to ' + (mode === 'auto'
                            ? 'Auto-trust.'
                            : (mode === 'ask' ? 'Ask every time.' : 'Never ask.')),
                        'success'
                    );
                });
                segmented.appendChild(button);
            });
            card.appendChild(segmented);
            card.appendChild(el('p', 'acct-hint', siteApprovalDescription(siteApprovalMode)));
            return card;
        }

        function accountEffectsStyleLabel(style) {
            if (style === 'tick') return 'Green tick';
            if (style === 'glass') return 'Glass border';
            return 'Simple glow';
        }

        function accountEffectsDurationLabel(durationMs) {
            const seconds = clampFillFeedbackDuration(durationMs) / 1000;
            return seconds.toFixed(1) + ' s';
        }

        function accountEffectsSummaryText() {
            return 'Choose how a filled field confirms the drop. Current: '
                + accountEffectsStyleLabel(fillFeedback.style)
                + ' · ' + accountEffectsDurationLabel(fillFeedback.durationMs) + '.';
        }

        function accountCancelEffectsPreview() {
            accountEffectsPreviewToken += 1;
            if (accountEffectsPreviewTimer) {
                clearTimeout(accountEffectsPreviewTimer);
                accountEffectsPreviewTimer = 0;
            }
            accountEffectsPreviewField = null;
            cancelFillFeedback();
        }

        function accountEffectsPreviewInView() {
            const field = accountEffectsPreviewField;
            if (!field || !field.isConnected || !accountSheetBody) return false;
            const fieldRect = field.getBoundingClientRect();
            const bodyRect = accountSheetBody.getBoundingClientRect();
            return fieldRect.top >= bodyRect.top - 2 && fieldRect.bottom <= bodyRect.bottom + 2;
        }

        function accountRevealEffectsPreview() {
            const field = accountEffectsPreviewField;
            if (!field || !field.isConnected) return;
            try {
                field.scrollIntoView({ block: 'nearest' });
            } catch (_) {
                /* ignore */
            }
        }

        function accountScheduleEffectsPreview(delay, force) {
            accountEffectsPreviewToken += 1;
            const token = accountEffectsPreviewToken;
            if (accountEffectsPreviewTimer) clearTimeout(accountEffectsPreviewTimer);
            accountEffectsPreviewTimer = setTimeout(() => {
                accountEffectsPreviewTimer = 0;
                if (token !== accountEffectsPreviewToken) return;
                if (!accountSheetOpen || accountView !== 'effects') return;
                if (!force && !accountEffectsPreviewInView()) return;
                const field = accountEffectsPreviewField;
                if (!field || !field.isConnected) return;
                previewFillFeedback(field, { tone: accountEffectsPreviewTone });
            }, delay == null ? 30 : delay);
        }

        function accountEffectsStyleCard() {
            const card = el('div', 'acct-card acct-card-pad acct-effects-card');
            const segmented = el('div', 'acct-segmented acct-segmented-wide');
            [
                ['tick', 'Green tick'],
                ['glow', 'Simple glow'],
                ['glass', 'Glass border']
            ].forEach(([style, label]) => {
                const active = fillFeedback.style === style;
                const button = el('button', 'acct-seg-btn' + (active ? ' active' : ''), label);
                button.type = 'button';
                button.setAttribute('aria-pressed', active ? 'true' : 'false');
                button.addEventListener('click', (event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    if (fillFeedback.style === style) return;
                    accountCancelEffectsPreview();
                    setFillFeedback({ style });
                    accountRenderSheet();
                    accountScheduleEffectsPreview();
                });
                segmented.appendChild(button);
            });
            card.appendChild(segmented);
            card.appendChild(el(
                'p',
                'acct-hint',
                'Glass border is the default. It draws the frosted ring; Simple glow is a soft halo and the green tick is the smallest confirmation.'
            ));
            return card;
        }

        function accountEffectsTimingCard() {
            const card = el('div', 'acct-card acct-card-pad acct-effects-card');

            const rangeRow = el('div', 'acct-effects-range-row');
            rangeRow.appendChild(el('span', 'acct-field-label', 'Visible for'));
            const input = el('input', 'acct-range');
            input.id = 'it-effects-duration';
            input.type = 'range';
            input.min = '1';
            input.max = '5';
            input.step = '0.1';
            input.value = (fillFeedback.durationMs / 1000).toFixed(1);
            input.setAttribute('aria-label', 'Visible duration in seconds');
            const output = el('span', 'acct-range-val', accountEffectsDurationLabel(fillFeedback.durationMs));
            output.id = 'it-effects-duration-value';
            input.setAttribute('aria-valuetext', output.textContent);
            input.addEventListener('input', () => {
                const seconds = Number(input.value);
                if (!Number.isFinite(seconds)) return;
                const durationMs = clampFillFeedbackDuration(Math.round(seconds * 1000));
                output.textContent = accountEffectsDurationLabel(durationMs);
                input.setAttribute('aria-valuetext', output.textContent);
                setFillFeedback({ durationMs });
                const summary = accountSheetBody
                    ? accountSheetBody.querySelector('#it-effects-current')
                    : null;
                if (summary) summary.textContent = accountEffectsSummaryText();
            });
            input.addEventListener('change', () => {
                accountScheduleEffectsPreview(0);
            });
            rangeRow.appendChild(input);
            rangeRow.appendChild(output);
            card.appendChild(rangeRow);

            const glass = fillFeedback.style === 'glass';
            const shineRow = el('div', 'acct-setting-row');
            const shineLabel = el('div', 'acct-effects-label');
            shineLabel.appendChild(el('span', 'acct-field-label', 'Add one highlight lap'));
            shineLabel.appendChild(el('span', 'acct-row-sub', glass
                ? 'One sweep around the glass border.'
                : 'Only available with Glass border.'));
            shineRow.appendChild(shineLabel);

            const toggleGroup = el('div', 'acct-toggle');
            const stateLabel = el('span', 'acct-toggle-state', glass
                ? (fillFeedback.shine ? 'On' : 'Off')
                : 'Glass only');
            const toggle = el('button', 'acct-switch' + (glass && fillFeedback.shine ? ' on' : ''));
            toggle.type = 'button';
            toggle.id = 'it-effects-shine';
            toggle.setAttribute('role', 'switch');
            toggle.setAttribute('aria-checked', glass && fillFeedback.shine ? 'true' : 'false');
            toggle.setAttribute('aria-label', 'Add one highlight lap');
            toggle.disabled = !glass;
            toggle.appendChild(el('span', 'acct-switch-knob'));
            toggle.addEventListener('click', (event) => {
                event.preventDefault();
                event.stopPropagation();
                if (fillFeedback.style !== 'glass') return;
                accountCancelEffectsPreview();
                setFillFeedback({ shine: !fillFeedback.shine });
                accountRenderSheet();
                accountScheduleEffectsPreview();
            });
            toggleGroup.appendChild(stateLabel);
            toggleGroup.appendChild(toggle);
            shineRow.appendChild(toggleGroup);
            card.appendChild(shineRow);

            card.appendChild(el('p', 'acct-hint', 'The duration applies to every style. The highlight lap runs once and never loops.'));
            return card;
        }

        function accountEffectsPreviewCard() {
            const card = el('div', 'acct-card acct-card-pad acct-preview-card');

            const toneRow = el('div', 'acct-setting-row');
            toneRow.appendChild(el('span', 'acct-field-label', 'Preview background'));
            const toneSegmented = el('div', 'acct-segmented');
            [
                ['dark', 'Dark page'],
                ['light', 'Light page']
            ].forEach(([tone, label]) => {
                const active = accountEffectsPreviewTone === tone;
                const button = el('button', 'acct-seg-btn' + (active ? ' active' : ''), label);
                button.type = 'button';
                button.setAttribute('aria-pressed', active ? 'true' : 'false');
                button.addEventListener('click', (event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    if (accountEffectsPreviewTone === tone) return;
                    accountCancelEffectsPreview();
                    accountEffectsPreviewTone = tone;
                    accountRenderSheet();
                    accountScheduleEffectsPreview();
                });
                toneSegmented.appendChild(button);
            });
            toneRow.appendChild(toneSegmented);
            card.appendChild(toneRow);

            const stage = el('div', 'acct-preview-stage ' + accountEffectsPreviewTone);
            stage.setAttribute('data-tone', accountEffectsPreviewTone);
            const field = el('div', 'acct-preview-field', 'Preview field');
            field.id = 'it-effects-preview-field';
            field.setAttribute('role', 'textbox');
            field.setAttribute('aria-readonly', 'true');
            field.setAttribute('aria-label', 'Preview field');
            stage.appendChild(field);
            card.appendChild(stage);
            accountEffectsPreviewField = field;

            const actions = el('div', 'acct-effects-actions');
            const preview = el('button', 'it-primary-btn', 'Preview');
            preview.type = 'button';
            preview.id = 'it-effects-preview';
            preview.addEventListener('click', (event) => {
                event.preventDefault();
                event.stopPropagation();
                accountRevealEffectsPreview();
                accountScheduleEffectsPreview(40, true);
            });
            actions.appendChild(preview);
            const replay = el('button', 'it-primary-btn it-secondary', 'Replay');
            replay.type = 'button';
            replay.id = 'it-effects-replay';
            replay.addEventListener('click', (event) => {
                event.preventDefault();
                event.stopPropagation();
                accountRevealEffectsPreview();
                accountScheduleEffectsPreview(40, true);
            });
            actions.appendChild(replay);
            card.appendChild(actions);

            card.appendChild(el('p', 'acct-hint', 'Preview uses the selected style, duration and highlight on the sample field only.'));
            return card;
        }

        function accountBuildEffects() {
            const nodes = [];

            const summary = el('p', 'acct-note', accountEffectsSummaryText());
            summary.id = 'it-effects-current';
            nodes.push(summary);

            const feedback = accountSection('Feedback style');
            feedback.appendChild(accountEffectsStyleCard());
            nodes.push(feedback);

            const timing = accountSection('Timing');
            timing.appendChild(accountEffectsTimingCard());
            nodes.push(timing);

            const preview = accountSection('Preview');
            preview.appendChild(accountEffectsPreviewCard());
            nodes.push(preview);

            return nodes;
        }

        function accountBuildSettings() {
            const nodes = [];

            nodes.push(el('p', 'acct-note', 'Local settings apply to this browser and do not need an Infotray account.'));

            const appearance = accountSection('Appearance');
            appearance.appendChild(accountAppearanceCard());
            nodes.push(appearance);

            const feedback = accountSection('Feedback');
            feedback.appendChild(accountCardRows([
                accountButtonRow(
                    'sparkles',
                    'Animation effects',
                    'Choose the filled-field feedback, duration and highlight.',
                    () => accountOpen('effects'),
                    { chev: true }
                )
            ]));
            nodes.push(feedback);

            const security = accountSection('Security');
            security.appendChild(accountAutoLockCard());
            nodes.push(security);

            const siteApprovals = accountSection('Site approvals');
            siteApprovals.appendChild(accountSiteApprovalCard());
            nodes.push(siteApprovals);

            const data = accountSection('Settings data');
            data.appendChild(accountCardRows(accountFieldsDataRows()));
            nodes.push(data);

            return nodes;
        }

        function accountBuildHome() {
            const nodes = [];

            const hero = el('div', 'acct-hero');
            hero.appendChild(el('div', 'acct-avatar', accountInitials()));
            const ident = el('div', 'acct-id');
            ident.appendChild(el('div', 'acct-name', accountUserName() || 'Signed in'));
            const email = accountUserEmail();
            if (email) ident.appendChild(el('div', 'acct-email', email));
            hero.appendChild(ident);
            hero.appendChild(el('span', 'acct-plan-badge' + (accountPro() ? ' pro' : ''), accountPro() ? 'PRO' : 'FREE'));
            nodes.push(hero);

            nodes.push(el('p', 'acct-plan-line', accountPlanLabel() + (accountPro() ? ' · Lifetime access' : ' · Free tier')));

            const status = accountStatusNode();
            if (status) nodes.push(status);

            nodes.push(accountStatsNode());

            const plans = accountSection('Plans');
            plans.appendChild(accountPlanSummaryCard());
            nodes.push(plans);

            const preferences = accountSection('Preferences');
            preferences.appendChild(accountAppearanceCard());
            preferences.appendChild(accountCardRows([
                accountButtonRow(
                    'sparkles',
                    'Animation effects',
                    'Choose the filled-field feedback, duration and highlight.',
                    () => accountOpen('effects'),
                    { chev: true }
                )
            ]));
            preferences.appendChild(accountCardRows(accountFieldsDataRows()));
            nodes.push(preferences);

            const security = accountSection('Security');
            security.appendChild(accountAutoLockCard());
            nodes.push(security);

            const siteApprovals = accountSection('Site approvals');
            siteApprovals.appendChild(accountSiteApprovalCard());
            nodes.push(siteApprovals);

            const plan = accountSection('Plan');
            plan.appendChild(accountCardRows([
                accountButtonRow(
                    'crown',
                    accountPro() ? 'Pro lifetime active' : 'Upgrade plan',
                    accountPro() ? 'You have lifetime Pro.' : 'Unlock unlimited fields, profiles and drags.',
                    () => {
                        if (accountPro()) accountSetMessage('Pro lifetime active.', 'success');
                        else accountOpen('plans');
                    },
                    { chev: true }
                ),
                accountButtonRow(
                    'refresh',
                    'Refresh plan',
                    'Re-check your plan with the server.',
                    () => refreshAccountPlan(),
                    { chev: true }
                ),
                accountButtonRow(
                    'tag',
                    'Redeem a code',
                    'Apply a referral or upgrade code.',
                    () => redeemAccountCode(),
                    { chev: true }
                )
            ]));
            nodes.push(plan);

            const support = accountSection('Support');
            support.appendChild(accountCardRows([
                accountButtonRow(
                    'bug',
                    'Report a bug',
                    'Send diagnostics to the Infotray team.',
                    () => accountOpen('bug'),
                    { chev: true }
                ),
                accountButtonRow(
                    'info',
                    'About Infotray',
                    'Version and local data notes.',
                    () => accountOpen('about'),
                    { chev: true }
                )
            ]));
            nodes.push(support);

            return nodes;
        }

        function accountPlanCard(title, price, oneTime, features, pro) {
            const card = el('div', 'acct-plan' + (pro ? ' pro' : ''));
            const head = el('div', 'acct-plan-head');
            head.appendChild(el('h4', '', title));
            const priceNode = el('span', 'acct-price');
            priceNode.appendChild(document.createTextNode(price));
            if (oneTime) priceNode.appendChild(el('small', '', ' one-time'));
            head.appendChild(priceNode);
            card.appendChild(head);

            const list = el('ul', 'acct-features');
            features.forEach((feature) => list.appendChild(el('li', '', feature)));
            card.appendChild(list);
            return card;
        }

        function accountPlanSummaryCard() {
            const signedIn = accountSignedIn();
            const pro = accountPro();
            const card = el('div', 'acct-card acct-card-pad acct-plan-summary');
            const grid = el('div', 'acct-plan-mini-grid');

            const free = el('div', 'acct-plan-mini' + (!pro ? ' current' : ''));
            free.appendChild(el('span', 'acct-plan-mini-name', 'Free'));
            free.appendChild(el('span', 'acct-plan-mini-price', '₹0'));
            free.appendChild(el('span', 'acct-plan-mini-note', !pro
                ? 'Current plan · 2 profiles · 10 fields'
                : '2 profiles · 10 fields'));
            grid.appendChild(free);

            const proMini = el('div', 'acct-plan-mini' + (pro ? ' current' : ''));
            proMini.appendChild(el('span', 'acct-plan-mini-name', 'Pro'));
            const proPrice = el('span', 'acct-plan-mini-price', '₹499');
            proPrice.appendChild(el('small', '', ' one-time'));
            proMini.appendChild(proPrice);
            proMini.appendChild(el('span', 'acct-plan-mini-note', pro
                ? 'Lifetime active'
                : 'Unlimited fields · file uploads'));
            grid.appendChild(proMini);

            card.appendChild(grid);

            const actions = el('div', 'acct-plan-summary-actions');
            const view = el('button', 'it-primary-btn it-secondary', 'View plans');
            view.type = 'button';
            view.addEventListener('click', (event) => {
                event.preventDefault();
                event.stopPropagation();
                accountOpen('plans');
            });
            actions.appendChild(view);

            if (!pro) {
                const upgrade = el('button', 'it-primary-btn', signedIn ? 'Upgrade ₹499' : 'Sign in to upgrade');
                upgrade.type = 'button';
                upgrade.disabled = accountBusy;
                upgrade.addEventListener('click', (event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    if (signedIn) accountOpen('plans');
                    else accountOpen('login');
                });
                actions.appendChild(upgrade);
            }

            card.appendChild(actions);
            return card;
        }

        function accountPlanAction() {
            if (accountPro()) {
                const active = el('button', 'it-primary-btn it-secondary', 'Pro lifetime active');
                active.type = 'button';
                active.disabled = true;
                return active;
            }
            const buy = el('button', 'it-primary-btn', accountSignedIn() ? 'Buy Pro · ₹499' : 'Sign in to go Pro');
            buy.type = 'button';
            buy.disabled = accountBusy;
            buy.addEventListener('click', (event) => {
                event.preventDefault();
                if (!accountSignedIn()) {
                    accountOpen('login');
                    return;
                }
                startCheckout();
            });
            return buy;
        }

        function accountBuildPlans() {
            const nodes = [];

            const status = accountStatusNode();
            if (status) nodes.push(status);

            const plans = el('div', 'acct-plans');
            plans.appendChild(accountPlanCard('Free', '₹0', false, [
                '2 profiles',
                '10 saved fields',
                '50 drags',
                'No file uploads'
            ], false));

            const proCard = accountPlanCard('Pro', '₹499', true, [
                'Unlimited profiles',
                'Unlimited saved fields',
                'Unlimited drags',
                'File uploads up to 2.5 MB each',
                'Lifetime access'
            ], true);
            proCard.appendChild(accountPlanAction());
            plans.appendChild(proCard);
            nodes.push(plans);

            if (accountCheckout) {
                const box = el('div', 'acct-checkout');
                box.appendChild(el('b', '', 'Payment opened in browser'));
                box.appendChild(el('span', '', 'Complete the payment, then check below. Order ' + String(accountCheckout.orderId || '')));
                const check = el('button', 'it-primary-btn it-secondary', 'Check payment');
                check.type = 'button';
                check.disabled = accountBusy || accountPaymentChecking;
                check.addEventListener('click', (event) => {
                    event.preventDefault();
                    checkAccountPayment(false);
                });
                box.appendChild(check);
                nodes.push(box);
            }

            const back = el('button', 'it-linkbtn', 'Back to account');
            back.type = 'button';
            back.addEventListener('click', (event) => {
                event.preventDefault();
                accountBack();
            });
            nodes.push(back);

            return nodes;
        }

        function accountBuildBug() {
            const nodes = [];

            nodes.push(el('p', 'acct-note', 'Describe what went wrong. The report includes the Infotray version and a short browser identifier — never your vault fields.'));

            const group = el('div', 'it-input-group');
            const label = el('label', '', 'What happened?');
            label.setAttribute('for', 'it-account-bug-text');
            group.appendChild(label);
            const area = el('textarea', 'it-input');
            area.id = 'it-account-bug-text';
            area.rows = 4;
            area.maxLength = 2000;
            area.placeholder = 'Tell us what went wrong…';
            area.value = accountBugDraft;
            area.addEventListener('input', () => {
                accountBugDraft = area.value;
            });
            group.appendChild(area);
            nodes.push(group);

            const status = accountStatusNode();
            if (status) nodes.push(status);

            const actions = el('div', 'acct-actions');
            const sendButton = el('button', 'it-primary-btn', accountBusy ? 'Sending…' : 'Send report');
            sendButton.type = 'button';
            sendButton.disabled = accountBusy;
            sendButton.addEventListener('click', (event) => {
                event.preventDefault();
                submitBugReport(area.value);
            });
            actions.appendChild(sendButton);

            const back = el('button', 'it-linkbtn', 'Back to account');
            back.type = 'button';
            back.addEventListener('click', (event) => {
                event.preventDefault();
                accountBack();
            });
            actions.appendChild(back);
            nodes.push(actions);

            return nodes;
        }

        function accountBuildAbout() {
            const nodes = [];

            const wrap = el('div', 'acct-about');
            const avatar = el('div', 'acct-avatar');
            avatar.innerHTML = iconSvg('info');
            wrap.appendChild(avatar);
            wrap.appendChild(el('h4', '', 'Infotray'));
            wrap.appendChild(el('p', 'acct-note', 'Version ' + (accountVersion() || 'unknown')));
            nodes.push(wrap);

            nodes.push(el(
                'p',
                'acct-note',
                'Your vault is encrypted with AES-GCM and stored only in this browser. Account data is limited to plan and profile metadata, usage counters and bug reports. Infotray never receives your field names, values or files.'
            ));

            const actions = el('div', 'acct-actions');
            const back = el('button', 'it-linkbtn', 'Back to account');
            back.type = 'button';
            back.addEventListener('click', (event) => {
                event.preventDefault();
                accountBack();
            });
            actions.appendChild(back);
            nodes.push(actions);

            return nodes;
        }

        function accountRenderFooter() {
            if (!accountFoot) return;
            const visible = accountView === 'home' || accountView === 'settings';
            accountFoot.hidden = !visible;
            accountFoot.replaceChildren();
            if (!visible) return;

            const summary = el('div', 'acct-foot-summary');
            const actions = el('div', 'acct-foot-actions');

            if (accountSignedIn()) {
                summary.appendChild(el('span', 'acct-foot-status', accountPro() ? 'Pro lifetime' : 'Free plan'));
                summary.appendChild(el('span', 'acct-foot-sub', accountPro()
                    ? 'Lifetime active'
                    : 'Limited plan'));

                const plans = el('button', 'it-primary-btn' + (accountPro() ? ' it-secondary' : ''), accountPro()
                    ? 'View plans'
                    : 'Upgrade ₹499');
                plans.type = 'button';
                plans.disabled = accountBusy;
                plans.addEventListener('click', (event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    accountOpen('plans');
                });
                actions.appendChild(plans);

                const signOut = el('button', 'acct-foot-signout', 'Sign out');
                signOut.type = 'button';
                signOut.disabled = accountBusy;
                signOut.addEventListener('click', (event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    signOutAccount();
                });
                actions.appendChild(signOut);
            } else {
                summary.appendChild(el('span', 'acct-foot-status', 'Not signed in'));
                summary.appendChild(el('span', 'acct-foot-sub', accountState.loading
                    ? 'Checking account…'
                    : 'Sign in to manage plans'));

                const signIn = el('button', 'it-primary-btn', accountBusy ? 'Signing in…' : 'Sign in with Google');
                signIn.type = 'button';
                signIn.disabled = accountBusy;
                signIn.addEventListener('click', (event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    startGoogleLogin(accountReferral || '');
                });
                actions.appendChild(signIn);

                const referral = el('button', 'acct-foot-link', 'Have a referral code?');
                referral.type = 'button';
                referral.disabled = accountBusy;
                referral.addEventListener('click', (event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    accountOpen('referral');
                });
                actions.appendChild(referral);
            }

            accountFoot.appendChild(summary);
            accountFoot.appendChild(actions);
        }

        function accountRenderSheet() {
            if (!accountSheetBody) return;
            const scrollTop = accountSheetBody.scrollTop;
            if (accountView !== 'effects') accountEffectsPreviewField = null;

            accountSheetTitle.textContent = ACCOUNT_VIEW_TITLES[accountView] || 'Account';
            accountBackButton.hidden = accountView === 'home';
            accountRenderFooter();

            const nodes = [];
            const reason = accountReasonNode();
            if (reason && (accountView === 'home' || accountView === 'plans')) nodes.push(reason);

            if (accountView === 'home' && accountSignedIn()) nodes.push(...accountBuildHome());
            else if (accountView === 'home') nodes.push(...accountBuildSignedOut());
            else if (accountView === 'settings') nodes.push(...accountBuildSettings());
            else if (accountView === 'effects') nodes.push(...accountBuildEffects());
            else if (accountView === 'login') nodes.push(...accountBuildLogin());
            else if (accountView === 'referral') nodes.push(...accountBuildReferral());
            else if (accountView === 'plans') nodes.push(...accountBuildPlans());
            else if (accountView === 'bug') nodes.push(...accountBuildBug());
            else if (accountView === 'about') nodes.push(...accountBuildAbout());

            accountSheetBody.replaceChildren();
            nodes.forEach((node) => accountSheetBody.appendChild(node));
            accountSheetBody.scrollTop = scrollTop;
        }

        function accountOpen(view, reason) {
            const previousView = accountView;
            const nextView = ACCOUNT_VIEWS.indexOf(view) !== -1 ? view : 'home';
            if (nextView === 'effects' && previousView !== 'effects') {
                accountEffectsReturnView = previousView === 'settings' ? 'settings' : 'home';
            }
            if (previousView === 'effects') accountCancelEffectsPreview();
            accountView = nextView;
            accountReason = reason == null ? '' : String(reason);
            accountStatusMessage = '';
            accountStatusKind = '';
            accountSheetOpen = true;
            accountSheet.hidden = false;
            closeProfileMenu();
            setOpen(true);
            accountRender();

            if (accountView === 'plans' && accountCheckout) startAccountPaymentPolling();
            else stopAccountPaymentPolling();

            setTimeout(() => {
                if (!accountSheetOpen) return;
                try { accountClose.focus({ preventScroll: true }); } catch (_) { /* ignore */ }
            }, 40);
        }

        function accountBack() {
            if (accountBusy) return;
            const backView = accountView === 'effects' ? accountEffectsReturnView : 'home';
            accountView = ACCOUNT_VIEWS.indexOf(backView) !== -1 ? backView : 'home';
            if (accountView !== 'effects') accountCancelEffectsPreview();
            accountReason = '';
            accountStatusMessage = '';
            accountStatusKind = '';
            stopAccountPaymentPolling();
            accountRender();
        }

        function closeAccountSheet(silent) {
            if (!accountSheetOpen) return;
            if (accountView === 'effects' || accountEffectsPreviewTimer || accountEffectsPreviewField) {
                accountCancelEffectsPreview();
            }
            accountSheetOpen = false;
            accountStatusMessage = '';
            accountStatusKind = '';
            stopAccountPaymentPolling();
            accountSheet.hidden = true;
            accountButton.classList.remove('on');
            accountButton.setAttribute('aria-expanded', 'false');
            if (!silent) {
                try { accountButton.focus({ preventScroll: true }); } catch (_) { /* ignore */ }
            }
        }

        async function startGoogleLogin(referralCode) {
            if (accountBusy) return;
            accountBusy = true;
            accountStatusMessage = '';
            accountStatusKind = '';
            accountRender();

            try {
                const payload = { action: 'account_login_google' };
                const code = String(referralCode || '').trim();
                if (code) payload.referralCode = code;
                const result = await send(payload);

                if (!result || result.ok === false) {
                    if (result && result.signedOut) accountResetState();
                    accountStatusMessage = accountErrorText(result, 'Google sign-in failed. Try again.');
                    accountStatusKind = 'error';
                    return;
                }

                accountView = 'home';
                accountApplyStatus(result);
                accountReferral = '';
                accountReferralInput = '';
                accountStatusMessage = result.appliedReferral ? 'Signed in. Referral code applied.' : 'Signed in.';
                accountStatusKind = 'success';
                showToast('Signed in to Infotray.', 'success');
                accountRefreshUsage();
            } catch (_) {
                accountStatusMessage = 'Google sign-in failed. Reload the page and try again.';
                accountStatusKind = 'error';
            } finally {
                accountBusy = false;
                accountRender();
            }
        }

        async function validateReferral(rawCode) {
            if (accountBusy) return;
            const code = String(rawCode || '').trim().toUpperCase();
            if (!code) {
                accountSetMessage('Enter a referral code first.', 'error');
                return;
            }
            accountReferralInput = code;

            accountBusy = true;
            accountStatusMessage = '';
            accountStatusKind = '';
            accountRender();

            let valid = false;
            try {
                const result = await send({ action: 'account_validate_referral', code });
                if (!result || result.ok === false) {
                    accountStatusMessage = accountErrorText(result, 'Could not validate that code.');
                    accountStatusKind = 'error';
                } else if (!result.valid) {
                    accountStatusMessage = accountErrorText(result, 'That referral code is not valid.');
                    accountStatusKind = 'error';
                } else {
                    accountReferral = String(result.code || code).trim().toUpperCase();
                    accountStatusMessage = accountErrorText(result, 'Referral code is valid. Continue with Google.');
                    accountStatusKind = 'success';
                    valid = true;
                }
            } catch (_) {
                accountStatusMessage = 'Could not validate the code. Try again.';
                accountStatusKind = 'error';
            } finally {
                accountBusy = false;
                accountRender();
            }

            if (valid) await startGoogleLogin(accountReferral);
        }

        async function startCheckout() {
            if (accountBusy) return;
            if (!accountSignedIn()) {
                accountOpen('login');
                return;
            }
            if (accountPro()) return;

            accountBusy = true;
            accountStatusMessage = '';
            accountStatusKind = '';
            accountRender();

            try {
                const result = await send({ action: 'account_create_checkout' });
                if (!result || result.ok === false) {
                    accountStatusMessage = accountErrorText(result, 'Could not start checkout.');
                    accountStatusKind = 'error';
                    return;
                }
                accountCheckout = {
                    orderId: result.orderId,
                    amount: result.amount,
                    mode: result.mode
                };
                accountStatusMessage = 'Payment opened in browser. Complete it, then check payment.';
                accountStatusKind = 'success';
                showToast('Payment opened in browser.', 'info');
                startAccountPaymentPolling();
            } catch (_) {
                accountStatusMessage = 'Could not start checkout. Try again.';
                accountStatusKind = 'error';
            } finally {
                accountBusy = false;
                accountRender();
            }
        }

        async function checkAccountPayment(silent) {
            if (!accountCheckout || !accountCheckout.orderId || accountPaymentChecking) return;
            accountPaymentChecking = true;

            try {
                const result = await send({ action: 'account_payment_status', orderId: accountCheckout.orderId });
                if (!result || result.ok === false) {
                    if (!silent) {
                        accountStatusMessage = accountErrorText(result, 'Could not check the payment yet.');
                        accountStatusKind = 'error';
                        accountRenderSheet();
                    }
                    return;
                }

                const status = String(result.status || '').toLowerCase();
                const paid = status === 'paid' || status === 'succeeded' || status === 'captured' || status === 'success';

                if (paid) {
                    accountCheckout = null;
                    stopAccountPaymentPolling();
                    accountState.plan = result.plan || accountState.plan;
                    accountStatusMessage = 'Payment confirmed. Pro is active.';
                    accountStatusKind = 'success';
                    showToast('Payment confirmed. Pro is active.', 'success');
                    accountRender();
                    accountRefreshStatus();
                    accountRefreshUsage();
                    return;
                }

                if (!silent) {
                    accountStatusMessage = 'Payment is ' + (status || 'pending') + '. If you just paid, wait a few seconds and check again.';
                    accountStatusKind = '';
                    accountRenderSheet();
                }
            } catch (_) {
                if (!silent) {
                    accountStatusMessage = 'Could not check the payment. Try again.';
                    accountStatusKind = 'error';
                    accountRenderSheet();
                }
            } finally {
                accountPaymentChecking = false;
            }
        }

        function startAccountPaymentPolling() {
            stopAccountPaymentPolling();
            if (!accountCheckout) return;
            accountPaymentTimer = setInterval(() => {
                if (!accountSheetOpen || accountView !== 'plans' || !accountCheckout) {
                    stopAccountPaymentPolling();
                    return;
                }
                checkAccountPayment(true);
            }, ACCOUNT_PAYMENT_POLL_MS);
        }

        function stopAccountPaymentPolling() {
            if (!accountPaymentTimer) return;
            clearInterval(accountPaymentTimer);
            accountPaymentTimer = null;
        }

        async function redeemAccountCode() {
            if (!accountSignedIn()) {
                accountOpen('login');
                return;
            }
            if (accountBusy) return;

            const code = await askPrompt('Redeem a code', 'Enter your referral or upgrade code.', '');
            if (code == null) return;

            const clean = String(code).trim().toUpperCase();
            if (!clean) {
                showToast('Enter a code first.', 'error');
                return;
            }

            accountBusy = true;
            accountStatusMessage = '';
            accountStatusKind = '';
            accountRender();

            try {
                const result = await send({ action: 'account_redeem_code', code: clean });
                if (!result || result.ok === false || !result.applied) {
                    if (result && result.signedOut) accountResetState();
                    accountStatusMessage = accountErrorText(result, 'That code could not be redeemed.');
                    accountStatusKind = 'error';
                    return;
                }
                if (result.plan) accountState.plan = result.plan;
                accountStatusMessage = result.message && String(result.message).trim()
                    ? String(result.message).trim()
                    : 'Code applied. Your plan is updated.';
                accountStatusKind = 'success';
                showToast('Code applied.', 'success');
                accountRefreshStatus();
            } catch (_) {
                accountStatusMessage = 'Could not redeem the code. Try again.';
                accountStatusKind = 'error';
            } finally {
                accountBusy = false;
                accountRender();
            }
        }

        async function refreshAccountPlan() {
            if (accountBusy) return;
            accountBusy = true;
            accountStatusMessage = '';
            accountStatusKind = '';
            accountRender();

            try {
                const result = await send({ action: 'account_refresh' });
                if (!result || result.ok === false) {
                    accountStatusMessage = accountErrorText(result, 'Could not refresh the plan.');
                    accountStatusKind = 'error';
                    return;
                }
                accountApplyStatus(result);
                accountStatusMessage = 'Plan refreshed.';
                accountStatusKind = 'success';
                showToast('Plan refreshed.', 'success');
                accountRefreshUsage();
            } catch (_) {
                accountStatusMessage = 'Could not refresh the plan. Try again.';
                accountStatusKind = 'error';
            } finally {
                accountBusy = false;
                accountRender();
            }
        }

        async function signOutAccount() {
            if (accountBusy) return;
            const confirmed = await askConfirm(
                'Sign out of your account? Your encrypted vault stays on this device.',
                'Sign out'
            );
            if (!confirmed) return;

            accountBusy = true;
            try {
                await send({ action: 'account_logout' });
            } catch (_) {
                /* sign out locally even if the background is unavailable */
            }
            accountBusy = false;
            accountReferral = '';
            accountView = 'home';
            accountResetState();
            accountStatusMessage = 'Signed out.';
            accountStatusKind = 'success';
            accountRender();
            showToast('Signed out of Infotray.', 'info');
        }

        async function submitBugReport(description) {
            if (accountBusy) return;
            const text = String(description || '').trim();
            if (text.length < 5) {
                accountSetMessage('Describe the issue in a little more detail.', 'error');
                return;
            }
            accountBugDraft = text;

            accountBusy = true;
            accountStatusMessage = '';
            accountStatusKind = '';
            accountRender();

            try {
                const result = await send({
                    action: 'account_bug_report',
                    description: text.slice(0, 2000),
                    appVersion: accountVersion(),
                    platform: String(navigator.userAgent || '').slice(0, 120)
                });
                if (!result || result.ok === false) {
                    accountStatusMessage = accountErrorText(result, 'Could not send the report.');
                    accountStatusKind = 'error';
                    return;
                }
                accountStatusMessage = 'Thanks! Your report was sent.';
                accountStatusKind = 'success';
                accountBugDraft = '';
                showToast('Bug report sent.', 'success');
            } catch (_) {
                accountStatusMessage = 'Could not send the report. Try again.';
                accountStatusKind = 'error';
            } finally {
                accountBusy = false;
                accountRender();
            }
        }

        async function exportSettings() {
            try {
                const categories = vault && vault.settings && vault.settings.categories
                    ? Object.assign({}, vault.settings.categories)
                    : Object.assign({}, DEFAULT_CATEGORIES);
                const payload = {
                    app: 'Infotray',
                    kind: 'infotray-settings',
                    version: 1,
                    exportedAt: new Date().toISOString(),
                    settings: {
                        theme: themePref,
                        autoLockEnabled,
                        autoLockMinutes,
                        siteApprovalMode,
                        categories,
                        activeProfileId: activeProfileId || savedActiveProfileId || null,
                        fillFeedback: getFillFeedback()
                    }
                };

                let vaultIncluded = false;
                let vaultNote = ' Settings only; unlock to include fields.';

                if (vault) {
                    const saved = await persistVault();
                    if (saved) {
                        try {
                            const response = await send({ action: 'vault_export' });
                            if (response && response.backup && !response.error) {
                                payload.vaultBackup = response.backup;
                                payload.vaultBackupKind = 'infotray-encrypted-vault';
                                vaultIncluded = true;
                                vaultNote = '';
                            } else if (response && response.error === 'LOCKED') {
                                vaultNote = ' Settings only; unlock to include fields.';
                            } else {
                                vaultNote = ' Settings only; encrypted backup unavailable.';
                            }
                        } catch (_) {
                            vaultNote = ' Settings only; encrypted backup unavailable.';
                        }
                    } else {
                        vaultNote = ' Settings only; encrypted backup could not be saved.';
                    }
                }

                const date = new Date().toISOString().slice(0, 10);
                downloadJson(payload, 'infotray-settings-and-fields-' + date + '.json');
                showToast(
                    (vaultIncluded ? 'Settings and encrypted fields exported.' : 'Settings exported.') + vaultNote,
                    'success'
                );
            } catch (_) {
                showToast('Could not export settings.', 'error');
            }
        }

        function applyImportedLocalSettings(settings) {
            const applied = [];
            let autoLockTouched = false;

            if (typeof settings.autoLockEnabled === 'boolean') {
                autoLockEnabled = settings.autoLockEnabled;
                autoLockTouched = true;
            }
            if (settings.autoLockMinutes != null) {
                const rawMinutes = settings.autoLockMinutes;
                if (typeof rawMinutes === 'number' || (typeof rawMinutes === 'string' && rawMinutes.trim() !== '')) {
                    const minutes = Number(rawMinutes);
                    if (Number.isFinite(minutes)) {
                        autoLockMinutes = clampAutoLockMinutes(minutes);
                        autoLockTouched = true;
                    }
                }
            }
            if (autoLockTouched) {
                persistAutoLockPrefs();
                syncAutoLockCopy();
                scheduleIdle();
                applied.push('auto-lock');
            }

            if (SITE_APPROVAL_MODES.indexOf(settings.siteApprovalMode) !== -1) {
                siteApprovalMode = settings.siteApprovalMode;
                approvedDropHosts.clear();
                persistSiteApprovalMode();
                applied.push('site approvals');
            }

            const feedback = settings.fillFeedback;
            const importedFeedback = feedback && typeof feedback === 'object' && !Array.isArray(feedback);
            /* Older exports omit fillFeedback. Persist a concrete value anyway so
             * this tab and every other open tab use the current default
             * (Glass border, 2.4 s, one highlight lap) instead of keeping a
             * stale glow/tick style from before the import. */
            setFillFeedback(normalizeFillFeedback(importedFeedback ? feedback : FILL_FEEDBACK_DEFAULT));
            if (importedFeedback) applied.push('animation effects');

            return applied;
        }

        async function importSettingsFile(file) {
            if (!file) return;

            let raw;
            try {
                raw = JSON.parse(await file.text());
            } catch (_) {
                showToast('That file is not valid JSON.', 'error');
                return;
            }

            if (
                !raw ||
                typeof raw !== 'object' ||
                Array.isArray(raw) ||
                raw.app !== 'Infotray' ||
                raw.kind !== 'infotray-settings' ||
                !raw.settings ||
                typeof raw.settings !== 'object' ||
                Array.isArray(raw.settings)
            ) {
                showToast('That file is not an Infotray settings export.', 'error');
                return;
            }

            const settings = raw.settings;
            const applied = [];
            let note = '';

            const backup = raw.vaultBackup && typeof raw.vaultBackup === 'object' && !Array.isArray(raw.vaultBackup)
                ? raw.vaultBackup
                : null;

            if (backup) {
                const replace = await askConfirm(
                    'This file includes an encrypted fields backup. Importing it replaces the vault in this browser. Continue?',
                    'Replace the current vault?'
                );

                if (!replace) {
                    const settingsOnly = await askConfirm(
                        'Keep the current vault and import settings only? The encrypted fields in this file will not be imported.',
                        'Import settings only'
                    );
                    if (!settingsOnly) {
                        showToast('Import cancelled. Nothing changed.', 'info');
                        return;
                    }
                    note = ' Fields were not imported.';
                } else {
                    const password = await askPrompt(
                        'Backup master password',
                        'Enter the master password that was used for this encrypted fields backup.',
                        '',
                        'password',
                        'Backup master password'
                    );

                    if (password == null) {
                        const settingsOnly = await askConfirm(
                            'No backup password entered. Import settings only and keep the current vault?',
                            'Import settings only'
                        );
                        if (!settingsOnly) {
                            showToast('Import cancelled. Nothing changed.', 'info');
                            return;
                        }
                        note = ' Fields were not imported.';
                    } else {
                        let response = null;
                        try {
                            response = await send({
                                action: 'vault_import',
                                backup,
                                password
                            });
                        } catch (_) {
                            response = null;
                        }

                        if (!response || response.error || !response.vault) {
                            const code = response && response.error;
                            if (code === 'BAD_PASSWORD') {
                                showToast('Wrong master password for this fields backup. Nothing was changed.', 'error');
                            } else if (code === 'BAD_BACKUP') {
                                showToast('The encrypted fields backup is not valid. Nothing was changed.', 'error');
                            } else if (code === 'VAULT_TOO_LARGE') {
                                showToast('That fields backup is too large to import (40 MB limit). Nothing was changed.', 'error');
                            } else {
                                showToast('Could not import the fields backup. Nothing was changed.', 'error');
                            }
                            return;
                        }

                        setVault(response.vault, response.updatedAt);
                        setView('vault');
                        touchActivity();
                        applied.push('fields');
                    }
                }
            }

            applied.push(...applyImportedLocalSettings(settings));

            if (settings.theme === 'light' || settings.theme === 'dark' || settings.theme === 'auto') {
                setThemePreference(settings.theme, true);
                applied.push('theme');
            }

            const categories = settings.categories && typeof settings.categories === 'object' && !Array.isArray(settings.categories)
                ? normalizeCategories(settings.categories)
                : null;

            if (vault) {
                if (categories) {
                    pushUndo();
                    const snapshot = undoStack[undoStack.length - 1];
                    vault.settings.categories = categories;
                    const saved = await persistVault();
                    if (saved) {
                        applied.push('categories');
                        renderTabs();
                        renderVault();
                    } else {
                        undoStack.pop();
                        updateUndoButton();
                        if (vault) {
                            restoreVaultSnapshot(snapshot, activeProfileId);
                            renderTabs();
                            renderVault();
                        }
                        note += ' Categories could not be saved.';
                    }
                }

                const profileId = typeof settings.activeProfileId === 'string' ? settings.activeProfileId : '';
                if (profileId && vault.profiles.some((profile) => profile.id === profileId)) {
                    activeProfileId = profileId;
                    persistActiveProfile();
                    if (editorView.classList.contains('active')) closeEditor();
                    else renderVault();
                    renderProfiles();
                    applied.push('active profile');
                }
            } else if (categories || settings.activeProfileId) {
                note += ' Unlock the vault to import categories and the active profile.';
            }

            const summary = applied.length
                ? 'Imported ' + applied.join(', ') + '.' + note
                : 'Settings file read, but nothing was applied.' + note;

            if (accountSheetOpen) {
                accountView = 'home';
                accountStatusMessage = summary;
                accountStatusKind = applied.length ? 'success' : 'error';
                accountRender();
            } else {
                showToast(summary, applied.length ? 'success' : 'error');
            }
        }

        /* -------------------------------------------------------------- */
        /* visibility / open-close                                        */
        /* -------------------------------------------------------------- */

        function setOpen(open) {
            const next = !!open;
            if (next) applyTrayGeometry();
            if (!next) cancelTrayGesture();
            isOpen = next;

            tray.classList.toggle('closed', !isOpen);
            pill.classList.toggle('hidden', isOpen);

            if (isOpen) {
                if (authView.classList.contains('active')) lockAuthFocus(authFocusField || authPass);
                touchActivity();
                buildGlass();
                setTimeout(() => {
                    if (accountSheetOpen) return;
                    if (authView.classList.contains('active')) {
                        if (authFocusLocked && authFocusActive()) focusAuthTarget(false);
                    } else if (!editorView.classList.contains('active')) {
                        tray.focus({ preventScroll: true });
                    }
                }, 380);
            } else {
                releaseAuthFocus();
                cancelDrag();
                closeProfileMenu();
                closeAccountSheet(true);
                const active = shadow.activeElement;
                if (active && active !== shadow.body && tray.contains(active)) {
                    try { pill.focus({ preventScroll: true }); } catch (_) { /* ignore */ }
                }
            }
        }

        function toggle() {
            setOpen(!isOpen);
        }

        /* -------------------------------------------------------------- */
        /* event wiring                                                   */
        /* -------------------------------------------------------------- */

        pill.addEventListener('click', () => setOpen(true));

        /* Keep keystrokes inside the tray. Some pages install document-level
           shortcuts that call preventDefault() for printable keys; key events
           cross the closed shadow boundary, so without this guard those page
           handlers also swallow typing in the tray's own fields. */
        const isTypingField = (node) => !!node
            && (node.tagName === 'INPUT' || node.tagName === 'TEXTAREA' || node.tagName === 'SELECT');

        ['keydown', 'keypress', 'keyup', 'beforeinput'].forEach((type) => {
            root.addEventListener(type, (event) => {
                if (!isTypingField(event.target)) return;
                // Let Tab and Escape through so the modal focus trap and any
                // extension-level key handling still see them.
                if (event.key === 'Tab' || event.key === 'Escape') return;
                event.stopPropagation();
                if (type === 'keydown' && vault) touchActivity();
            }, false);
        });

        /* Focus fields ourselves on press. Pages that cancel pointerdown or
           mousedown defaults (custom scroll hosts, canvas apps) also cancel the
           browser's implicit focus, which leaves the field unfocused so keys go
           nowhere. This is also the fallback when a native or overlay scrollbar
           sits on painted coordinates inside the password field. */
        root.addEventListener('pointerdown', (event) => {
            if (event.button !== 0) return;

            if (isTypingField(event.target)) {
                if (event.target === authPass || event.target === authConfirm) {
                    lockAuthFocus(event.target);
                } else {
                    releaseAuthFocus();
                }
                if (shadow.activeElement !== event.target) {
                    try { event.target.focus({ preventScroll: true }); } catch (_) { /* ignore */ }
                }
                return;
            }

            if (!authView.classList.contains('active')) return;

            // A press on Unlock, Import or any other tray control must release
            // the lock so the control's own click/focus behaviour can run.
            releaseAuthFocus();

            const rect = authPass.getBoundingClientRect();
            if (event.clientX < rect.left || event.clientX > rect.right) return;
            if (event.clientY < rect.top || event.clientY > rect.bottom) return;
            if (shadow.activeElement === authPass) return;

            try { authPass.focus({ preventScroll: true }); } catch (_) { /* ignore */ }
            lockAuthFocus(authPass);
        }, true);

        /* A page can steal focus while the user is typing. Recover within the
           auth view only; focus that is still inside the tray (Tab, Unlock,
           modal) is left alone. */
        ['pointerup', 'click'].forEach((type) => {
            window.addEventListener(type, (event) => {
                if (!authFocusLocked || !authFocusActive()) return;
                let hit = null;
                try { hit = shadow.elementFromPoint(event.clientX, event.clientY); } catch (_) { /* ignore */ }
                if (hit !== authPass && hit !== authConfirm) return;
                authFocusField = hit;
                scheduleAuthFocus([0, 30, 100]);
            }, true);

            // Bubble runs after page-level click handlers have tried to focus
            // their composer. Restore the password field before the next key
            // event can be delivered to the page.
            window.addEventListener(type, (event) => {
                if (!authFocusLocked || !authFocusActive()) return;
                let hit = null;
                try { hit = shadow.elementFromPoint(event.clientX, event.clientY); } catch (_) { /* ignore */ }
                if (hit !== authPass && hit !== authConfirm) return;
                authFocusField = hit;
                focusAuthTarget(true);
                scheduleAuthFocus([0, 30, 100]);
            }, false);
        });

        window.addEventListener('focusin', (event) => {
            if (authEventInsideHost(event)) {
                const active = shadow.activeElement;
                if (active === authPass || active === authConfirm) {
                    authFocusField = active;
                    if (!authFocusLocked && authFocusActive()) lockAuthFocus(active);
                } else if (authFocusLocked && isTypingField(active)) {
                    // The modal or another input owns focus; do not steal it.
                    releaseAuthFocus();
                }
                if (authFocusLocked && authFocusActive()) event.stopImmediatePropagation();
                return;
            }

            if (!authFocusLocked || !authFocusActive()) return;
            scheduleAuthFocus([0, 20, 80]);
        }, true);

        window.addEventListener('keydown', (event) => {
            if (!authFocusLocked || !authFocusActive()) return;

            if (!authEventInsideHost(event)) {
                // Focus was stolen (ChatGPT composer). Swallow this key so it
                // cannot land in the page, then put focus back in the tray.
                event.preventDefault();
                event.stopImmediatePropagation();
                focusAuthTarget(true);
                scheduleAuthFocus([0, 40, 120]);
                return;
            }

            // The modal has its own prompt/confirm handlers and focus trap.
            if (!modal.hidden) return;

            const key = event.key;
            if (key === 'Escape') return;
            if (key === 'Tab') {
                // Keep the page from redirecting Tab; the browser still moves
                // focus to the next control inside the tray.
                event.stopImmediatePropagation();
                return;
            }

            event.stopImmediatePropagation();

            const active = shadow.activeElement;
            if (key === 'Enter' && (active === authPass || active === authConfirm)) {
                // The field-level Enter handlers never see this event because
                // propagation is stopped above, so submit exactly once here.
                event.preventDefault();
                submitAuth();
            }
        }, true);

        window.addEventListener('pointerdown', (event) => {
            if (!authFocusLocked) return;
            if (authEventInsideHost(event)) return;
            releaseAuthFocus();
        }, true);

        wireTrayGeometry();

        // A missed pointerup (window switch, alt-tab) must not leave a capture
        // or a drag ghost behind; otherwise the next press is eaten.
        window.addEventListener('blur', () => {
            cancelTrayGesture();
            cancelDrag();
        });
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden) return;
            cancelTrayGesture();
            cancelDrag();
        });

        // Belt-and-braces handle trigger. Chromium occasionally misreports hit
        // testing for elements inside a closed shadow root that sits against the
        // viewport edge, so a pointerdown near the painted handle opens the tray
        // even when the synthetic click never reaches the button.
        document.addEventListener('pointerdown', (event) => {
            if (event.button !== 0 || isOpen) return;
            if (event.clientX < window.innerWidth - 64) return;
            if (Math.abs(event.clientY - window.innerHeight / 2) > 90) return;
            setOpen(true);
        }, true);

        minimizeButton.addEventListener('click', () => setOpen(false));
        themeButton.addEventListener('click', cycleTheme);

        refreshButton.addEventListener('click', async () => {
            if (!vault) {
                showToast('Unlock the vault to refresh.', 'info');
                return;
            }
            if (vaultRefreshBusy) return;

            if (editorView.classList.contains('active')) {
                const discard = await askConfirm(
                    'Discard the unsaved changes in this editor and refresh the vault?',
                    'Refresh vault'
                );
                if (!discard || !vault) return;
            }

            vaultSyncPending = false;
            const refreshed = refreshVaultFromBackground('manual', { notify: true, force: true });
            if (accountSignedIn()) void accountRefreshStatus();
            await refreshed;
        });

        header.addEventListener('pointerdown', (event) => {
            if (event.target !== refreshButton || vault) return;
            showToast('Unlock the vault to refresh.', 'info');
        }, true);

        lockButton.addEventListener('click', async () => {
            if (!vault) return;
            await send({ action: 'vault_lock' }).catch(() => {});
            lockUI(false);
            showToast('Vault locked.', 'info');
        });

        undoButton.addEventListener('click', () => undoLastAction());

        authSubmit.addEventListener('click', submitAuth);
        authPass.addEventListener('keydown', (event) => {
            if (event.key === 'Enter') {
                event.preventDefault();
                submitAuth();
            }
        });
        authConfirm.addEventListener('keydown', (event) => {
            if (event.key === 'Enter') {
                event.preventDefault();
                submitAuth();
            }
        });
        authImport.addEventListener('click', () => importFile.click());

        profileButton.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            openProfileMenu();
        });

        profileClose.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            closeProfileMenu();
        });

        accountButton.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            if (accountSheetOpen) closeAccountSheet();
            else accountOpen('home');
        });

        accountClose.addEventListener('click', (event) => {
            event.preventDefault();
            closeAccountSheet();
        });

        accountBackButton.addEventListener('click', (event) => {
            event.preventDefault();
            accountBack();
        });

        settingsImportFile.addEventListener('change', async () => {
            const file = settingsImportFile.files && settingsImportFile.files[0];
            settingsImportFile.value = '';
            if (!file) return;
            await importSettingsFile(file);
        });

        document.addEventListener('pointerdown', (event) => {
            if (!accountSheetOpen) return;

            let hit = null;
            try { hit = shadow.elementFromPoint(event.clientX, event.clientY); } catch (_) { /* ignore */ }
            if (hit && (tray.contains(hit) || modal.contains(hit))) return;

            closeAccountSheet(true);
        }, true);

        document.addEventListener('pointerdown', (event) => {
            if (profileMenu.hidden) return;

            // A composed path seen from outside the closed shadow root stops at
            // the host, so it never contains the menu itself. Hit-test inside
            // the shadow instead; otherwise every press on a menu row is treated
            // as an outside click and closes the menu before its click fires.
            let hit = null;
            try { hit = shadow.elementFromPoint(event.clientX, event.clientY); } catch (_) { /* ignore */ }
            if (hit && (profileMenu.contains(hit) || profileButton.contains(hit))) return;

            closeProfileMenu();
        }, true);

        addButton.addEventListener('click', () => openEditor(-1));
        cancelButton.addEventListener('click', closeEditor);
        submitButton.addEventListener('click', saveEditor);

        addFieldButton.addEventListener('click', () => {
            if (totalFieldCount() + editorNewPairCount() + 1 > fieldLimit()) {
                blockNewFields();
                return;
            }
            const pair = createPair();
            pair.label.focus();
        });

        profileImportFile.addEventListener('change', async () => {
            const file = profileImportFile.files && profileImportFile.files[0];
            profileImportFile.value = '';
            if (!file) return;
            await importProfileFile(file);
        });

        importFile.addEventListener('change', async () => {
            const file = importFile.files && importFile.files[0];
            importFile.value = '';
            if (!file) return;
            await importVaultFile(file);
        });

        /* activity + keyboard ------------------------------------------- */

        ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll'].forEach((type) => {
            window.addEventListener(type, (event) => {
                if (!event.isTrusted) return;
                if (vault) touchActivity();
            }, { capture: true, passive: true });
        });

        mounted.host.addEventListener('pointerdown', () => {
            if (vault) touchActivity();
        }, true);

        mounted.host.addEventListener('keydown', () => {
            if (vault) touchActivity();
        }, true);

        mounted.host.addEventListener('keydown', (event) => {
            if (event.key === 'Tab' && !modal.hidden) {
                const focusables = [modalInput, modalCancel, modalOk].filter((node) => (
                    node && !node.classList.contains('it-hidden') && !node.disabled
                ));
                if (!focusables.length) return;

                const active = shadow.activeElement;
                const index = focusables.indexOf(active);
                const next = event.shiftKey
                    ? focusables[(index <= 0 ? focusables.length : index) - 1]
                    : focusables[(index + 1) % focusables.length];

                event.preventDefault();
                next.focus();
                return;
            }

            if (event.key !== 'Escape') return;

            if (!modal.hidden) {
                event.preventDefault();
                closeModal(modalMode === 'prompt' ? null : false);
                return;
            }

            if (pendingDrag) {
                cancelDrag();
                return;
            }

            if (accountSheetOpen) {
                event.preventDefault();
                closeAccountSheet();
                return;
            }

            if (!profileMenu.hidden) {
                event.preventDefault();
                closeProfileMenu();
                return;
            }

            if (editorView.classList.contains('active')) {
                event.preventDefault();
                closeEditor();
                return;
            }

            if (isOpen) {
                event.preventDefault();
                setOpen(false);
            }
        }, true);

        document.addEventListener('visibilitychange', () => {
            if (document.hidden) return;
            if (!autoLockEnabled) {
                clearIdle();
                return;
            }
            if (!vault) return;

            const checkSharedActivity = () => {
                if (!vault || !autoLockEnabled) return;
                if (Date.now() - lastActivity > autoLockIntervalMs()) {
                    autoLock();
                } else {
                    scheduleIdle();
                }
            };

            try {
                chrome.storage.local.get(GLOBAL_ACTIVITY_KEY).then((stored) => {
                    const stamp = Number(stored && stored[GLOBAL_ACTIVITY_KEY]);
                    if (Number.isFinite(stamp) && stamp > 0) {
                        lastActivity = Math.min(stamp, Date.now());
                    }
                    checkSharedActivity();
                }).catch(checkSharedActivity);
            } catch (_) {
                checkSharedActivity();
            }
        });

        /* -------------------------------------------------------------- */
        /* public API + boot                                              */
        /* -------------------------------------------------------------- */

        ui = {
            toggle,
            onLocked,
            showFillResult,
            onVaultUpdated(message) {
                const stamp = Number(message && message.updatedAt);
                if (!message || message.updatedAt == null || !Number.isFinite(stamp)) return;

                if (vaultSaveInFlight > 0) {
                    if (vaultUpdatedAt == null || stamp > vaultUpdatedAt) {
                        vaultDeferredUpdatedAt = Math.max(vaultDeferredUpdatedAt || 0, stamp);
                    }
                    return;
                }

                if (!vault || authView.classList.contains('active')) return;
                if (vaultUpdatedAt != null && stamp <= vaultUpdatedAt) return;

                if (vaultRefreshBusy) {
                    if (vaultUpdatedAt != null) {
                        vaultDeferredUpdatedAt = Math.max(vaultDeferredUpdatedAt || 0, stamp);
                    }
                    return;
                }

                if (editorView.classList.contains('active')) {
                    vaultSyncPending = true;
                    updateRefreshButton();
                    showToast('Vault changed in another tab. Save/close and refresh.', 'info');
                    return;
                }

                void refreshVaultFromBackground('other-tab');
            },
            onAccountUpdated() {
                accountRefreshStatus();
                accountRefreshUsage();
            },
            accountOpen,
            accountSignedIn,
            accountPro,
            accountLimits,
            accountUsage,
            accountRefreshStatus,
            accountRender,
            accountSetPlan,
            accountApplyStatus
        };

        setView('auth');
        hydrateIcons(shadow);
        accountRender();
        resolvedTheme = themePref === 'auto' ? detectTheme() : themePref;
        applyTheme();
        syncReveal();
        setOpen(false);

        if (themeQuery) {
            try {
                themeQuery.addEventListener('change', () => {
                    if (themePref !== 'auto') return;
                    const next = detectTheme();
                    if (next !== resolvedTheme) {
                        resolvedTheme = next;
                        applyTheme();
                    }
                });
            } catch (_) {
                /* older engines only support addListener */
            }
        }

        // Media-query change events are unreliable in isolated worlds; poll as
        // a cheap fallback so honouring the OS theme never needs a reload.
        setInterval(() => {
            if (themePref !== 'auto') return;
            const next = detectTheme();
            if (next !== resolvedTheme) {
                resolvedTheme = next;
                applyTheme();
            }
        }, 2500);

        setInterval(() => {
            if (!accountSignedIn()) return;
            /* Do not re-render an open account sheet while the user is typing. */
            if (accountSheetOpen) return;
            void accountRefreshStatus();
        }, ACCOUNT_STATUS_POLL_MS);

        (async () => {
            try {
                const stored = await chrome.storage.local.get([
                    ACTIVE_PROFILE_KEY,
                    THEME_KEY,
                    AUTO_LOCK_ENABLED_KEY,
                    AUTO_LOCK_MINUTES_KEY,
                    GLOBAL_ACTIVITY_KEY,
                    SITE_APPROVAL_KEY,
                    FILL_FEEDBACK_KEY
                ]);
                savedActiveProfileId = stored[ACTIVE_PROFILE_KEY] || null;
                if (stored[THEME_KEY]) setThemePreference(stored[THEME_KEY], false);
                autoLockEnabled = stored[AUTO_LOCK_ENABLED_KEY] === true;
                autoLockMinutes = clampAutoLockMinutes(
                    stored[AUTO_LOCK_MINUTES_KEY] == null
                        ? AUTO_LOCK_DEFAULT_MINUTES
                        : stored[AUTO_LOCK_MINUTES_KEY]
                );
                const storedActivity = Number(stored[GLOBAL_ACTIVITY_KEY]);
                if (Number.isFinite(storedActivity) && storedActivity > 0) {
                    lastActivity = Math.min(storedActivity, Date.now());
                    lastActivityWrite = lastActivity;
                }
                siteApprovalMode = normalizeSiteApprovalMode(stored[SITE_APPROVAL_KEY]);
                fillFeedback = normalizeFillFeedback(stored[FILL_FEEDBACK_KEY]);
            } catch (_) {
                savedActiveProfileId = null;
            }
            try {
                chrome.storage.onChanged.addListener((changes, area) => {
                    if (area !== 'local' || !changes) return;

                    if (changes[FILL_FEEDBACK_KEY]) {
                        fillFeedback = normalizeFillFeedback(changes[FILL_FEEDBACK_KEY].newValue);
                    }

                    if (changes[GLOBAL_ACTIVITY_KEY]) {
                        const stamp = Number(changes[GLOBAL_ACTIVITY_KEY].newValue);
                        if (Number.isFinite(stamp) && stamp > 0) {
                            lastActivity = Math.min(stamp, Date.now());
                            scheduleIdle();
                        }
                    }

                    if (changes[AUTO_LOCK_ENABLED_KEY]) {
                        autoLockEnabled = changes[AUTO_LOCK_ENABLED_KEY].newValue === true;
                        syncAutoLockCopy();
                        if (autoLockEnabled) scheduleIdle();
                        else clearIdle();
                        if (accountSheetOpen) accountRenderSheet();
                    }

                    if (changes[AUTO_LOCK_MINUTES_KEY]) {
                        autoLockMinutes = clampAutoLockMinutes(changes[AUTO_LOCK_MINUTES_KEY].newValue);
                        syncAutoLockCopy();
                        scheduleIdle();
                        if (accountSheetOpen) accountRenderSheet();
                    }

                    if (changes[SITE_APPROVAL_KEY]) {
                        siteApprovalMode = normalizeSiteApprovalMode(changes[SITE_APPROVAL_KEY].newValue);
                        approvedDropHosts.clear();
                        if (accountSheetOpen) accountRenderSheet();
                    }

                    if (changes[THEME_KEY]) {
                        const nextTheme = changes[THEME_KEY].newValue;
                        const pref = nextTheme === 'dark' || nextTheme === 'light' || nextTheme === 'auto'
                            ? nextTheme
                            : 'light';
                        if (pref !== themePref) {
                            setThemePreference(pref, false);
                            if (accountSheetOpen) accountRenderSheet();
                        }
                    }

                    if (changes[ACTIVE_PROFILE_KEY]) {
                        const nextId = changes[ACTIVE_PROFILE_KEY].newValue;
                        savedActiveProfileId = typeof nextId === 'string' && nextId ? nextId : null;

                        if (vault && savedActiveProfileId
                            && vault.profiles.some((profile) => profile.id === savedActiveProfileId)
                            && activeProfileId !== savedActiveProfileId) {
                            activeProfileId = savedActiveProfileId;
                            renderProfiles();
                            if (editorView.classList.contains('active')) closeEditor();
                            else renderVault();
                        }
                    }
                });
            } catch (_) {
                /* ignore */
            }
            syncAutoLockCopy();
            void accountRefreshUsage();
            void accountRefreshStatus();
            await refreshStatus();
        })();

        // Keep a reference so older code paths do not collect the tray accidentally.
        void tray;
    }

    initUI();
})();
