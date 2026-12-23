# Work Hours & Salary (Firebase)

Salary = monthly hours x (salary rate / 26)

Login with email and password. Each user's hours are saved in the cloud (Firebase), so the same account works on every device.

## Setup
1. Create a project at https://console.firebase.google.com
2. Build -> Authentication -> Get started -> Sign-in method -> enable Email/Password
3. Build -> Firestore Database -> Create database (production mode), then open the Rules tab,
   paste the contents of `firestore.rules`, and click Publish
4. Project settings -> Your apps -> Web (</>) -> register an app -> copy the config into `firebase-config.js`
5. Authentication -> Settings -> Authorized domains -> Add `YOUR-USERNAME.github.io`
6. Upload all files to GitHub and enable Pages (Settings -> Pages)

## Two-step verification (authenticator app)
The app already has the screens for this: Settings -> Two-Step Verification, and a code step at login.
Firebase must allow it first (one time):
1. Firebase console -> Build -> Authentication -> upgrade to "Firebase Authentication with Identity Platform"
   (Google may ask you to add a billing account; check the pricing page first).
2. Open https://console.cloud.google.com, select your project, click the Cloud Shell icon (top right), and run
   (replace PROJECT_ID with your project id, for example the `projectId` in firebase-config.js):
```
curl -X PATCH "https://identitytoolkit.googleapis.com/admin/v2/projects/PROJECT_ID/config?updateMask=mfa" \
  -H "Authorization: Bearer $(gcloud auth print-access-token)" \
  -H "Content-Type: application/json" \
  -H "X-Goog-User-Project: PROJECT_ID" \
  -d '{"mfa":{"providerConfigs":[{"state":"ENABLED","totpProviderConfig":{"adjacentIntervals":5}}]}}'
```
   If the command differs from the one in https://firebase.google.com/docs/auth/web/totp-mfa, use the one in that page.
3. In the app: Settings -> Two-Step Verification. Your email must be verified first (the app sends a link).
   Scan the QR code with Google Authenticator, Microsoft Authenticator or Authy, then type the 6-digit code.

## Data layout (Phase 1)
Publish the new `firestore.rules` BEFORE using the new index.html (Firestore -> Rules -> paste -> Publish).
- users/{uid}                    profile and settings
- users/{uid}/months/{YYYY-MM}   finished-month flag and the rates used (payroll snapshot)
- users/{uid}/entries/{id}       one work day
- users/{uid}/advances/{id}      one salary advance
Old single-document data is moved automatically on first login. A copy of the old data is kept in the field
`legacyBackup` of users/{uid}. A finished month keeps the rate it was finished with.
