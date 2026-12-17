# Changelog

All notable changes to Infotray. The extension version is the manifest version.

## Infotray 2.2.9 — 17 December 2026

Host-reattachment and storage-headroom release. The vault format, cryptography, host permissions,
pinned extension ID and network behavior are unchanged; `unlimitedStorage` is added to the manifest
permissions.

- TikTok and other hydration-driven SPAs replace the document DOM after `document_idle`. The content
  script now reattaches the existing tray host to the new `document.documentElement` instead of
  rebuilding it, so the closed shadow root, listeners, geometry and state survive. A throttled
  `MutationObserver`, a 500 ms reattach guard and a 1.5-second fallback cover repeated replacements
  and a replaced document root; closing the tray only toggles classes.
- The serialized vault limit rises from 12 MB to 40 MB in the content script's pre-save check and in
  the background `vault_save`/`vault_import` guard, with matching 40 MB error toasts.
- `unlimitedStorage` is declared, removing the default `chrome.storage.local` quota while the 40 MB
  processing bound remains.
- Pro file uploads keep up to 10 attachments with a 2.5 MB per-file cap (10 × 2.5 MB).
- Retained from 2.2.8: dark-theme row contrast, Light/auto-lock-off/Glass defaults, legacy
  settings-import fallback and page-fill undo.
- Retained from 2.2.7 and earlier: global unlock window, cross-tab settings and fields, ChatGPT
  focus guard, header Refresh, auto-lock draft save, site approvals and Animation effects. If the
  tray does not appear, set Site access to **On all sites**.
- Rebuilt the release package as `infotray-2.2.9.zip` with `manifest.json` at the ZIP root. The
  archive has 9 entries, including `glassfx.js`.

## Infotray 2.2.8 — 17 December 2026

Polish and page-fill-undo release. The vault format, cryptography, permissions, host permissions,
network behavior and pinned extension ID are unchanged.

- Dark-theme vault rows now force readable white labels plus high-contrast values, tags and row
  actions instead of inheriting page colors.
- New installs default to the Light theme, auto-lock off, and Glass border fill feedback at
  2400 ms with the highlight lap on.
- Older settings exports that omit `fillFeedback` now apply the current Glass border default to
  the current tab and every open tab instead of keeping a stale glow or tick style.
- Undo now reverses page fills as well as vault edits. The content script captures the target
  field before mutation and restores the exact pre-drop value; an empty field returns to empty.
  The background stores opaque per-tab registrations (20 entries, 10-minute TTL), routes the undo
  back to the owning frame, and clears them on lock, tab close and navigation.
- The header Undo picks the newest action by timestamp and falls back to the other stack if the
  frame or entry is gone.
- Preserved from 2.2.7: global unlock window, shared activity, cross-tab settings and field sync,
  background lock expiry, ChatGPT focus guard, header Refresh, auto-lock draft save and site
  approvals.
- Preserved from 2.2.5: Account > Animation effects and the `glassfx.js` engine, now defaulting to
  the 2.4-second Glass border with one highlight lap.
- Rebuilt the release package as `infotray-2.2.8.zip` with `manifest.json` at the ZIP root. The
  archive has 9 entries, including `glassfx.js`.

## Infotray 2.2.7 — 16 December 2026

Global unlock and settings-sync release. The vault format, cryptography, permissions, host
permissions, network behavior and pinned extension ID are unchanged.

- One unlock now lasts the configured auto-lock window across new tabs and sites. The background
  keeps a shared `infotray_last_activity` clock in `chrome.storage.local`, the newest of the shared
  and session stamps wins, and an expired key is cleared with an `it_locked` broadcast to every tab.
- Auto-lock defaults to 10 minutes and supports 1 to 120 minutes or off. Turning it off keeps the
  vault unlocked until a manual lock or browser close. A new tab inside the window loads the same
  vault and fields without asking for the master password again.
- Settings are global across open and future tabs. Auto-lock state, auto-lock minutes, site
  approvals and theme changes apply to every tab through `chrome.storage.onChanged`, and the idle
  timer re-reads the shared settings and activity before it locks.
- Activity now includes trusted pointer, keyboard, wheel, touch and scroll events anywhere on the
  page while the vault is unlocked, throttled to one shared write every 15 seconds.
