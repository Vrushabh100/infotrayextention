# Infotray — Privacy Policy

Last updated: 9 December 2026

Infotray ("the extension") is an offline, local-only password and identity vault. This policy
explains exactly what the extension does with data.

## Summary

- Everything you save stays in your browser on your device.
- Nothing is sent to a server. The extension makes no network requests.
- The master password is never stored or transmitted.
- The vault is encrypted with AES-GCM 256 and only decrypted in memory while unlocked.

## What is stored

When you create a vault, the extension stores the following in `chrome.storage.local`, all inside the
encrypted vault blob:

- Field labels, categories, pinned state and usage counters.
- Values you enter (names, numbers, notes), login email/username and password pairs.
- Optional attachments you add (for example an ID image), capped at 2.5 MB each.
- Optional domain restrictions for a field.
- Encrypted vault bytes, KDF salt and IV. The ciphertext is the only copy of the vault contents.

It also stores small preferences in `chrome.storage.local`: the active profile id and your theme
choice.

A non-extractable AES-GCM **device key** is stored in the extension's IndexedDB and used to seal the
stored vault. The key cannot be exported by page scripts; it stays in this browser profile.

## What is not stored

- Your master password.
- The derived encryption key after locking, after 5 minutes of inactivity, or after the browser
  session ends.
- A list of sites you approved for filling: confirmation is remembered in memory for the current
  page load only.
- Browsing history, page contents, form values you did not save, or analytics.

## Encryption

- Key derivation: PBKDF2-HMAC-SHA-256 with 600,000 iterations (new vaults; older vaults are upgraded
  on the next unlock) and a random 16-byte salt.
- Encryption: AES-GCM 256 with a fresh random IV for each save.
- Device binding: the password envelope is wrapped again with a non-extractable AES-GCM device key in
  IndexedDB, so the stored blob or an exported file alone is not enough.
- While unlocked, the derived key is kept in `chrome.storage.session`, which is memory-only and
  restricted to trusted extension contexts. It is cleared on lock and when the browser closes.

## Permissions

- **`storage`** — required to keep the encrypted vault and preferences.
- **Content script on all sites** — required to show the tray and to fill fields on the page you are
  visiting. The script only reads the field you drop a value onto and does not collect page data.

## Network and third parties

The extension contains no analytics, no advertising, no remote configuration and no telemetry. It
does not load remote code. The only external component is the vendored, packaged liquid-glass
rendering engine (`liquid-glass.js`), which runs locally.

## Your control

- Delete any field, profile or attachment at any time from the tray.
- Export a profile as a password-protected encrypted backup, or delete the extension to remove all
  of its stored data. Exports are deliberately portable (not device-bound).
- Lock the vault at any time; the key is erased from memory immediately.
- If the browser profile or the extension's IndexedDB is cleared, the local vault cannot be opened
  with the password alone; restore a portable backup instead.

## Contact

For privacy questions or deletion requests, contact the publisher listed on the extension's store
page.
