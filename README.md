# Infotray 2.2.9

Encrypted identity vault with secure in-page autofill. A floating glass tray that stays out of
the way until you need it: open it with `Alt + I` (or the toolbar button), then drag a saved field
straight onto any form input.

![Infotray](store/screenshot-light-1280x800.png)

Infotray 2.2.9 is a host-reattachment and storage-headroom release on the 2.2.8 baseline. On
TikTok and other hydration-driven SPAs that replace the document DOM after injection, the tray host
is reattached to the new root without rebuilding the closed shadow root, so the tray and its state
survive. The manifest now declares `unlimitedStorage` and the serialized vault cap rises from
12 MB to 40 MB in both the content script and background worker, while Pro file uploads stay at
up to 10 attachments of 2.5 MB each. The 2.2.8 dark-row contrast, Light/auto-lock-off/
Glass defaults, legacy settings-import fallback and page-fill undo are retained, along with global
unlock, cross-tab field/settings sync, the ChatGPT master-password focus guard, header Refresh,
auto-lock draft save and site approvals. Account > Animation effects (Green tick, Simple glow,
Glass border, 1â€“5 seconds, optional highlight lap, Dark/Light preview) and the `glassfx.js` engine
remain. The vault, field values and files stay on the device. An optional Google account adds plan,
referral, purchase and bug-report features; those actions contact the Infotray backend only when you
start them and never receive vault contents. The website is download-only.

## Highlights

- **Liquid-glass tray** — floating, full-height glass panel built with a real `feDisplacementMap`
  refraction engine (vendored `liquid-glass.js`), not flat CSS blur. The optional fill border uses
  the reference-exact `glassfx.js` engine.
- **SPA host reattachment** — on TikTok and other hydration-driven pages that replace the document
  DOM after injection, the tray host is reattached to the new root while its closed shadow root and
  state stay intact; a throttled observer and a 1.5-second fallback cover a replaced document root.
- **40 MB vault headroom** — the manifest declares `unlimitedStorage`; vault saves and backup
  imports are bounded at 40 MB serialized before encryption, and Pro file uploads remain capped at
  10 attachments of 2.5 MB each.
- **Encrypted at rest** — vault is sealed with AES-GCM 256; the key comes from PBKDF2-SHA256
  (600,000 iterations for new vaults) and lives only in `chrome.storage.session` (memory only).
- **Device-bound keys** — a second, non-extractable AES key in IndexedDB wraps the vault. Copying
  the stored blob (or a backup) alone is not enough to decrypt the live vault.
- **Master password never stored** — wrong passwords are rejected in the background service worker.
- **Unlock focus guard** — pages such as ChatGPT that move focus to their own composer cannot pull
  master-password keystrokes into the page; the unlock view keeps the field focused and redirects
  stolen keys back to the tray.
- **Versioned cross-tab vault** — every save carries the vault version it started from. A stale
  save is rejected instead of overwriting newer data, tabs refresh on a vault-updated broadcast,
  and the header Refresh control reloads the latest vault on demand.
- **Auto-lock draft save** — an open field draft is written to the encrypted vault before auto-lock
  clears the key, so an idle timeout does not discard what you were adding.
- **Drag to fill** — drag a row onto a text input or file upload to fill it instantly in the top
  frame and in same-origin iframes. Cross-origin iframe fill is disabled for security. File drops
  resolve visible upload controls to their hidden or associated file input, and files with an empty
  MIME type are accepted. No clipboard round-trip, no page permissions beyond content-script
  injection.
- **Site approvals** — the first credential or file drop on a site asks once per page load by
  default, so a lookalike or malicious page cannot silently receive a password or attachment.
  Account > Site approvals can switch to **Auto-trust** (no prompt) or **Never ask** (block
  sensitive and file drops on unapproved sites).
- **Keyboard friendly** — every row is focusable; `Enter`/`Space` copies the value. `Esc` closes the
  editor, profiles sheet, then the tray, in that order.
- **Profiles** — keep separate vaults for Self, family or clients. The compact profile icon in the
  header opens the profiles sheet inside the tray; switch, update, delete, export or import without
  leaving the tray.
