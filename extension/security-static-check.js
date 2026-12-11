#!/usr/bin/env node
/*
 * Development-only static security checks for the Infotray extension.
 * This file is not referenced by manifest.json and is not part of the runtime;
 * exclude it from store packages if packaging from a wildcard path.
 *
 * Run: node extension/security-static-check.js
 */

'use strict';

const fs = require('fs');
const path = require('path');

const root = __dirname;
const content = fs.readFileSync(path.join(root, 'content.js'), 'utf8');
const background = fs.readFileSync(path.join(root, 'background.js'), 'utf8');

const failures = [];

function check(name, condition, detail) {
    if (condition) {
        console.log('PASS ' + name);
        return;
    }
    failures.push(name + (detail ? ' (' + detail + ')' : ''));
    console.error('FAIL ' + name + (detail ? ' — ' + detail : ''));
}

function caseBlock(source, action, nextAction) {
    const start = source.indexOf("case '" + action + "': {");
    if (start < 0) return '';
    const end = nextAction ? source.indexOf("case '" + nextAction + "': {", start + 1) : -1;
    return end > start ? source.slice(start, end) : source.slice(start);
}

/* C1 — cross-frame vault payload leak. */
const isTopDeclarations = content.match(/const IS_TOP\s*=/g) || [];
check('content.js has exactly one IS_TOP declaration', isTopDeclarations.length === 1,
    'found ' + isTopDeclarations.length);
check('content.js computes SAME_ORIGIN_TOP from window.top.document',
    /let SAME_ORIGIN_TOP\s*=\s*IS_TOP;/.test(content) && /window\.top\.document/.test(content));
check('it_frame_drop ignores cross-origin frames before agent.onDrop',
    /message\.action === 'it_frame_drop'[\s\S]{0,400}!IS_TOP\s*&&\s*!SAME_ORIGIN_TOP[\s\S]{0,200}agent\.onDrop\(message\)/.test(content));
check('it_drag_start is gated to same-origin frames',
    /message\.action === 'it_drag_start'[\s\S]{0,150}if \(!SAME_ORIGIN_TOP\) return;/.test(content));
check('it_drag_end is gated to same-origin frames',
    /message\.action === 'it_drag_end'[\s\S]{0,150}if \(!SAME_ORIGIN_TOP\) return;/.test(content));

/* File-fill confirmation. */
check('file payloads require site confirmation',
    /function isSensitivePayload[\s\S]{0,400}payload\.kind === 'file'\s*\|\|\s*payload\.file/.test(content));
check('file input targets require site confirmation',
    /function confirmSensitiveDrop\(payload, fileTarget\)/.test(content) &&
    /confirmSensitiveDrop\(dragPayload, isFileTarget\)/.test(content));

/* M1 — vault operations are top-frame only; relays remain available. */
const topFrameMatch = background.match(/const TOP_FRAME_ONLY = new Set\(\[([\s\S]*?)\]\);/);
check('TOP_FRAME_ONLY is declared', !!topFrameMatch);
const topFrameBody = topFrameMatch ? topFrameMatch[1] : '';
const vaultActions = [
    'vault_status',
    'vault_setup',
    'vault_unlock',
    'vault_get',
    'vault_touch',
    'vault_save',
    'vault_lock',
    'vault_export',
    'vault_import'
];
vaultActions.forEach((action) => {
    check('TOP_FRAME_ONLY includes ' + action,
        new RegExp("'" + action + "'").test(topFrameBody));
});
check('it_relay is not top-frame restricted', !/'it_relay'/.test(topFrameBody));
check('it_relay_to_top is not top-frame restricted', !/'it_relay_to_top'/.test(topFrameBody));
check('background enforces sender.frameId === 0', /sender\.frameId\s*!==\s*0/.test(background));

/* H3 — stale Pro cache refresh TTL. */
check('PLAN_REFRESH_TTL_MS is five minutes',
    /const PLAN_REFRESH_TTL_MS\s*=\s*5\s*\*\s*60\s*\*\s*1000;/.test(background));
check('auth session normalizes planCheckedAt',
    /planCheckedAt:\s*toEpochMs\(value\.planCheckedAt\)\s*\|\|\s*0/.test(background));
const refreshCount = (background.match(/planCheckedAt:\s*Date\.now\(\)/g) || []).length;
check('login and refresh both stamp planCheckedAt', refreshCount >= 2,
    'found ' + refreshCount);
check('account_status refreshes a stale plan',
    /case 'account_status'[\s\S]{0,700}PLAN_REFRESH_TTL_MS[\s\S]{0,500}refreshAuthSession\(\)/.test(background));
check('account_status returns no token', !/case 'account_status'[\s\S]{0,1400}token:/.test(background));
check('background coalesces and backs off plan refreshes',
    /planRefreshPromise/.test(background) && /planRefreshRetryAt/.test(background));
check('content polls status so the TTL is applied while a tab stays open',
    /ACCOUNT_STATUS_POLL_MS/.test(content) &&
    /setInterval\([\s\S]{0,320}accountRefreshStatus\(\);[\s\S]{0,40}ACCOUNT_STATUS_POLL_MS/.test(content));

/* L5 — serialized vault payload cap before encryption/decryption. */
check('MAX_VAULT_JSON_BYTES is 12 MB',
    /const MAX_VAULT_JSON_BYTES\s*=\s*12\s*\*\s*1024\s*\*\s*1024;/.test(background));
const saveBlock = caseBlock(background, 'vault_save', 'vault_lock');
const importBlock = caseBlock(background, 'vault_import', 'account_status');
check('vault_save caps serialized payload before encryption',
    /serializedByteSize\(vault\)\s*>\s*MAX_VAULT_JSON_BYTES[\s\S]{0,900}encryptJson\(/.test(saveBlock));
check('vault_import caps serialized payload before import',
    /serializedByteSize\(backup\)\s*>\s*MAX_VAULT_JSON_BYTES/.test(importBlock));
check('oversized payloads return VAULT_TOO_LARGE',
    /error:\s*'VAULT_TOO_LARGE'/.test(background));

if (failures.length) {
    console.error('\n' + failures.length + ' static security check(s) failed.');
    process.exit(1);
}

console.log('\nAll extension static security checks passed.');
