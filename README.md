# Infotray

Encrypted identity vault with secure in-page autofill. A floating glass tray that stays out of
the way until you need it: open it with `Alt + I` (or the toolbar button), then drag a saved field
straight onto any form input.

![Infotray](store/screenshot-light-1280x800.png)

## Highlights

- **Liquid-glass tray** — floating, full-height glass panel built with a real `feDisplacementMap`
  refraction engine (vendored `liquid-glass.js`), not flat CSS blur.
- **Encrypted at rest** — vault is sealed with AES-GCM 256; the key comes from PBKDF2-SHA256
  (600,000 iterations for new vaults) and lives only in `chrome.storage.session` (memory only).
- **Device-bound keys** — a second, non-extractable AES key in IndexedDB wraps the vault. Copying
  the stored blob (or a backup) alone is not enough to decrypt the live vault.
- **Master password never stored** — wrong passwords are rejected in the background service worker.
- **Drag to fill** — drag a row onto a text input or file upload to fill it instantly. No clipboard
  round-trip, no page permissions beyond content-script injection.
- **Site confirmation** — the first credential drop on a new site asks for confirmation, so a
  lookalike or malicious page cannot silently receive a password.
- **Keyboard friendly** — every row is focusable; `Enter`/`Space` copies the value. `Esc` closes the
  editor, profile menu, then the tray, in that order.
- **Profiles** — keep separate vaults for Self, family or clients. The round avatar in the header
  opens a menu to switch, update, delete, export or import a profile.
- **Categories and recency** — most-used fields first, then A–Z; previously pinned fields stay on
  top. Categories stay one tap away as pills.
- **Multi-field editor** — each **Add field** row saves its own label + value, so one trip through
  the editor can add several fields at once.
- **Encrypted backup** — export a single profile as an encrypted backup from its menu row, and
  import it into any profile. Profile backups are AES-GCM sealed with their own password. Older
  whole-vault backups can still be imported from the lock screen.
- **Light / dark / auto** — follows the OS theme unless you pick one; the choice is remembered.
- **Undo and auto-lock** — undo the last add, edit or delete; the vault locks itself after 5 minutes
  of inactivity.

## Install (unpacked)

1. Open `chrome://extensions` (Chrome) or `edge://extensions` (Edge).
2. Enable **Developer mode**.
3. Choose **Load unpacked** and select the `extension/` folder of this repository.
4. Pin the Infotray icon, or press `Alt + I` on any normal web page.

The extension has no build step: `extension/` is the shippable folder.

## Use it

| Action | How |
|---|---|
| Open / close tray | `Alt + I`, the toolbar icon, or the right-edge tab |
| Unlock | Master password → **Unlock** |
| Add fields | **+ New field** → fill one or more label/value pairs → **Save field** |
| Fill a form | Drag a row onto a text input or file picker |
| Copy instead of drag | Focus a row, press `Enter` or `Space`, then paste (`Ctrl/Cmd + V`) |
| Profiles | Round avatar in the header → switch, update, delete, export or import |
| Update active profile | Avatar menu → **Update profile** (or the pencil on any profile row) |
| Add a profile | Avatar menu → **+ Add profile** |
| Back up one profile | Avatar menu → download icon on that profile's row |
| Restore a profile | Avatar menu → upload icon on the target profile's row |
| Whole-vault import | On the lock screen → **Import backup** |
| Lock now | Padlock icon in the tray header |

### What can be filled

- Text inputs, textareas and `contenteditable` regions in the page and in same-origin or
  cross-origin iframes (content script runs in every frame).
- File inputs: drag a field that has an attachment; the file is attached to the input.
- Other control types (select, radio, checkbox, date) are deliberately not auto-filled.
- The first password/email drop on a site asks for confirmation; approve once per page load.

## Security model

- **Vault format:** a portable password envelope `{ v: 1, kdf, iv, data }` wrapped inside a
  device envelope `{ v: 3, device: { iv, data } }`. Only the device envelope is stored locally.
- **Key derivation:** PBKDF2-HMAC-SHA-256, 600,000 iterations, 16-byte random salt per vault.
  Older 310,000-iteration vaults are upgraded transparently on the next successful unlock.
- **Encryption:** AES-GCM 256 with a fresh 12-byte IV per save. Tampering fails authentication.
- **Device-bound key:** a non-extractable AES-GCM key is generated in IndexedDB and used to seal the
  device envelope. It never leaves the browser profile, so a stolen `chrome.storage.local` blob or
  exported file cannot be decrypted with the password alone.
- **Key lifetime:** the derived key is written to `chrome.storage.session` with access limited to
  trusted extension contexts; it is cleared on lock, on manual lock, after 5 minutes of inactivity,
  and when the browser session ends.
- **Portable backups:** profile and whole-vault exports contain only the password envelope, so they
  can be restored on another device. They are deliberately not device-bound.
- **No network:** the extension makes no requests. There is no analytics, sync or remote config.
- **UI isolation:** the tray lives in a closed shadow root with `all: initial` reset, so host page
  CSS cannot leak in and vault text cannot leak out through the DOM.
- **Domain locks:** legacy per-field domain locks are still enforced at drag time. Independently,
  the first credential drop on a new site asks for confirmation; approval lasts until reload.
- **No stored password:** the master password is never written to disk, and no password verifier is
  stored. Unlock succeeds only if AES-GCM authentication of the vault succeeds.

### Storage limits

- A vault lives in `chrome.storage.local` under `infotray_vault_enc_v1`, sealed by a device key that
  lives in the extension's IndexedDB.