- **Plan state** — the circular account button carries a static Pro glow (no animation). Free and
  guest states have no glow, and the plan is announced in the tooltip and accessible label.
- **Account footer** — the account sheet keeps Sign in or Sign out visible beside the plan actions
  on the home and settings views.
- **Categories and recency** — most-used fields first, then A–Z; previously pinned fields stay on
  top. Categories stay one tap away as pills.
- **Multi-field editor** — each **Add field** row saves its own label + value, so one trip through
  the editor can add several fields at once.
- **Encrypted backup** — export a single profile as an encrypted backup from its sheet row, and
  import it into any profile. Profile backups are AES-GCM sealed with their own password. Older
  whole-vault backups can still be imported from the lock screen.
- **Settings + fields export** — Settings data exports and imports appearance, auto-lock, site
  approvals and categories; unlocking the vault includes the encrypted fields, and the master
  password is required to import or restore them. An older export without `fillFeedback` imports
  as the current Glass border default instead of retaining a stale style.
- **Optional account** — the account sheet supports Google sign-in, plan and usage display,
  referral codes, the one-time Pro purchase and bug reports. These actions run only when started
  by the user.
- **Animation effects** — Account > Animation effects chooses the filled-field confirmation:
  **Green tick**, **Simple glow** or **Glass border** (the default, 2.4 seconds, one highlight lap).
  Duration runs 1–5 seconds, and the Dark/Light preview has **Preview** and **Replay**. The green
  tick is drawn only when it is selected. All effects are local and one-shot and are removed when
  they end; the glass border is a static ring with a short opacity fade, no filters and no loop.
- **Light / dark / auto** — new installs start on Light; choose Dark or Auto and the choice is
  remembered. Dark vault rows keep labels, values, tags and actions readable.
- **Undo and auto-lock** — Undo reverses the newest action: a page fill restores the dropped field
  to its pre-drop value (empty returns to empty), and a vault edit restores the last add, edit,
  delete, category rename or profile change. Auto-lock is off by default; Account > Security can
  turn it on and set 1 to 120 minutes. The header lock icon is always available for a manual lock.
- **Legacy settings import** — an older settings export without `fillFeedback` applies the current
  Glass border default instead of keeping a stale glow or tick style.

## Install (unpacked)

1. Open `chrome://extensions` (Chrome) or `edge://extensions` (Edge).
2. Enable **Developer mode**.
3. Choose **Load unpacked** and select the `extension/` folder of this repository.
4. Pin the Infotray icon, or press `Alt + I` on any normal web page.

The extension has no build step: `extension/` is the shippable folder. Version 2.2.9 pins the
extension ID `plhfdejgildalnehgcmpiaoajooedgpc` with the manifest `key` so the Google OAuth
redirect URI stays stable across installs.

If the tray does not appear after loading, open the extension's **Details** page in
`chrome://extensions` or `edge://extensions` and set **Site access** to **On all sites**. On a
restricted site access setting, Chrome and Edge may not inject the content script that renders the
tray.

## Use it

| Action | How |
|---|---|
| Open / close tray | `Alt + I`, the toolbar icon, or the right-edge tab |
| Unlock | Master password → **Unlock** |
| Add fields | **+ New field** → fill one or more label/value pairs → **Save field** |
| Fill a form | Drag a row onto a text input, or onto a visible upload control whose hidden/associated file input should receive the attachment |
| Refresh vault | Header Refresh icon reloads the latest vault after another tab or a background change |
| Undo | Header Undo reverses the newest action: a page fill (pre-drop value) or the last add, edit, delete, category rename or profile change |
| Copy instead of drag | Focus a row, press `Enter` or `Space`, then paste (`Ctrl/Cmd + V`) |
| Profiles | Compact profile icon in the header → profiles sheet → switch, update, delete, export or import |
| Update active profile | Profiles sheet → **Update profile** (or the pencil on any profile row) |
| Add a profile | Profiles sheet → **+ Add profile** |
| Back up one profile | Profiles sheet → download icon on that profile's row |
| Restore a profile | Profiles sheet → upload icon on the target profile's row |
| Whole-vault import | On the lock screen → **Import backup** |
| Settings + fields | Account > Settings data → **Export settings + fields** / **Import settings + fields** |
| Account, plan and support | Compact account button in the header opens the in-tray account sheet; the footer holds Sign in/Sign out and the plan actions |
| Auto-lock | Account > Security (signed in) or Local settings (signed out) |
| Site approvals | Account > Site approvals (signed in) or Local settings (signed out) |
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
| AES-GCM, auto-lock, site approvals | yes | yes |
| Encrypted backup | yes | yes |
| Priority support / early builds | no | yes |

