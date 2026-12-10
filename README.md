# Infotray 2.2.1

Encrypted identity vault with secure in-page autofill. A floating glass tray that stays out of
the way until you need it: open it with `Alt + I` (or the toolbar button), then drag a saved field
straight onto any form input.

![Infotray](store/screenshot-light-1280x800.png)

Infotray 2.2.1 is an extension-first release. The vault, field values and files stay on the
device. An optional Google account adds plan, referral, purchase and bug-report features; those
actions contact the Infotray backend explicitly and never receive vault contents. The website is
download-only.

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
- **Profiles** — keep separate vaults for Self, family or clients. The rectangular profile
  control in the header opens a menu to switch, update, delete, export or import a profile.
- **Plan glow** — the circular account button shows Free with a mint ring and Pro with an
  animated rainbow ring. The old FREE/PRO badge is gone; the plan is announced in the tooltip
  and accessible label.
- **Categories and recency** — most-used fields first, then A–Z; previously pinned fields stay on
  top. Categories stay one tap away as pills.
- **Multi-field editor** — each **Add field** row saves its own label + value, so one trip through
  the editor can add several fields at once.
- **Encrypted backup** — export a single profile as an encrypted backup from its menu row, and
  import it into any profile. Profile backups are AES-GCM sealed with their own password. Older
  whole-vault backups can still be imported from the lock screen.
- **Optional account** — the account sheet supports Google sign-in, plan and usage display,
  referral codes, the one-time Pro purchase and bug reports. These actions run only when started
  by the user.
- **Light / dark / auto** — follows the OS theme unless you pick one; the choice is remembered.
- **Undo and auto-lock** — undo the last add, edit or delete; the vault locks itself after 5 minutes
  of inactivity.

## Install (unpacked)

1. Open `chrome://extensions` (Chrome) or `edge://extensions` (Edge).
2. Enable **Developer mode**.
3. Choose **Load unpacked** and select the `extension/` folder of this repository.
4. Pin the Infotray icon, or press `Alt + I` on any normal web page.

The extension has no build step: `extension/` is the shippable folder. Version 2.2.1 pins the
extension ID `plhfdejgildalnehgcmpiaoajooedgpc` with the manifest `key` so the Google OAuth
redirect URI stays stable across installs.

## Use it

| Action | How |
|---|---|
| Open / close tray | `Alt + I`, the toolbar icon, or the right-edge tab |
| Unlock | Master password → **Unlock** |
| Add fields | **+ New field** → fill one or more label/value pairs → **Save field** |
| Fill a form | Drag a row onto a text input or file picker |
| Copy instead of drag | Focus a row, press `Enter` or `Space`, then paste (`Ctrl/Cmd + V`) |
| Profiles | Rectangular profile control in the header → switch, update, delete, export or import |
| Update active profile | Avatar menu → **Update profile** (or the pencil on any profile row) |
| Add a profile | Avatar menu → **+ Add profile** |
| Back up one profile | Avatar menu → download icon on that profile's row |
| Restore a profile | Avatar menu → upload icon on the target profile's row |
| Whole-vault import | On the lock screen → **Import backup** |
| Account, plan and support | The account sheet from the tray header |
| Lock now | Padlock icon in the tray header |

### Plans and limits

The backend is the source of truth for plan limits, and the extension also enforces them in the
tray.

| Capability | Free | Pro (lifetime) |
|---|---|---:|
| Profiles | 2 | unlimited |
| Saved fields | 10 (2 while signed out) | unlimited |
| Drag-to-fill drops | 50 | unlimited |
| File uploads | not available | up to 2.5 MB each |
| AES-GCM, auto-lock, site confirmation | yes | yes |
| Encrypted backup | yes | yes |
| Priority support / early builds | no | yes |

Pro is a one-time **₹499 (INR 499)** lifetime purchase. The purchase starts from the extension
account sheet, opens the backend-hosted checkout in the browser, and activates Pro on the account
after the backend verifies the payment. There is no recurring billing.

### What can be filled

- Text inputs, textareas and `contenteditable` regions in the page and in same-origin or
  cross-origin iframes (content script runs in every frame).