- Preserved from 2.2.6: ChatGPT master-password focus guard, versioned `STALE_VAULT` saves,
  `it_vault_updated` cross-tab field sync, header Refresh, and auto-lock draft save.
- Preserved from 2.2.5: Account > Animation effects with Green tick, Simple glow and Glass border,
  the 1.3-second Simple glow default, the optional highlight lap and the `glassfx.js` engine.
- Rebuilt the release package as `infotray-2.2.7.zip` with `manifest.json` at the ZIP root. The
  archive has 9 entries, including `glassfx.js`.

## Infotray 2.2.6 — 15 December 2026

Vault-sync and focus-hardening release. The vault format, cryptography, permissions, host
permissions, network behavior and pinned extension ID are unchanged.

- Added an unlock focus guard for pages such as ChatGPT that move focus to their own composer. The
  master-password field keeps focus, and keystrokes stolen by the page are redirected into the tray
  instead of the page.
- Added versioned vault state. Saves carry `expectedUpdatedAt`; a save based on an older vault is
  rejected as `STALE_VAULT` and the latest vault is loaded instead of overwriting newer data.
- Added cross-tab sync through `it_vault_updated` broadcasts and storage changes. A change in one
  tab refreshes the others, and an open editor keeps its draft while a pending sync is shown.
- Added the header Refresh control. It reloads the latest vault on demand and marks itself when a
  cross-tab update is waiting.
- Auto-lock now saves an open field draft to the encrypted vault before locking, with a toast that
  reports whether the draft was saved.
- Undo covers add, edit, delete, category rename and profile changes; field edits and the active
  profile persist across tabs and unlocks.
- Preserved from 2.2.5: Account > Animation effects with Green tick, Simple glow and Glass border,
  a 1–5 second duration, an optional highlight lap, Dark/Light preview and the `glassfx.js` engine.
- Rebuilt the release package as `infotray-2.2.6.zip` with `manifest.json` at the ZIP root. The
  archive has 9 entries, including `glassfx.js`.

## Infotray 2.2.5 — 15 December 2026

Animation-effects release. The vault format, cryptography, permissions, host permissions, network
behavior and pinned extension ID are unchanged.

- Added Account > Animation effects. Choose **Green tick**, **Simple glow** or **Glass border** for
  the filled-field confirmation, set the visible duration from 1 to 5 seconds, add one highlight lap
  to the glass border, and preview on a Dark or Light page with **Preview** and **Replay**.
- Defaults are Simple glow at 1.3 seconds with the highlight off. The green tick is drawn only when
  it is the selected style.
- Added `extension/glassfx.js`, the reference-exact glass-border engine. The border is a static ring
  with a short opacity fade: no filters, no backdrop filter and no loop. The glow and tick match the
  reference.
- Effects are local and one-shot: created only for a real drop or a preview, removed when the effect
  ends, and no API call is made. The preference is stored locally.
- Rebuilt the release package as `infotray-2.2.5.zip` with `manifest.json` at the ZIP root. The
  archive has 9 entries, including `glassfx.js`.

## Infotray 2.2.4 — 15 December 2026

Interface and settings-portability release. The vault format, cryptography, permissions, host
permissions, network behavior and pinned extension ID are unchanged.

- Redesigned the account header and sheet footer. The footer keeps **Sign in** or **Sign out**
  visible beside the current plan actions on the account home and settings views.
- Profiles now open in an in-tray sheet layered above the vault list instead of a detached menu.
  Rows use explicit hover and selected states; switch, update, delete, export and import stay inside
  the tray.
- The Pro account ring is now a static rainbow glow with no animation. Free and guest states have
  no glow.
- Account > Settings data exports and imports appearance, auto-lock, site approvals and categories,
  and includes an encrypted vault payload when the vault is unlocked. The master password is
  required to include or restore fields; import can keep the current vault and apply settings only
  or replace it with the encrypted fields in the file.
- Filled fields are confirmed with a short-lived liquid-glass border around the target field. The
  old green tick/checkmark is removed.
- Preserved from 2.2.3: Ask every time / Auto-trust / Never ask Site approvals, 10-minute default
  auto-lock configurable from 1–120 minutes or off, and hidden/associated file-input resolution for
  drag-drop, including empty-MIME files.