Pro is a one-time **₹499 (INR 499)** lifetime purchase. The purchase starts from the extension
account sheet, opens the backend-hosted checkout in the browser, and activates Pro on the account
after the backend verifies the payment. There is no recurring billing.

### What can be filled

- Text inputs, textareas and `contenteditable` regions in the top frame and in same-origin
  iframes. Cross-origin iframe fill is disabled for security, so a hostile embedded frame cannot
  receive a relayed drag payload.
- File inputs: drag a field that has an attachment; the file is attached to the input. When you
  drop on a visible upload button, label or `aria-controls` trigger, Infotray resolves its hidden
  or associated file input. Files with an empty MIME type are accepted and stored as
  `application/octet-stream` on fill. File uploads require Pro.
- Other control types (select, radio, checkbox, date) are deliberately not auto-filled.
- Sensitive and file drops follow the Site approvals setting: **Ask every time** prompts once per
  site on each page load (default), **Auto-trust** fills without a prompt, and **Never ask** blocks
  sensitive and file drops on unapproved sites. Non-sensitive text drops are unaffected.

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
  trusted extension contexts; it is cleared on lock, on manual lock, after the configured
  auto-lock timeout (auto-lock is off by default, adjustable from 1 to 120 minutes), and when the
  browser session ends.
- **Portable backups:** profile and whole-vault exports contain only the password envelope, so they
  can be restored on another device. They are deliberately not device-bound.
- **Local vault, explicit network actions:** the vault and fill engine make no network requests and
  contain no analytics, sync, telemetry or remote configuration. Network access is limited to
  account actions: Google sign-in, plan refresh (manual and the five-minute status check below),
  referral validation or redemption, Pro checkout and payment status, and bug reports.
- **Account and payment metadata:** those explicit actions send the Google identity needed for the
  account (name, email, profile photo), plan and referral state, device identifier, order and
  payment status, and the text the user submits in a bug report. They never send field names,
  values, attachments or vault decryption material.
- **Plan freshness:** while signed in, the account status refreshes the plan at most once every
  five minutes through the existing `/api/auth/me` path, so upgrades, downgrades and refunds are
  reflected within five minutes. If that check is offline or fails, the cached plan is used.
- **Same-origin iframe fill:** drag-to-fill runs in the top frame and same-origin iframes only.
  Cross-origin iframe fill is disabled so an embedded hostile frame cannot receive a plaintext drag
  payload.
- **Top-frame vault messages:** vault setup, unlock, read, save, lock, export and import requests
  are accepted only from the top frame of a tab. Iframe content scripts can only relay fill
  results; they cannot request, export or import vault data.
- **UI isolation:** the tray lives in a closed shadow root with `all: initial` reset, so host page
  CSS cannot leak in and vault text cannot leak out through the DOM.
- **Domain locks and site approvals:** legacy per-field domain locks are still enforced at drag
  time. Independently, the first credential or file drop on a site follows the Site approvals
  setting; in the default **Ask every time** mode, approval lasts until the page reloads.
- **No stored password:** the master password is never written to disk, and no password verifier is
  stored. Unlock succeeds only if AES-GCM authentication of the vault succeeds.

### Permissions

| Permission | Why |
|---|---|
| `storage` | Encrypted vault, preferences and tray geometry |
| `identity` | Google sign-in through `chrome.identity.launchWebAuthFlow` |
| `host_permissions: https://infotrayserver-1.onrender.com/*` | Account, plan, referral, payment and bug-report API calls |
| Content script on `<all_urls>` | Tray UI in the top frame; drag-to-fill in the top frame and same-origin iframes |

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
- File uploads are Pro-only: up to 10 attachments, each capped at 2.5 MB (10 × 2.5 MB); larger files
  are rejected with a toast.
