// js/firebase.js — Safe dynamic loader that respects your existing firebase-config.js
import { initializeApp, getApps, getApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithPopup,
  GoogleAuthProvider,
  signOut,
  updateProfile
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import {
  getFirestore,
  doc,
  collection,
  getDoc,
  getDocs,
  setDoc,
  deleteDoc
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';

export const fbFns = {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithPopup,
  GoogleAuthProvider,
  signOut,
  updateProfile,
  doc,
  collection,
  getDoc,
  getDocs,
  setDoc,
  deleteDoc
};

function looksConfigured(cfg) {
  return cfg
    && typeof cfg === 'object'
    && typeof cfg.apiKey === 'string'
    && cfg.apiKey.length > 10
    && !cfg.apiKey.includes('REPLACE_WITH_YOUR');
}

export async function initFirebase() {
  try {
    // Dynamically import user's existing firebase-config.js in repo root (if present)
    const mod = await import('../firebase-config.js');
    if (mod.auth && mod.db) {
      return { enabled: true, app: mod.app || null, auth: mod.auth, db: mod.db, reason: null };
    }
    const cfg = mod.firebaseConfig || mod.default || window.firebaseConfig;
    if (mod.app) {
      return {
        enabled: true,
        app: mod.app,
        auth: getAuth(mod.app),
        db: getFirestore(mod.app),
        reason: null
      };
    }
    if (looksConfigured(cfg)) {
      const app = getApps().length ? getApp() : initializeApp(cfg);
      return {
        enabled: true,
        app,
        auth: getAuth(app),
        db: getFirestore(app),
        reason: null
      };
    }
    return { enabled: false, app: null, auth: null, db: null, reason: 'config_placeholder' };
  } catch (err) {
    // Also support classic global script window.firebaseConfig if already set
    if (looksConfigured(window.firebaseConfig)) {
      const app = getApps().length ? getApp() : initializeApp(window.firebaseConfig);
      return { enabled: true, app, auth: getAuth(app), db: getFirestore(app), reason: null };
    }
    return { enabled: false, app: null, auth: null, db: null, reason: err?.message || 'missing_config' };
  }
}