- Preserved security baseline: same-origin iframe-only fill, top-frame-only vault actions,
  five-minute plan refresh with cached fallback, and the 12 MB serialized vault cap.
- Rebuilt the release package as `infotray-2.2.4.zip` with `manifest.json` at the ZIP root.

## Infotray 2.2.3 — 14 December 2026

Interface and local-settings release. The vault format, cryptography, permissions, host permissions,
network behavior and pinned extension ID are unchanged.

- Redesigned the tray header and account sheet. The profile control is a compact icon (theme →
  profile → undo → lock → account → close). The account sheet is a compact neutral panel with
  hero, plan, usage, Preferences, Security, Site approvals, Plan and Support sections; signed-out
  users can open a dedicated Local settings view.
- Auto-lock now defaults to 10 minutes and is configurable. Account > Security has an On/Off
  switch and a 1–120 minute field with Save. Turning it off leaves the header lock icon for manual
  locking; lock-screen copy and toasts follow the setting.
- Added Site approvals: **Ask every time** (default; one prompt per site per page load), **Auto-trust**
  (no prompt) and **Never ask** (blocks sensitive and file drops on unapproved sites).
- File drag-drop now resolves hidden or associated file inputs behind visible upload buttons,
  labels, `aria-controls` triggers and nearby forms. Empty-MIME files are accepted and filled as
  `application/octet-stream`. A file payload aimed at a text input reports `file-target-required`.
- Local settings can be exported and imported (theme, auto-lock, site approvals, categories) without
  exporting vault contents.
- Preserved from 2.2.2: same-origin iframe-only fill, top-frame-only vault actions, file-drop site
  approval, five-minute plan refresh with cached fallback, and the 12 MB serialized vault cap.
- Rebuilt the release package as `infotray-2.2.3.zip` with `manifest.json` at the ZIP root.

## Infotray 2.2.2 — 11 December 2026

Security hardening release. The vault format, cryptography, permissions, host permissions and
pinned extension ID are unchanged.

- Same-origin iframe fill only: cross-origin frames now ignore `it_drag_start`, `it_frame_drop`
  and `it_drag_end`, so a hostile embedded frame cannot receive a relayed plaintext field.
- Any drag that carries a file now requires site confirmation, even when the label does not look
  like a credential; file input targets are confirmed explicitly.
- Vault actions (`vault_status`, `vault_setup`, `vault_unlock`, `vault_get`, `vault_touch`,
  `vault_save`, `vault_lock`, `vault_export`, `vault_import`) are top-frame only. Iframes can only
  relay fill results; they cannot read, save, export or import the vault.
- `account_status` refreshes a stale plan at most once every five minutes through
  `/api/auth/me`, coalesces concurrent refreshes, backs off after a failed check and keeps the
  cached plan when offline.
- `vault_save` and `vault_import` reject a serialized payload over 12 MB before encryption or key
  derivation with `VAULT_TOO_LARGE`.
- Rebuilt the release package as `infotray-2.2.2.zip` with `manifest.json` at the ZIP root.

## Infotray 2.2.1 — 11 December 2026

- Header/UI refresh only. The profile control is now a separate rectangular button in the header,
  moved beside the circular account control; it keeps the same profile menu actions.
- The circular account control now shows plan state with a glow: mint for Free and an animated
  rainbow ring for Pro. Signed-out guests use a neutral ring.
- Removed the FREE/PRO badge from the account button. The plan is announced in the tooltip and
  accessible label instead.
- No changes to account, plan gating, vault format, cryptography, permissions, host permissions,
  pinned extension ID or network behavior.
- Rebuilt the release package as `infotray-2.2.1.zip` with `manifest.json` at the ZIP root.

## Infotray 2.2.0 — 10 December 2026

- Extension-first release. The extension now owns the account sheet, plan and usage display,
  referral entry, Pro purchase entry point, payment-status polling and bug reporting. The website
  is a download-only surface.
- Added optional Google sign-in with PKCE, a pinned extension ID
  (`plhfdejgildalnehgcmpiaoajooedgpc`) and the public OAuth redirect URI
  `https://plhfdejgildalnehgcmpiaoajooedgpc.chromiumapp.org/`.