- The manifest declares `unlimitedStorage`, so the default `chrome.storage.local` quota no longer
  applies. A vault save or backup import whose serialized payload exceeds 40 MB is still rejected
  with a clear error before encryption to keep payload processing bounded.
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
| `extension/glassfx.js` | Reference-exact glass-border fill feedback engine |
| `extension/manifest.json` | MV3 manifest, pinned key, icons, permissions, `Alt+I` command |
| `dist/` | Upload-ready release ZIPs, including `infotray-2.2.9.zip` |
| `store/` | Listing copy and 1280×800 screenshots |

## Packaging for the store

The 2.2.9 upload bundle is produced from the `extension/` folder so `manifest.json` is at the ZIP
root:

```powershell
$src = "extension"
$zip = "dist\infotray-2.2.9.zip"
Add-Type -AssemblyName System.IO.Compression
$files = @("manifest.json","config.js","background.js","content.js","glassfx.js","liquid-glass.js",
           "icons/icon16.png","icons/icon48.png","icons/icon128.png")
$fs = [System.IO.File]::Open((Join-Path $PWD $zip), [System.IO.FileMode]::Create)
$za = New-Object System.IO.Compression.ZipArchive($fs, [System.IO.Compression.ZipArchiveMode]::Create, $false)
foreach ($rel in $files) {
  $entry = $za.CreateEntry($rel, [System.IO.Compression.CompressionLevel]::Optimal)
  $out = $entry.Open(); $in = [System.IO.File]::OpenRead((Join-Path $PWD "$src/$rel"))
  try { $in.CopyTo($out) } finally { $in.Dispose(); $out.Dispose() }
}
$za.Dispose(); $fs.Dispose()
Get-FileHash .\dist\infotray-2.2.9.zip -Algorithm SHA256
```

The archive contains `manifest.json` at its root, as both Chrome Web Store and Edge Add-ons expect.

Current 2.2.9 artifact:

| Value | Result |
|---|---|
| File | `dist/infotray-2.2.9.zip` |
| Exact size | 112,524 bytes |
| SHA-256 | `BD97393A13AAC410E97A99A09D9A58833036E6DED8BF3320BF07D3AD3439878F` |
| Entries | 9, including `manifest.json`, `config.js`, `background.js`, `content.js`, `glassfx.js`, `liquid-glass.js` and the three icons |

Release values are also recorded in the root release notes and `docs/VERSION-TRACKING.md`.

Store checklist:

- [x] MV3 manifest, `name`, `description`, `version` and 16/48/128 px icons
- [x] No remote code, no `eval`, no inline scripts
- [x] Pinned extension ID and stable Google OAuth redirect URI
- [x] Permissions limited to `storage`, `identity`, `unlimitedStorage` and the Infotray backend host
- [x] Encrypted storage, memory-only key, auto-lock off by default (1–120 minutes when enabled)
- [x] Device-bound vault key in IndexedDB; portable password-only backups
- [x] First-credential and file-drop site approval (Ask every time / Auto-trust / Never ask)
- [x] Same-origin iframe fill only; cross-origin frames are rejected before fill
- [x] Hidden/associated file inputs resolve for drag-drop; empty-MIME files accepted
- [x] Vault read/write/export/import actions are top-frame only
- [x] Five-minute plan refresh TTL with cached-plan fallback
- [x] 40 MB serialized vault cap enforced before encryption, with `unlimitedStorage` quota headroom
- [x] Account, plan, referral, purchase and bug-report actions are explicit and send no vault data
- [x] Website is download-only

## Changelog

### Infotray 2.2.9 — 17 December 2026

Host-reattachment and storage-headroom release. The vault format, cryptography, host permissions,
pinned extension ID and network behavior are unchanged; `unlimitedStorage` is added to the manifest
permissions.

- **TikTok and SPA host reattachment.** When a hydration-driven page replaces the document DOM after
  `document_idle`, the content script reattaches the existing tray host to `document.documentElement`
  instead of rebuilding it. The closed shadow root, listeners, tray position and state survive. A
  throttled `MutationObserver` handles repeated replacements, a 500 ms guard prevents reattach loops,
  and a 1.5-second fallback covers a replaced document root. Closing the tray only toggles classes,
  so the guard never fights an intentional close.
