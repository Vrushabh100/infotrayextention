# Infotray — Privacy Policy

Last updated: 17 December 2026 · Applies to Infotray 2.2.9

Infotray is an encrypted identity vault for desktop Chrome and Edge. Vault fields and files stay
local and encrypted. An optional Google account adds plan, referral, purchase and bug-report
features through the Infotray backend. This policy explains exactly what the extension stores,
what those optional actions send, and what never leaves the device.

## Summary

- Field names, values, attachments and the encrypted vault stay on your device.
- The vault and fill engine make no network requests and contain no analytics, sync or remote
  configuration.
- Network access is limited to account actions: Google sign-in, plan refresh (manual, plus an
  automatic status check at most once every five minutes while signed in), referral validation or
  redemption, Pro checkout and payment status, and bug reports.
- Those actions send account, plan, referral, payment and bug-report metadata. They never send
  vault contents, field values, attachments or decryption material.
- Drag-to-fill runs in the top frame and same-origin iframes only. Cross-origin iframe fill is
  disabled for security. A drag that carries a file asks for site approval according to your Site
  approvals setting, and file drops resolve hidden or associated file inputs.
- Sensitive and file drops follow the Site approvals setting: Ask every time (default), Auto-trust
  or Never ask. Auto-trust approves the current site for the page load without a prompt; Never ask
  blocks sensitive and file drops on unapproved sites.
- Profiles open in an in-tray sheet above the vault list; profile names and the active profile stay
  inside the extension.
- A successful fill is confirmed with the local animation effect selected in Account > Animation
  effects: Green tick, Simple glow or Glass border, visible for 1 to 5 seconds. The default is Glass
  border at 2.4 seconds with one highlight lap, and the green tick is drawn only when it is
  selected. The effects are one-shot, are removed when they end, and make no API call.
- Dark-theme vault rows use higher-contrast label, value, tag and action colors. This is
  presentation only and does not change stored data.
- An older settings export without fillFeedback imports as the current Glass border default
  instead of retaining a stale style.
- Settings can be exported and imported with or without the encrypted vault fields. The export
  includes fields when the vault is unlocked; importing or restoring them requires the master
  password, and the exported fields stay AES-GCM sealed.
- Vault setup, unlock, read, save, lock, export and import messages are accepted only from the tab's
  top frame; an embedded frame cannot request, export or import the vault.
- On pages such as ChatGPT, the unlock view keeps the master-password field focused. This is local
  focus handling only: no keystrokes are logged, stored beyond the field or transmitted.
- Open tabs share vault changes through extension storage and runtime messages only, never the
  network. A save based on an older vault version is rejected so newer data is not overwritten.
- On TikTok and other hydration-driven pages that replace the document DOM, the tray host is
  reattached to the new root. This is local DOM handling only; it does not read page content or send
  anything to the page or the network.
- One unlock lasts the configured auto-lock window across new tabs and sites. While that window is
  valid, a new tab opens the same vault and fields without asking for the master password again.
  Auto-lock is off by default; turning it off keeps the vault unlocked until a manual lock or
  browser close. The theme defaults to Light.
- Auto-lock, site approvals, theme and the other preferences are global: a change applies to every
  open tab and to tabs opened later.
- Auto-lock saves an open field draft into the encrypted vault before clearing the key. Page-fill
  undo restores the target field to its pre-drop value; an empty field returns to empty. The
  background stores only an opaque per-tab fill session id, the owning frame and a timestamp,
  never the value. Undo snapshots stay in memory for the session and are dropped on lock.
- The manifest declares `unlimitedStorage` so the default browser storage quota does not limit the
  vault. A vault save or backup import whose serialized payload exceeds 40 MB is still rejected
  before encryption, so oversized data is not written to local storage. Pro file uploads are limited
  to 10 attachments of 2.5 MB each.
- The master password is never stored or transmitted.
- The vault is encrypted with AES-GCM 256 and only decrypted in memory while unlocked.
- The website at `https://infotray.aiplex.app` is download-only: it has no account, sign-in,
  checkout, payment or backend calls.

## What is stored locally

When you create a vault, the extension stores the following in `chrome.storage.local`, all inside
the encrypted vault blob:

- Field labels, categories, pinned state and usage counters.
- Values you enter (names, numbers, notes), login email/username and password pairs.
- Attachments you add with Pro (for example an ID image), capped at 2.5 MB each.
- Optional domain restrictions for a field.
- Encrypted vault bytes, KDF salt and IV. The ciphertext is the only copy of the vault contents.

It also stores small preferences in `chrome.storage.local`: the active profile id, your theme
choice, the auto-lock on/off state and timeout, a shared last-activity timestamp for the unlock
window, the site-approval mode, the fill-feedback preference (style, duration and highlight), tray
geometry, a random extension device id, local usage counters, and the encrypted account session. Profiles are shown in an in-tray sheet; profile
names and the active profile id never leave the extension. The account session is stored under
`infotray_auth_enc_v1`, is sealed with the same non-extractable device key as the vault, and is
separate from the vault: it cannot decrypt vault contents and the vault cannot be used as a
session. The session also records when the plan was last checked; it is encrypted with the same
device key.

A non-extractable AES-GCM **device key** is stored in the extension's IndexedDB and used to seal the
stored vault and account session. The key cannot be exported by page scripts; it stays in this
browser profile.

## What the optional account sends

The account is optional. These requests happen only when you start the action, except for the
periodic plan check described below:

