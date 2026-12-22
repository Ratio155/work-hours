import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  sendPasswordResetEmail,
  sendEmailVerification,
  signOut,
  multiFactor,
  getMultiFactorResolver,
  TotpMultiFactorGenerator
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {
  getFirestore,
  doc,
  collection,
  getDoc,
  getDocs,
  setDoc,
  writeBatch
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

let fbApp = null;
let fbAuth = null;
let fbDb = null;

export function initFirebase() {
  const cfg = window.FIREBASE_CONFIG || {};
  if (!cfg.apiKey || String(cfg.apiKey).indexOf('PASTE') > -1) {
    return { ready: false, auth: null, db: null };
  }
  if (!fbApp) {
    fbApp = initializeApp(cfg);
    fbAuth = getAuth(fbApp);
    fbDb = getFirestore(fbApp);
  }
  return { ready: true, auth: fbAuth, db: fbDb };
}

export {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  sendPasswordResetEmail,
  sendEmailVerification,
  signOut,
  multiFactor,
  getMultiFactorResolver,
  TotpMultiFactorGenerator,
  doc,
  collection,
  getDoc,
  getDocs,
  setDoc,
  writeBatch
};