- **40 MB vault cap.** The serialized vault limit rises from 12 MB to 40 MB in both the content
  script's pre-save check and the background's `vault_save`/`vault_import` guard, with matching
  40 MB error toasts.
- **`unlimitedStorage` permission.** The default `chrome.storage.local` quota no longer limits the
  vault; the 40 MB processing bound still applies.
- **10 × 2.5 MB uploads.** Pro keeps up to 10 attachments with a 2.5 MB per-file cap.
- **Retained from 2.2.8.** Dark-theme row contrast, Light/auto-lock-off/Glass defaults, legacy
  settings-import fallback and page-fill undo.
- **Retained from 2.2.7 and earlier.** Global unlock window, cross-tab settings and fields, ChatGPT
  focus guard, header Refresh, auto-lock draft save, site approvals, Animation effects and the
  `glassfx.js` engine. If the tray does not appear, set Site access to **On all sites**.
- Rebuilt the release package as `infotray-2.2.9.zip` with `manifest.json` at the ZIP root. The
  archive has 9 entries, including `glassfx.js`.

### Infotray 2.2.8 — 17 December 2026

Polish and page-fill-undo release. The vault format, cryptography, permissions, host permissions,
network behavior and pinned extension ID are unchanged.

- **Dark vault rows.** Dark-theme labels, values, tags and row actions now use explicit
  high-contrast white colors instead of inheriting a page color, so rows stay readable on dark
  sites.
- **New defaults.** New installs start on the Light theme, with auto-lock off and Glass border fill
  feedback at 2.4 seconds with one highlight lap. The settings remain editable.
- **Legacy settings import.** An older settings export that omits `fillFeedback` now applies the
  current Glass border default to this tab and every open tab instead of retaining a stale glow or
  tick style.
- **Page-fill undo.** Undo now also reverses the last dragged fill on the page. The background
  keeps opaque per-tab fill registrations (20 entries, 10-minute TTL) and routes the undo back to
  the frame that owns the field; the content script restores the exact pre-drop value, and an
  empty field returns to empty. Registrations are cleared on lock, tab close and navigation.
- **Newest action wins.** The header Undo chooses between the page fill and the latest vault edit by
  timestamp, then falls back to the other stack if the frame or entry is gone.
- **Preserved from 2.2.7.** Global unlock window, shared activity, cross-tab settings and field
  sync, background lock expiry, ChatGPT focus guard, header Refresh, auto-lock draft save and site
  approvals.
- **Preserved from 2.2.5.** Account > Animation effects and the `glassfx.js` engine, now with the
  2.4-second Glass border and highlight-lap default.
- Rebuilt the release package as `infotray-2.2.8.zip` with `manifest.json` at the ZIP root. The
  archive has 9 entries, including `glassfx.js`.

### Infotray 2.2.7 — 16 December 2026

Global unlock and settings-sync release. The vault format, cryptography, permissions, host
permissions, network behavior and pinned extension ID are unchanged.

- **Global unlock window.** One unlock lasts the configured auto-lock window across new tabs and
  sites. The background keeps a shared activity stamp, so a new tab inside the window loads the
  same vault and fields without a second password prompt, and expiry clears the key with a lock
  broadcast to every tab.
- **Auto-lock defaults and range.** Default 10 minutes; 1 to 120 minutes or off. Auto-lock off
  keeps the vault unlocked until a manual lock or browser close.
- **Global settings.** Auto-lock state, auto-lock minutes, site approvals and theme sync to every
  open tab and to tabs opened later. The idle timer re-reads the shared settings and activity
  before locking.
- **Activity tracking.** Trusted pointer, keyboard, wheel, touch and scroll events count as
  activity while unlocked, throttled to one shared write every 15 seconds.
- Preserved from 2.2.6: ChatGPT master-password focus guard, versioned `STALE_VAULT` saves,
  `it_vault_updated` cross-tab field sync, header Refresh and auto-lock draft save.
- Preserved from 2.2.5: Account > Animation effects and `glassfx.js`, including the Simple glow
  1.3-second default.
