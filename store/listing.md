# Infotray — store listing copy

Ready-to-paste text for the Chrome Web Store and Microsoft Edge Add-ons dashboards.

## Name

Infotray

## Short description (max 132 characters)

Encrypted local vault with glass drag-to-fill. Optional Google account for plans and Pro. Vault contents stay on your device.

## Single purpose

Store personal form data in an encrypted local vault and fill it into web forms with drag-and-drop.

## Detailed description

Infotray is an encrypted identity vault for the details you retype every day: names, phone
numbers, card numbers, logins, documents and IDs. Open the glass tray with Alt + I, then drag a
saved field straight onto any text input or file upload. No copy-paste, no page reloads.

The vault is local and encrypted. The first two fields work without an account. Google sign-in
is optional and is needed for additional fields, plans, referrals, Pro and bug reports. Those
account actions contact the Infotray backend only when you start them; vault field names,
values, files and decryption material are never sent.

BUILT FOR PRIVACY
• AES-GCM 256 encryption at rest
• PBKDF2-SHA-256 key derivation with 600,000 iterations
• A non-extractable, device-bound key wraps the stored vault
• Master password is never stored and never leaves the device
• Encryption key lives in memory only and is cleared on lock
• Auto-lock is off by default; turn it on and set 1–120 minutes in Account > Security
• One unlock lasts the configured auto-lock window across new tabs and sites; new tabs load the same vault and fields
• Auto-lock, site approvals and theme sync to every open tab and to tabs opened later
• Auto-lock off stays unlocked until a manual lock or browser close
• New installs default to the Light theme; Dark and Auto remain available
• Dark-theme vault rows keep labels, values, tags and actions readable
• The vault and fill engine make no network requests
• Drag-to-fill runs in the top frame and same-origin iframes only
• Site approvals: Ask every time (default), Auto-trust, or Never ask
• File drops resolve hidden or associated file inputs and accept empty-MIME files
• Vault setup, unlock, read, save, export and import are top-frame only
• Master-password focus guard on pages such as ChatGPT; stolen keys stay out of the page
• Versioned cross-tab vault: stale saves are rejected and tabs refresh on change
• Header Refresh reloads the latest vault on demand
• Auto-lock saves an open field draft before locking
• Plan status refreshes at most once every five minutes and falls back to the cached plan
• The tray survives TikTok and other SPAs that replace the page DOM, without losing state
• The manifest uses unlimitedStorage; vault saves and backup imports over 40 MB are still rejected before encryption
• Account actions run only when you start them
• No analytics or telemetry in the extension; no remote code

ACCOUNT AND PLANS
• Optional Google sign-in from the extension account sheet
• Free: 2 profiles, 10 saved fields (2 while signed out), 50 drag-to-fill drops, no file uploads
• Pro: one-time ₹499 lifetime purchase with unlimited profiles, fields and drags, plus up to 10 file uploads of 2.5 MB each
• Plan refresh, referral validate/redeem, Pro checkout and payment status, and bug reports send account, plan, referral, payment and bug-report metadata only

FAST TO USE
• Floating liquid-glass tray that stays out of the way
• Micro-profile sheet inside the tray: switch, update, delete, export or import profiles without leaving the page
• Account footer with Sign in or Sign out beside the plan actions
• Static Pro glow on the account button; Free and guest states have no glow
• Filled fields confirm with the effect you choose: Green tick, Simple glow or Glass border (default, 2.4 s, one highlight lap)
• Animation effects: 1–5 second duration, optional highlight lap, Dark/Light preview with Preview and Replay
• Older settings exports without fillFeedback import as the Glass border default instead of a stale style
• Effects are local and one-shot, removed when they end, and make no API call
• Reference-exact glass border engine (glassfx.js): static ring with a short fade, no filters and no loop
• Account > Settings data exports and imports local settings plus encrypted vault fields (master password required)
• Add several label/value fields in one pass
• Drag to fill text fields and attach files to upload inputs
• First sensitive or file drop on a site follows your Site approvals choice
• Keyboard copy: focus a row and press Enter, then paste
• Frequently used fields rise to the top; organise with categories
• Multiple profiles (Self, family, clients) from the header profile icon
• In-tray account sheet: plan and usage, Preferences, Security, Site approvals, referral, Buy Pro, support and About; permanent Sign in/Sign out footer with plan actions
• Local settings when signed out: appearance, animation effects, auto-lock, site approvals and settings import/export
• Undo the newest action: a page fill restores the dropped field to its pre-drop value (empty stays empty), or undo the last add, edit, delete, category rename or profile change
• Field edits and the active profile persist across tabs and unlocks
• Light, dark and automatic themes; Light is the default
• If the tray does not appear, set the extension's Site access to On all sites

BACKUP AND MOVE
Export any profile as a password-protected encrypted backup from its menu row, then import it into a
profile on another machine. Backups are portable by design; the live vault stays bound to its
browser profile. The backup is useless without the password.

WORKS WITH
Chrome and Edge (Manifest V3), 102+. The tray is injected into normal web pages; browser-internal
pages are intentionally excluded. The website is download-only and does not host accounts,
sign-in, checkout or payments.

## Category

Productivity

## Language

English

## Permissions justification

- `storage` — Stores the encrypted vault, preferences and the encrypted account session. Vault
  contents are not transmitted. The device-bound wrapping key lives in the extension's IndexedDB
  and requires no additional permission.
- `unlimitedStorage` — Removes the default `chrome.storage.local` quota so the encrypted vault and
  attachments are not cut off by the browser's small default allocation. Saves and imports are still
  bounded at 40 MB serialized before encryption.
- `identity` — Enables optional Google sign-in through `chrome.identity.launchWebAuthFlow` with
  PKCE.
- Host permission `https://infotrayserver-1.onrender.com/*` — Allows the account, plan, referral,
  payment and bug-report API calls the user explicitly starts. Vault data is never included.
- Content script on all sites — Renders the tray on the current page and fills the field you drop
  a value onto. It reads only the target field at drop time; it does not collect page content or
  browsing history. Sensitive and file drops follow the Site approvals setting. Cross-origin iframe
  fill is disabled, and vault setup, unlock, read, save, lock, export and import requests are
  accepted only from the tab's top frame.

## Privacy practices

- Does the extension collect user data? **Yes, limited account metadata only when you use the
  optional account.** Google sign-in, plan refresh, referral validate/redeem, Pro
  checkout/payment status and bug reports send account, plan, referral, payment and bug-report
  metadata. Vault field names, values, files and decryption material are never collected or
  transmitted.
- Does it sell or transfer data to third parties? **No.**
- Does it use data for purposes unrelated to the single purpose? **No.**
- Does it use remote code? **No.**
- Privacy policy: host `PRIVACY.md` at a public URL and paste it into the dashboard.

Data handling summary: all vault data stays in `chrome.storage.local` on the user's device,
sealed by a non-extractable device key in the extension's IndexedDB; the session key stays in
`chrome.storage.session` (memory only). The optional account session is stored encrypted under
`infotray_auth_enc_v1` with the same device key. Portable backups are password-only by design.

## Assets

- `screenshot-light-1280x800.png` — light theme, vault open, 1280×800
- `screenshot-dark-1280x800.png` — dark theme, vault open, 1280×800

Both screenshots use a neutral demo form ("Scholarship application") and sample vault entries. They
contain no personal data.

## Version

Infotray 2.2.9 — see `extension/manifest.json`.