- Added `config.js` with public values only: backend base URL, public Google OAuth client ID and
  extension version. No OAuth client secret or payment secret ships in the extension.
- Manifest permissions are now `storage` and `identity`, plus the host permission
  `https://infotrayserver-1.onrender.com/*`. The all-sites content script still provides the tray
  and drag-to-fill.
- The vault and fill engine still make no network requests. Network access is limited to explicit
  account actions: sign-in, plan refresh, referral validation or redemption, Pro checkout and
  payment status, and bug reports. Those actions send account, plan, referral, payment and
  bug-report metadata, never vault fields, values, files or decryption material.
- Free limits: 2 profiles, 10 saved fields (2 while signed out), 50 drag-to-fill drops, no file
  uploads. Pro is a one-time ₹499 lifetime purchase with unlimited profiles, fields and drags plus
  file uploads up to 2.5 MB each.
- Added the backend-hosted checkout flow. Pro is activated on the extension account only after the
  backend verifies payment.
- Rebuilt the release package as `infotray-2.2.0.zip` with `manifest.json` at the ZIP root.
- No changes to the vault format, PBKDF2/AES-GCM cryptography, device-bound key, encrypted
  backups, auto-lock, site confirmation or KeyPress behavior.

## Infotray 2.1.3 — 9 December 2026

- Added a full-width **Update profile** row above **Add profile** in the avatar menu. It edits the
  active profile's display name using the existing glass modal, prefilled with the current name
  and validated to 1-40 characters.
- The per-profile pencil action is now labelled **Update profile** for consistency. It still edits
  the profile on that row.
- No cryptography, vault-format, attachment, storage-key, or permission changes. The extension
  remained fully local and offline in this version.
- Hardened the vendored glass fallback so the content script never attempts a page-origin
  worker; the tray now makes no requests at all.
- Profile updates now report success only after the encrypted vault is saved. A locked or failed
  save restores the previous in-memory name and reports the error instead of a false success.

## 2.1.2

- Hotfix only; no feature, copy, colour, icon, permission or storage-format change.
- Scrollbars on the auth, editor and modal surfaces are invisible while wheel, drag and keyboard
  scrolling keep working; the tray still scrolls on short viewports.
- Profile menu actions (add, update, delete, export, import) fire on a real pointer press. The
  outside-click check was seeing the closed shadow root as "outside" and closing the menu before
  its buttons received the click.
- Typing and focus are hardened. Page-level key handlers can no longer swallow keystrokes from
  tray fields, and the field is focused explicitly on press when a page cancels pointer/mouse
  defaults or a native scrollbar covers the control.

## 2.1.1

- Responsiveness pass only; no feature, copy, colour or icon changes.
- The tray can be moved by dragging its background and resized from all four edges and four
  corners, with an 8 px viewport gap and a 260 × 220 px minimum.
- Position and size are remembered across page loads and browser restarts.
- Below 620 px wide the tray docks to the bottom; short viewports and ~200% zoom clamp the tray
  inside the viewport.

## 2.1.0

- Compact header with a round profile avatar; add, update, delete, export and import profiles from
  one dropdown.
- Removed the vault search bar and the old profile strip for a cleaner tray.
- Simplified editor with multiple Label + Value pairs; existing attachments, logins, pins and
  domain locks are preserved untouched.
- Per-profile encrypted backup (PBKDF2 + AES-GCM) from the profile menu.
- Grey liquid-glass palette replaces the previous blue accents.
- Security hardening: device-bound key in IndexedDB, PBKDF2 at 600,000 iterations, and first
  password/email drop confirmation per site.

## 2.0.0

- Encrypted vault, profiles, drag-to-fill, liquid-glass tray and store packaging.

---

Infotray is proprietary software. Copyright (c) 2026 Infotray. All rights reserved. See
`LICENSE` and `NOTICE.md`.

COPYING THIS EXTENSION'S FUNCTIONALITIES, CODE, DESIGN, AND IDEA ARE STRICTLY RESTRICTED. THIS IDEA IS PATENTED, INCLUDING FUNCTIONALITIES, DESIGN, FUNCTIONS, FEATURES, AND CODE AND BUILDS.