- Rebuilt the release package as `infotray-2.2.7.zip` with `manifest.json` at the ZIP root. The
  archive has 9 entries, including `glassfx.js`.

### Infotray 2.2.6 — 15 December 2026

Vault-sync and focus-hardening release. The vault format, cryptography, permissions, host
permissions, network behavior and pinned extension ID are unchanged.

- **Unlock focus guard.** On pages such as ChatGPT that move focus to their own composer, the
  master-password field keeps focus and stolen keystrokes are redirected into the tray.
- **Versioned cross-tab vault.** Saves carry `expectedUpdatedAt`; a save based on an older vault is
  rejected as `STALE_VAULT` and the latest vault is loaded instead of overwriting newer data.
- **Cross-tab sync and Refresh.** Tabs refresh on a vault-updated broadcast and follow active
  profile changes. The new header Refresh control reloads the latest vault on demand and marks
  itself when a cross-tab update is waiting.
- **Auto-lock draft save.** An open field draft is saved to the encrypted vault before the key is
  cleared, with a toast that reports whether the save succeeded.
- **Undo and persistence.** Undo covers add, edit, delete, category rename and profile changes;
  field edits and the active profile persist across tabs and unlocks.
- Preserved from 2.2.5: Account > Animation effects, the 1.3-second Simple glow default, the
  optional highlight lap and the reference-exact `glassfx.js` engine.
- Rebuilt the release package as `infotray-2.2.6.zip` with `manifest.json` at the ZIP root. The
  archive has 9 entries, including `glassfx.js`.

### Infotray 2.2.5 — 15 December 2026

Animation-effects release. The vault format, cryptography, permissions, host permissions, network
behavior and pinned extension ID are unchanged.

- **Account > Animation effects.** Choose Green tick, Simple glow or Glass border for the
  filled-field confirmation. Set the visible duration from 1 to 5 seconds, add one highlight lap
  to the glass border, and preview on a Dark or Light page with **Preview** and **Replay**.
- **Defaults.** Simple glow for 1.3 seconds with the highlight off. The green tick is drawn only
  when it is the selected style.
- **Reference-exact glass engine.** Added `extension/glassfx.js`. The glass border is a static
  ring with a short opacity fade: no filters, no backdrop filter and no loop. The glow and tick
  match the reference.
- **Local and one-shot.** Every effect is created only for a real drop or a preview, removed when
  it ends, and makes no API call. The preference is stored locally.
- Rebuilt the release package as `infotray-2.2.5.zip` with `manifest.json` at the ZIP root. The
  archive has 9 entries, including `glassfx.js`.

### Infotray 2.2.4 — 15 December 2026

Interface and settings-portability release. The vault format, cryptography, permissions, host
permissions, network behavior and pinned extension ID are unchanged.

- **Account and header redesign.** The account sheet keeps a permanent footer with **Sign in** or
  **Sign out** beside the current plan actions. Profile management opens in a sheet layered inside
  the tray, above the vault list, so switch, update, delete, export and import no longer leave the
  tray. Rows use explicit hover and selected states.
- **Static Pro glow.** The circular account button shows a static rainbow glow for Pro only. There
  is no animation; Free and guest states have no glow.
- **Settings data with encrypted fields.** Account > Settings data exports and imports appearance,
  auto-lock, site approvals and categories. When the vault is unlocked, the export also includes an
  encrypted vault payload, and the master password is required to include or restore those fields.
  Import can apply settings only or replace the local vault with the encrypted fields in the file.
- **Liquid-glass fill confirmation.** A successful fill draws a short-lived liquid-glass border
  around the target field. The old green tick/checkmark is removed.
- **Preserved from 2.2.3.** Ask every time / Auto-trust / Never ask site approvals, the 10-minute
  default auto-lock configurable from 1–120 minutes or off, and the hidden/associated file-input
  drop fix (including empty-MIME files).
- **Preserved security baseline.** Same-origin iframe-only fill, top-frame-only vault actions,
  five-minute plan refresh with cached fallback, and the 12 MB serialized vault cap.
- Rebuilt the release package as `infotray-2.2.4.zip` with `manifest.json` at the ZIP root.

### Infotray 2.2.3 — 14 December 2026

