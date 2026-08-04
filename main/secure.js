// Wraps Electron's safeStorage (OS keychain on macOS, DPAPI on Windows,
// libsecret on Linux) to encrypt small secrets — SMTP passwords, Twilio
// auth tokens, the "remember me" session token — at rest on disk.
//
// Falls back to storing values as plain text (clearly prefixed so decrypt()
// can tell the difference) when running outside Electron, e.g. under
// `node --test` for the unit tests in /tests. This keeps db.js unit-testable
// with plain Node while still getting real OS-level encryption in the app.

let safeStorage = null;
try {
  // eslint-disable-next-line global-require
  safeStorage = require('electron').safeStorage;
} catch (e) {
  // Not running inside an Electron process (e.g. test runner) — fall back.
  safeStorage = null;
}

function available() {
  return !!(safeStorage && safeStorage.isEncryptionAvailable && safeStorage.isEncryptionAvailable());
}

function encrypt(text) {
  if (!text) return '';
  if (!available()) return 'plain:' + text; // dev/test fallback, clearly tagged
  return 'enc:' + safeStorage.encryptString(text).toString('base64');
}

function decrypt(stored) {
  if (!stored) return '';
  if (stored.startsWith('plain:')) return stored.slice('plain:'.length);
  if (!stored.startsWith('enc:')) return stored; // legacy/unrecognized — return as-is
  if (!available()) return ''; // can't decrypt OS-encrypted data outside Electron
  try {
    return safeStorage.decryptString(Buffer.from(stored.slice('enc:'.length), 'base64'));
  } catch (e) {
    return '';
  }
}

module.exports = { encrypt, decrypt, available };
