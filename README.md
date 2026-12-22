# WorkTrack — Complete All Phases (1–8)

Offline-first, bilingual (English / Arabic RTL), dark/light-themed attendance, shift hours, overtime, salary advances, and payroll tracker designed for GitHub Pages (`Ratio155/work-hours`) and Firebase (`work-hours-1f17e`).

## Finalized Architecture Decisions
- **1A:** Solo-user workspace
- **2A:** Personal owner admin rights (future multi-user admin uses Firebase Auth Custom Claims only)
- **3A:** Monthly fixed, Hourly rate, and Weekday/Weekend Overtime calculations
- **4A:** Clean modern dark-mode design (with instant Light & System toggles)
- **5B:** Clean modular ES Modules architecture (zero build step required)

## Included Phases
1. **Phase 1 — Cloud & Offline Sync:** IndexedDB (`worktrack-db`), durable offline write queue, automatic online flush, last-write-wins timestamp conflict resolution, and live sync status indicator.
2. **Phase 2 — Security & Firestore Rules:** Strict owner-only `firestore.rules`, protected field guards (`role`, `roles`, `isAdmin`, `admin`, `permissions`), field validation, `firebase.json`, `firestore.indexes.json`, XSS-safe escaping.
3. **Phase 3 — Profile & Tabbed Settings:** Owner profile card, 7 all-time KPIs, 5-tab settings (Salary, Attendance, Display & Language, Alerts & PWA, Data & Account), live effective hourly rate preview, EN/AR RTL flip, JSON backup & restore.
4. **Phase 4 — Attendance Calendar:** Interactive monthly grid respecting weekend days & week start, color-coded statuses, OT badges, overnight shift math (`22:00 -> 06:00`), live day-pay preview modal, monthly rollup recalculation.
5. **Phase 5 — Financial Reporting & Payroll History:** Advances/deductions CRUD, month-by-month payroll table (Open/Closed/Paid), printable PDF payslip modal, UTF-8 BOM Excel-compatible CSV exports (Entries, Advances, Payroll).
6. **Phase 6 — Personal Admin & Integrity Center:** Security & environment audit, duplicate/anomaly/rollup drift scanner, 1-click **Rebuild Monthly Rollups**, offline sync queue inspector & retry/clear tools, activity audit log, sample demo month loader.
7. **Phase 7 — PWA Installation & Mobile Optimization:** `manifest.webmanifest`, standard & maskable PNG/SVG icons, subpath-safe `sw.js` service worker, `beforeinstallprompt` install button, iOS Safari guidance, mobile bottom navigation bar & safe-area support.
8. **Phase 8 — Advanced Analytics & Smart Notifications:** Dependency-free SVG charts (6-month Earnings/Advances/Net bars, 8-week hours trend line, attendance status donut), productivity & month-end forecast insights, smart in-app notification bell + optional Browser `Notification` API reminders.

## Upload Directly to GitHub (`Ratio155/work-hours`)
1. Unzip this archive so `index.html`, `manifest.webmanifest`, `sw.js`, `css/`, `js/`, and `assets/` are in your repository root.
2. **Keep your existing `firebase-config.js`** — this ZIP intentionally does **not** include a `firebase-config.js` (only `firebase-config.example.js`) so your live credentials are never overwritten.
   - `js/firebase.js` automatically detects `export const firebaseConfig`, `export default`, `export { auth, db }`, `export { app }`, or global `window.firebaseConfig`.
   - If `firebase-config.js` is absent, WorkTrack seamlessly runs in **Local Offline Mode** using IndexedDB so every phase works immediately.
3. Commit and push to `main` (or upload via GitHub's **Add file → Upload files**). GitHub Pages serves directly with zero build step because all paths are relative (`./`).

## Deploy Firestore Rules (Recommended)
```bash
npm install -g firebase-tools
firebase login
firebase use work-hours-1f17e
firebase deploy --only firestore:rules,firestore:indexes
```

## Security Checklist
- Rotate any previously exposed API key flagged by GitHub secret scanning.
- In **Google Cloud Console → APIs & Services → Credentials**, add HTTP referrer restrictions:
  - `https://ratio155.github.io/*`
  - `https://work-hours-1f17e.web.app/*`
  - `https://work-hours-1f17e.firebaseapp.com/*`
  - `http://localhost:*/*`