Interface and local-settings release. The vault format, cryptography, permissions, host permissions,
network behavior and pinned extension ID are unchanged.

- **Compact header and account sheet.** The profile control is now a small icon in the header,
  ordered theme → profile → undo → lock → account → close. The account sheet is a compact,
  neutral, square-cornered in-tray panel with a hero, plan line, usage stats, Preferences,
  Security, Site approvals, Plan and Support sections. Signed-out users get a **Local settings**
  view for Appearance, Security, Site approvals and settings import/export.
- **Configurable auto-lock.** The default idle timeout is now 10 minutes. Account > Security has an
  On/Off switch and a 1–120 minute field with Save; turning auto-lock off leaves the header lock
  icon for manual locking. Lock-screen copy, the auto-lock toast and the idle timer follow the
  setting.
- **Site approvals.** Account > Site approvals offers **Ask every time** (default: one prompt per
  site per page load for sensitive or file drops), **Auto-trust** (no prompt) and **Never ask**
  (blocks sensitive and file drops on unapproved sites).
- **File-drop hardenings.** A drop on a visible upload button, label, `aria-controls` trigger or
  nearby form now resolves the hidden or associated `input[type=file]` instead of failing. Files
  with an empty MIME type are accepted, stored and filled as `application/octet-stream`. A file
  payload aimed at a text field reports `file-target-required` instead of writing an empty value.
- **Settings portability.** Theme, auto-lock, site approvals and categories can be exported and
  imported as local settings. Vault contents are never included.
- Preserved from 2.2.2: same-origin iframe-only fill, top-frame-only vault actions, 12 MB serialized
  vault cap, five-minute plan refresh with cached fallback, and explicit account actions.
- Rebuilt the release package as `infotray-2.2.3.zip` with `manifest.json` at the ZIP root.

### Infotray 2.2.2 — 11 December 2026

Security hardening release. No product-surface or plan changes; the vault format, cryptography,
permissions, host permissions and pinned extension ID are unchanged.

- **Same-origin iframe fill only.** Drag payloads are accepted in the top frame and same-origin
  iframes. A cross-origin frame ignores `it_drag_start`, `it_frame_drop` and `it_drag_end`, so a
  hostile embedded frame cannot receive a relayed plaintext field or attachment. The guard sits
  before any fill call.
- **File-fill confirmation.** Any drag that carries a file now requires site confirmation, even
  when the field label does not look like a credential, and file inputs are confirmed explicitly.
  Approval still lasts only for the current page load.
- **Top-frame-only vault actions.** `vault_status`, `vault_setup`, `vault_unlock`, `vault_get`,
  `vault_touch`, `vault_save`, `vault_lock`, `vault_export` and `vault_import` now require the top
  frame (`sender.frameId === 0`). Iframe content scripts can only relay fill results; they cannot
  read, save, export or import the vault.
- **Plan refresh TTL.** `account_status` refreshes a stale plan through `/api/auth/me` at most once
  every five minutes, coalescing concurrent status calls and backing off on transient failures.
  The cached plan remains usable offline and a failed refresh does not downgrade it.
- **12 MB vault cap.** `vault_save` and `vault_import` reject a serialized payload over
  12 MiB before encryption or key derivation and return `VAULT_TOO_LARGE`; the tray shows a clear
  error. The browser's storage quota still applies.
- Rebuilt the release package as `infotray-2.2.2.zip` with `manifest.json` at the ZIP root.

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
- Site approvals default to one prompt per site per page load. Auto-trust is intentionally
  permissive when selected; Never ask blocks sensitive and file drops on unapproved sites.
- Drag-to-fill intentionally supports text and file inputs only. It runs in the top frame and
  same-origin iframes; cross-origin iframe forms must be opened directly.
- A vault save or backup import over 40 MB serialized is rejected, even though `unlimitedStorage`
  removes the default browser quota.
- An account is optional for the local vault, but plan, referral, purchase and bug-report features
  require the backend. Signing out keeps the local vault intact.
- The website is download-only and does not host accounts, sign-in, checkout or payments.
- On `chrome://`, `edge://` and other privileged pages, content scripts cannot run, so the tray is
  unavailable there.
