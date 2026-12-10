# Infotray — store listing copy

Ready-to-paste text for the Chrome Web Store and Microsoft Edge Add-ons dashboards.

## Name

Infotray

## Short description (max 132 characters)

Encrypted identity vault with liquid-glass autofill. Drag saved fields onto any form — nothing leaves your device.

## Single purpose

Store personal form data in an encrypted local vault and fill it into web forms with drag-and-drop.

## Detailed description

Infotray is a private, offline vault for the details you retype every day: names, phone
numbers, card numbers, logins, documents and IDs. Open the glass tray with Alt + I, then drag a
saved field straight onto any text input or file upload. No copy-paste, no page reloads, no accounts.

BUILT FOR PRIVACY
• AES-GCM 256 encryption at rest
• PBKDF2-SHA-256 key derivation with 600,000 iterations
• A non-extractable, device-bound key wraps the stored vault
• Master password is never stored and never leaves the device
• Encryption key lives in memory only and is cleared on lock
• Auto-locks after 5 minutes of inactivity
• No servers, no analytics, no telemetry, no remote code

FAST TO USE
• Floating liquid-glass tray that stays out of the way
• Add several label/value fields in one pass
• Drag to fill text fields and attach files to upload inputs
• First credential drop on a site asks for confirmation
• Keyboard copy: focus a row and press Enter, then paste
• Frequently used fields rise to the top; organise with categories
• Multiple profiles (Self, family, clients) from the header avatar menu
• Undo the last add, edit or delete
• Light, dark and automatic themes

BACKUP AND MOVE
Export any profile as a password-protected encrypted backup from its menu row, then import it into a
profile on another machine. Backups are portable by design; the live vault stays bound to its
browser profile. The backup is useless without the password.

WORKS WITH
Chrome and Edge (Manifest V3), 102+. The tray is injected into normal web pages; browser-internal
pages are intentionally excluded.

## Category

Productivity

## Language

English

## Permissions justification

- `storage` — Stores the encrypted vault and local preferences (theme, active profile). No data is
  transmitted. The device-bound wrapping key lives in the extension's IndexedDB and requires no
  additional permission.
- Content script on all sites — Renders the tray on the current page and fills the field you drop a
  value onto. It reads only the target field at drop time; it does not collect page content or
  browsing history. Credential drops ask for site confirmation first.

## Privacy practices

- Does the extension collect user data? **No.**
- Does it sell or transfer data to third parties? **No.**
- Does it use data for purposes unrelated to the single purpose? **No.**
- Does it use remote code? **No.**
- Privacy policy: host `PRIVACY.md` at a public URL and paste it into the dashboard.

Data handling summary: all vault data stays in `chrome.storage.local` on the user's device, sealed
by a non-extractable device key in the extension's IndexedDB; the session key stays in
`chrome.storage.session` (memory only). Portable backups are password-only by design.

## Assets

- `screenshot-light-1280x800.png` — light theme, vault open, 1280×800
- `screenshot-dark-1280x800.png` — dark theme, vault open, 1280×800

Both screenshots use a neutral demo form ("Scholarship application") and sample vault entries. They
contain no personal data.

## Version

Infotray 2.1.3 — see `extension/manifest.json`.