| Action | What is sent | Where it goes |
|---|---|---|
| Sign in with Google | Google identity token or OAuth code, optional referral code, random device id | Infotray backend |
| Plan or account refresh | Bearer session token, device id | Infotray backend |
| Referral validate or redeem | Referral code, Bearer session token, device id | Infotray backend |
| Buy Pro | Bearer session token, plan id (`pro`), device id | Infotray backend and the payment provider's hosted checkout |
| Payment status | Bearer session token, order id | Infotray backend |
| Bug report | Your description, extension version, browser platform, device id, Bearer session token | Infotray backend |

While you are signed in, the extension re-checks plan status at most once every five minutes using
the same plan-refresh request (`/api/auth/me`). It sends only the Bearer session token and device
id, keeps the returned plan cached, and falls back to the cached plan when the check fails or the
device is offline. This keeps plan limits current after an upgrade, downgrade or refund.

The backend stores the Google account identity needed for sign-in (Google id, email, verified
status, name, profile photo), a derived username, plan and referral state, payment order and status,
device id and last-login time. Payment amounts, currency and status are handled server-side by the
payment provider; the extension never receives card or payment credentials. These records do not
include vault field names, field values, attachments or decryption material.

The backend session token (JWT) is stored locally inside the extension in encrypted form. Signing
out clears it. It is not a website cookie and cannot unlock the vault. The account sheet shows Sign
in or Sign out in its footer, and the Pro account ring is a static glow with no animation.

## What is not stored or sent

- Your master password, derived key, or any password verifier.
- Vault field names, field values, attachments, encryption keys or backup contents — never sent to
  the website or backend.
- Browsing history, page contents or form values you did not save.
- Analytics, telemetry or advertising identifiers from the extension. Website analytics run only on
  the website, not inside the vault or fill engine.

## Encryption

- Key derivation: PBKDF2-HMAC-SHA-256 with 600,000 iterations (new vaults; older vaults are upgraded
  on the next unlock) and a random 16-byte salt.
- Encryption: AES-GCM 256 with a fresh random IV for each save.
- Device binding: the password envelope is wrapped again with a non-extractable AES-GCM device key in
  IndexedDB, so the stored blob or an exported file alone is not enough.
- While unlocked, the derived key is kept in `chrome.storage.session`, which is memory-only and
  restricted to trusted extension contexts. It is cleared on lock, after the configured auto-lock
  timeout (auto-lock is off by default; adjustable from 1 to 120 minutes), and when the browser
  closes.

## Permissions

- **`storage`** — required to keep the encrypted vault, preferences and encrypted account session.
- **`identity`** — required for optional Google sign-in through the browser's OAuth flow.
- **`https://infotrayserver-1.onrender.com/*` host permission** — required for the optional account,
  plan, referral, payment and bug-report API calls described above.
- **Content script on all sites** — required to show the tray and to fill fields on the page you are
  visiting. The script only reads the field you drop a value onto and does not collect page data.
  Drag-to-fill runs in the top frame and same-origin iframes only; cross-origin iframe fill is
  disabled. A drag that carries a file follows the Site approvals setting, and a drop on a visible
  upload control resolves its hidden or associated file input. Vault setup, unlock, read, save,
  lock, export and import messages are accepted only from the top frame, so an embedded frame
  cannot request or export the vault.

The extension ships no OAuth client secret. Its public Google OAuth client ID, backend URL and
version live in `config.js`. The pinned extension ID
`plhfdejgildalnehgcmpiaoajooedgpc` and redirect URI
`https://plhfdejgildalnehgcmpiaoajooedgpc.chromiumapp.org/` are public setup values, not secrets.

## Network and third parties

The vault and fill engine contain no analytics, advertising, remote configuration or telemetry and
do not load remote code. The only external component in that path is the vendored, packaged
liquid-glass rendering engine (`liquid-glass.js`), which runs locally. The fill-feedback engine
(`glassfx.js`) and the glow and tick effects also run locally and make no network requests.

Network access exists only for the optional account actions listed above. The backend is
`https://infotrayserver-1.onrender.com`. Google sign-in is handled by Google. Pro checkout opens the
backend-hosted payment page and the payment provider's checkout in your browser. The website uses
its own analytics; those tags do not run in the extension.

## Your control

- Delete any field, profile or attachment at any time from the tray.
- Export an encrypted profile backup, or an Account > Settings data export with encrypted fields
  (master password required), or delete the extension to remove all of its local data. Exports are
  deliberately portable (not device-bound).
- Sign out at any time to clear the encrypted account session from the extension.
- Choose Green tick, Simple glow or Glass border, a 1–5 second duration and an optional single
  highlight lap in Account > Animation effects.
- Lock the vault at any time; the key is erased from memory immediately.
- Choose a 1–120 minute auto-lock timeout, or keep auto-lock off (the default), in Account >
  Security. The header lock icon always locks the vault immediately.
- Choose Ask every time, Auto-trust or Never ask under Account > Site approvals.
- Export and import local settings (theme, auto-lock, site approvals and categories) and, when the
  vault is unlocked, the encrypted vault fields. The master password is required to include or
  restore fields.
- If the browser profile or the extension's IndexedDB is cleared, the local vault cannot be opened
  with the password alone; restore a portable backup instead.
- To request deletion of an account or its backend records, contact the publisher listed on the
  extension's store page. Payment and audit records may be retained where required by law.

## Contact

For privacy questions or deletion requests, contact the publisher listed on the extension's store
page.