- File inputs: drag a field that has an attachment; the file is attached to the input. File
  uploads require Pro.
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
- **Local vault, explicit network actions:** the vault and fill engine make no network requests and
  contain no analytics, sync, telemetry or remote configuration. Network access is limited to
  account actions the user starts from the account sheet: Google sign-in, plan refresh, referral
  validation or redemption, Pro checkout and payment status, and bug reports.
- **Account and payment metadata:** those explicit actions send the Google identity needed for the
  account (name, email, profile photo), plan and referral state, device identifier, order and
  payment status, and the text the user submits in a bug report. They never send field names,
  values, attachments or vault decryption material.
- **UI isolation:** the tray lives in a closed shadow root with `all: initial` reset, so host page
  CSS cannot leak in and vault text cannot leak out through the DOM.
- **Domain locks:** legacy per-field domain locks are still enforced at drag time. Independently,
  the first credential drop on a new site asks for confirmation; approval lasts until reload.
- **No stored password:** the master password is never written to disk, and no password verifier is
  stored. Unlock succeeds only if AES-GCM authentication of the vault succeeds.

### Permissions

| Permission | Why |
|---|---|
| `storage` | Encrypted vault, preferences and tray geometry |
| `identity` | Google sign-in through `chrome.identity.launchWebAuthFlow` |
| `host_permissions: https://infotrayserver-1.onrender.com/*` | Account, plan, referral, payment and bug-report API calls |
| Content script on `<all_urls>` | Tray UI and drag-to-fill in every frame |

The extension ships no OAuth client secret. `config.js` contains only public values: the backend
base URL, the public Google OAuth client ID and the extension version.

### Google OAuth setup

These are public setup values, not secrets:

- Pinned extension ID: `plhfdejgildalnehgcmpiaoajooedgpc`
- Google OAuth redirect URI for that ID:
  `https://plhfdejgildalnehgcmpiaoajooedgpc.chromiumapp.org/`
- Public client ID in `config.js`:
  `682635040069-00r8kgg48job3mjojnepk0b9i60lb4s9.apps.googleusercontent.com`

The Google Cloud OAuth client must list the redirect URI above and match the backend's
`GOOGLE_CLIENT_ID`. Keep the OAuth client secret on the backend only. See
`../docs/EXTENSION-AUTH-SETUP.md` for the console steps.

### Storage limits

- A vault lives in `chrome.storage.local` under `infotray_vault_enc_v1`, sealed by a device key that
  lives in the extension's IndexedDB.
- File uploads are Pro-only and each attachment is capped at 2.5 MB; large files are rejected with a
  toast.
- Exports are password-only envelopes, so a backup is useless without the master password and can be
  restored on another device.

## Privacy

See [PRIVACY.md](PRIVACY.md). Short version: vault fields and files stay local and encrypted. The
optional account sends only account, plan, referral, payment and bug-report metadata when you start
those actions; it never sends vault contents. The website is download-only.

## Project layout

| Path | What it is |
|---|---|
| `extension/` | The shippable Manifest V3 extension |
| `extension/content.js` | Tray UI, vault model, drag-to-fill, keyboard handling, account sheet |
| `extension/background.js` | Crypto service worker, account API bridge, Google OAuth, plan and usage |
| `extension/config.js` | Public backend URL, Google OAuth client ID and version |
| `extension/liquid-glass.js` | Vendored liquid-glass refraction engine |
| `extension/manifest.json` | MV3 manifest, pinned key, icons, permissions, `Alt+I` command |
| `dist/` | Upload-ready release ZIPs, including `infotray-2.2.1.zip` |
| `store/` | Listing copy and 1280×800 screenshots |

## Packaging for the store

The 2.2.1 upload bundle is produced from the `extension/` folder so `manifest.json` is at the ZIP
root:

