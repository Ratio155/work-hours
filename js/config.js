export const STORAGE_KEY = 'worktrack_app_v1';
export const DEVICE_ID_KEY = 'worktrack_device_id';
export const DB_NAME_PREFIX = 'worktrack_db_v1_';
export const DB_VERSION = 1;
export const SCHEMA_VERSION = 3;

export const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

export const MONTHS_AR = [
  'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
  'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'
];

export const RING_CIRC = 2 * Math.PI * 50; // 314.159

export const SYNC_BACKOFF_MS = [2000, 4000, 8000, 16000, 32000, 60000];
export const SYNC_PERIODIC_MS = 45000;
export const SYNC_DEBOUNCE_MS = 400;
export const BATCH_LIMIT = 380;

export const AUTH_MSG = {
  'auth/invalid-credential': 'Wrong email or password.',
  'auth/wrong-password': 'Wrong email or password.',
  'auth/user-not-found': 'Wrong email or password.',
  'auth/invalid-email': 'This email is not valid.',
  'auth/email-already-in-use': 'This email already has an account. Log in instead.',
  'auth/weak-password': 'Password must be at least 6 characters.',
  'auth/too-many-requests': 'Too many tries. Wait a few minutes and try again.',
  'auth/network-request-failed': 'No internet connection.',
  'auth/invalid-verification-code': 'Wrong or expired code. Type the newest code from your app.',
  'auth/code-expired': 'This code expired. Type the newest code from your app.',
  'auth/requires-recent-login': 'For safety, log out, log in again, and then try this right away.',
  'auth/unverified-email': 'Verify your email first (check your inbox), then try again.',
  'auth/operation-not-allowed': 'Two-step verification is not turned on for this Firebase project yet. See README.md.',
  'auth/unauthorized-domain': 'This website address is not allowed in Firebase (Authentication > Settings > Authorized domains).'
};

export function createDefaultSalarySettings() {
  return {
    currency: 'EGP',
    formulaMode: 'monthly',
    rate: 0,
    goalHours: 160,
    standardHours: 160,
    overtimeMultiplier: 1.5
  };
}

export function createDefaultPreferences() {
  return {
    theme: 'dark',
    lang: 'en'
  };
}

export function createDefaultState() {
  const now = new Date();
  return {
    ...createDefaultPreferences(),
    user: { name: '', email: '' },
    year: now.getFullYear(),
    month: now.getMonth(),
    ...createDefaultSalarySettings(),
    _meta: {
      updatedAt: 0,
      schemaVersion: SCHEMA_VERSION,
      salaryUpdatedAt: 0,
      salaryVersion: 0,
      prefsUpdatedAt: 0,
      prefsVersion: 0
    },
    months: {}
  };
}
