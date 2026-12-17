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