- Each attachment is capped at 2.5 MB; large files are rejected with a toast.
- Exports are password-only envelopes, so a backup is useless without the master password and can be
  restored on another device.

## Privacy

See [PRIVACY.md](PRIVACY.md). Short version: everything stays on the device, nothing is transmitted,
and only the data you type into the tray is stored.

## Project layout

| Path | What it is |
|---|---|
| `extension/` | The shippable Manifest V3 extension |
| `extension/content.js` | Tray UI, vault model, drag-to-fill, keyboard handling |
| `extension/background.js` | Crypto service worker (PBKDF2, AES-GCM, device key, session key) |
| `extension/liquid-glass.js` | Vendored liquid-glass refraction engine |
| `extension/manifest.json` | MV3 manifest, icons, `Alt+I` command |
| `dist/` | Upload-ready store zip |
| `store/` | Listing copy and 1280×800 screenshots |

## Packaging for the store

The upload bundle is produced with:

```powershell
Compress-Archive -Path extension\* -DestinationPath dist\infotray-2.1.3.zip -Force
```

The archive contains `manifest.json` at its root, as both Chrome Web Store and Edge Add-ons expect.
Store checklist:

- [x] MV3 manifest, `name`, `description`, `version` and 16/48/128 px icons
- [x] No remote code, no `eval`, no inline scripts
- [x] Single required permission (`storage`); content script matches `<all_urls>`
- [x] Encrypted storage, memory-only key, idle auto-lock
- [x] Device-bound vault key in IndexedDB; portable password-only backups
- [x] First-credential site confirmation
- [x] No network requests, no analytics

## Changelog

### Infotray 2.1.3

- Added a full-width **Update profile** row above **Add profile** in the avatar menu; it edits
  the active profile's display name with the existing glass modal, prefilled and validated to
  1-40 characters.
- The per-profile pencil action is now labelled **Update profile** for consistency.
- No crypto, storage-format, attachment, permission or storage-key changes.
- The vendored glass fallback no longer attempts a page-origin worker, so the tray makes no
  requests at all.
- Profile updates report success only after the encrypted vault is saved; a locked or failed save
  keeps the previous name and reports the error.

### 2.1.2

- Hotfix only; no feature, copy, colour, icon, permission or storage-format change.
- Scrollbars on the auth, editor and modal surfaces are now invisible while wheel,
  drag and keyboard scrolling keep working; the tray still scrolls on short viewports.
- Profile menu actions (add, rename, delete, export, import) now fire on a real
  pointer press. The outside-click check was seeing the closed shadow root as
  "outside" and closing the menu before its buttons received the click.
- Typing and focus are hardened. Page-level key handlers can no longer swallow
  keystrokes from tray fields, and the field is focused explicitly on press when a
  page cancels pointer/mouse defaults or a native scrollbar covers the control.

### 2.1.1

- Responsiveness pass only; no feature, copy, colour or icon changes.
- The tray can be moved by dragging its background and resized from all four edges and four
  corners, with an 8 px viewport gap and a 260 × 220 px minimum.
- Position and size are remembered across page loads and browser restarts
  (`chrome.storage.local`, `infotray_tray_geom_v1`); the vault format is untouched.
- Minimise still uses the existing × and the vertical `INFO` handle restores the exact geometry.
- Below 620 px wide the tray docks to the bottom with 12 px side margins and hidden resize
  handles; widening the window restores the floating geometry.
- Short viewports and ~200% zoom clamp the tray inside the viewport; auth/editor/list content
  scrolls internally.

### 2.1.0

- Compact header with a round profile avatar; add, rename, delete, export and import profiles
  from one dropdown.
- Removed the vault search bar and the old profile strip for a cleaner tray.
- Simplified editor: multiple **Label + Value** pairs, no attachment, category, pin or domain
  controls. Existing attachments, logins, pins and domain locks are preserved untouched.
- Per-profile encrypted backup (PBKDF2 + AES-GCM) from the profile menu.
- Grey liquid-glass palette replaces the previous blue accents.
- Security hardening: the stored vault is additionally sealed with a non-extractable, device-bound
  key in IndexedDB; new and upgraded vaults use PBKDF2 at 600,000 iterations; the first
  password/email drop on a site asks for confirmation.

### 2.0.0

- Encrypted vault, profiles, drag-to-fill, liquid-glass tray and store packaging.

## Credits

The glass rendering is provided by the open-source **liquid-glass-web** engine by Meapri
(`extension/liquid-glass.js`, vendored as a UMD build). All tray, editor and modal visuals build on
its displacement-map filters.

## License

Proprietary and all rights reserved. See [LICENSE](LICENSE) and [NOTICE.md](NOTICE.md).

COPYING THIS EXTENSION'S FUNCTIONALITIES, CODE, DESIGN, AND IDEA ARE STRICTLY RESTRICTED. THIS IDEA IS PATENTED, INCLUDING FUNCTIONALITIES, DESIGN, FUNCTIONS, FEATURES, AND CODE AND BUILDS.

## Known limitations

- Single-device: there is no cloud sync; move data with an encrypted backup.
- The local vault is bound to this browser profile. If the extension's IndexedDB (device key) is
  cleared, restore a portable backup; the password alone cannot open the old local blob.
- Site confirmation is per page load, not a persistent allowlist.
- Drag-to-fill intentionally supports text and file inputs only.
- On `chrome://`, `edge://` and other privileged pages, content scripts cannot run, so the tray is
  unavailable there.
