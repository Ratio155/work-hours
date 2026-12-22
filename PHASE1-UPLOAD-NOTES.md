# WorkTrack — Phase 1 Upgrade Notes (Cloud Sync + Modular Structure)

## Files in this zip
- `index.html` — Modular HTML shell + topbar Sync pill + Settings Cloud Sync card + Conflict Modal + iOS `apple-touch-icon.png?v=3`
- `styles/app.css` — Extracted stylesheet + Phase 1 sync & conflict styles
- `js/config.js` — App constants, defaults, and schema v3 configuration
- `js/utils.js` — Formatting, salary calculation (`monthly`, `hourly`, `monthly26`), time math, toast, confetti
- `js/firebase.js` — Firebase 10.12.2 App/Auth/Firestore initialization
- `js/storage.js` — Per-user IndexedDB wrapper (`worktrack_db_v1_<uid>`) with `localStorage` fallback
- `js/sync.js` — Record-level Firestore sync engine, offline queue, conflict detection/resolution, auto-retry, legacy v2->v3 auto-migration
- `js/i18n.js` — Bilingual English/Arabic engine + Phase 1 sync translations
- `js/export.js` — CSV and Excel (`.xlsx`) exporters
- `js/mfa.js` — Two-step verification (TOTP) controller
- `js/app.js` — Application coordinator
- `sw.js` — Updated service worker (`worktrack-shell-v4`) caching all modular files
- `firestore.phase1.rules` — Starter owner-only Firestore rules for the new subcollections
- `manifest.webmanifest`, `worktrack.svg`, `apple-touch-icon.png`, `icon-192.png`, `icon-512.png`

## Deployment Checklist
1. **Update Firestore Rules FIRST** (Firebase Console -> Firestore Database -> Rules): paste `firestore.phase1.rules` and click **Publish**. *(Without this, writes to `entries`, `advances`, `months`, and `settings` will fail with permission denied.)*
2. **Keep your existing `firebase-config.js`** in your GitHub repository root — do NOT delete or overwrite it.
3. **Upload all files & folders** (`styles/` and `js/` included) into your GitHub repository root, replacing `index.html` and `sw.js`.
4. **Hard-refresh / reopen** WorkTrack once while online. Your legacy `users/{uid}` data migrates automatically into subcollections (`entries`, `advances`, `months`, `settings`) without deleting your old fields as a backup.
5. **Confirm** the topbar badge shows green **Synced** and Settings -> **Cloud Sync & Storage** shows `IndexedDB` and your latest sync timestamp.