```powershell
$src = "extension"
$zip = "dist\infotray-2.2.1.zip"
Add-Type -AssemblyName System.IO.Compression
$files = @("manifest.json","config.js","background.js","content.js","liquid-glass.js",
           "icons/icon16.png","icons/icon48.png","icons/icon128.png")
$fs = [System.IO.File]::Open((Join-Path $PWD $zip), [System.IO.FileMode]::Create)
$za = New-Object System.IO.Compression.ZipArchive($fs, [System.IO.Compression.ZipArchiveMode]::Create, $false)
foreach ($rel in $files) {
  $entry = $za.CreateEntry($rel, [System.IO.Compression.CompressionLevel]::Optimal)
  $out = $entry.Open(); $in = [System.IO.File]::OpenRead((Join-Path $PWD "$src/$rel"))
  try { $in.CopyTo($out) } finally { $in.Dispose(); $out.Dispose() }
}
$za.Dispose(); $fs.Dispose()
Get-FileHash .\dist\infotray-2.2.1.zip -Algorithm SHA256
```

The archive contains `manifest.json` at its root, as both Chrome Web Store and Edge Add-ons expect.

Current 2.2.1 artifact:

| Value | Result |
|---|---|
| File | `dist/infotray-2.2.1.zip` |
| Exact size | 86,021 bytes |
| SHA-256 | `B85FACDC7CD0FE0685216E6691CE96F26A26005D7483CAA6CCE7EBBDB1BE7F06` |
| Entries | 8, including `manifest.json`, `config.js`, `background.js`, `content.js`, `liquid-glass.js` and the three icons |

Release values are also recorded in the root release notes and `docs/VERSION-TRACKING.md`.

Store checklist:

- [x] MV3 manifest, `name`, `description`, `version` and 16/48/128 px icons
- [x] No remote code, no `eval`, no inline scripts
- [x] Pinned extension ID and stable Google OAuth redirect URI
- [x] Permissions limited to `storage`, `identity` and the Infotray backend host
- [x] Encrypted storage, memory-only key, idle auto-lock
- [x] Device-bound vault key in IndexedDB; portable password-only backups
- [x] First-credential site confirmation
- [x] Account, plan, referral, purchase and bug-report actions are explicit and send no vault data
- [x] Website is download-only

## Changelog

### Infotray 2.2.1 — 11 December 2026

- Redesigned the tray header: the profile control is now a separate rectangular button moved
  next to the account control, replacing the small round avatar.
- The account control stays circular and gains a plan ring: mint for Free and an animated
  rainbow ring for Pro. Signed-out guests keep a neutral ring.
- Removed the FREE/PRO text badge; the current plan is now announced through the tooltip and
  accessible label.
- No changes to account, gating, vault, crypto or network behavior. Manifest permissions,
  host permissions and the pinned extension ID are unchanged.
- Rebuilt the release package as `infotray-2.2.1.zip` with `manifest.json` at the ZIP root.

### Infotray 2.2.0 — 10 December 2026

- Extension-first release: the extension now owns the account sheet, plan and usage display,
  referral entry, Pro purchase entry point, payment-status polling and bug reporting.
- Added the optional Google account flow with PKCE, the pinned extension ID and the public OAuth
  configuration in `config.js`.
- Added `identity` and the Infotray backend host permission; the vault and fill engine still make no
  network requests.
- Free limits are 2 profiles, 10 saved fields, 50 drag-to-fill drops and no file uploads. Pro is a
  one-time ₹499 lifetime purchase with unlimited profiles, fields and drags plus file uploads up to
  2.5 MB each.
- The website is now a download-only surface. Accounts, referrals, Pro checkout and support live in
  the extension and its backend.
- Account and payment metadata are sent only for actions the user starts; field names, values,
  attachments and vault decryption material never leave the device.
- Added `config.js` to both extension copies and rebuilt the release ZIP with `manifest.json` at the
  root.

### 2.1.3 — 9 December 2026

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

- The vault has no cloud sync; move data with an encrypted backup.
- The local vault is bound to this browser profile. If the extension's IndexedDB (device key) is
  cleared, restore a portable backup; the password alone cannot open the old local blob.
- Site confirmation is per page load, not a persistent allowlist.
- Drag-to-fill intentionally supports text and file inputs only.
- An account is optional for the local vault, but plan, referral, purchase and bug-report features
  require the backend. Signing out keeps the local vault intact.
- The website is download-only and does not host accounts, sign-in, checkout or payments.
- On `chrome://`, `edge://` and other privileged pages, content scripts cannot run, so the tray is
  unavailable there.
