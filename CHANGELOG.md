# Changelog

All notable changes to Infotray. The extension version is the manifest version.

## Infotray 2.1.3 — 9 December 2026

- Added a full-width **Update profile** row above **Add profile** in the avatar menu. It edits the
  active profile's display name using the existing glass modal, prefilled with the current name
  and validated to 1-40 characters.
- The per-profile pencil action is now labelled **Update profile** for consistency. It still edits
  the profile on that row.
- No cryptography, vault-format, attachment, storage-key, or permission changes. The extension
  remains fully local and offline.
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
