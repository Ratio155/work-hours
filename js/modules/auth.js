// js/modules/auth.js — Email/Password, Create Account, Reset, Google Sign-In & Local Offline Mode
import { fbFns } from '../firebase.js';
import { escapeHtml } from '../utils/dom.js';

export function renderAuthScreen(container, { firebaseEnabled, t, onLocalMode, onLangToggle, lang }) {
  let mode = 'signin'; // 'signin' | 'signup'

  function paint(errMsg = '', okMsg = '') {
    container.innerHTML = `
      <div class="wt-auth-page">
        <div class="wt-auth-card">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:0.5rem;">
            <div class="wt-auth-brand">
              <img src="./assets/icons/icon-192.png" alt="WorkTrack logo" />
              <div>
                <h1 style="font-size:1.3rem;">${escapeHtml(t.appName)}</h1>
                <p class="wt-muted" style="font-size:0.8rem;">${escapeHtml(t.appTag)}</p>
              </div>
            </div>
            <button type="button" class="wt-btn wt-btn-sm" id="auth-lang-btn">${lang === 'ar' ? 'EN' : 'عربي'}</button>
          </div>

          <p class="wt-muted" style="margin-block-end:1rem;">${escapeHtml(t.authSubtitle)}</p>

          ${!firebaseEnabled ? `<div class="wt-banner is-warn" style="font-size:0.8rem;">${escapeHtml(t.localModeBanner)}</div>` : ''}
          ${errMsg ? `<div class="wt-auth-err">${escapeHtml(errMsg)}</div>` : ''}
          ${okMsg ? `<div class="wt-auth-ok">${escapeHtml(okMsg)}</div>` : ''}

          ${firebaseEnabled ? `
            <div class="wt-tabs" style="margin-block-end:0.9rem;">
              <button type="button" class="wt-tab ${mode === 'signin' ? 'is-active' : ''}" data-auth-mode="signin">${escapeHtml(t.signIn)}</button>
              <button type="button" class="wt-tab ${mode === 'signup' ? 'is-active' : ''}" data-auth-mode="signup">${escapeHtml(t.createAccount)}</button>
            </div>

            <form id="auth-form" style="display:flex;flex-direction:column;gap:0.75rem;">
              ${mode === 'signup' ? `
                <label class="wt-field">
                  <span>${escapeHtml(t.displayName)}</span>
                  <input type="text" name="displayName" maxlength="100" required />
                </label>
              ` : ''}
              <label class="wt-field">
                <span>${escapeHtml(t.email)}</span>
                <input type="email" name="email" autocomplete="email" required />
              </label>
              <label class="wt-field">
                <span>${escapeHtml(t.password)}</span>
                <input type="password" name="password" autocomplete="${mode === 'signup' ? 'new-password' : 'current-password'}" minlength="6" required />
              </label>
              <button type="submit" class="wt-btn wt-btn-primary" style="padding:0.65rem;">
                ${escapeHtml(mode === 'signup' ? t.createAccount : t.signIn)}
              </button>
            </form>

            ${mode === 'signin' ? `
              <div style="text-align:end;margin-block-start:0.45rem;">
                <button type="button" class="wt-btn wt-btn-ghost wt-btn-sm" id="auth-reset-btn">${escapeHtml(t.resetPassword)}</button>
              </div>
            ` : ''}

            <div class="wt-auth-divider">${escapeHtml(t.orDivider)}</div>
            <button type="button" class="wt-btn" style="inline-size:100%;margin-block-end:0.55rem;" id="auth-google-btn">
              ${escapeHtml(t.continueGoogle)}
            </button>
          ` : ''}

          <button type="button" class="wt-btn ${firebaseEnabled ? '' : 'wt-btn-primary'}" style="inline-size:100%;" id="auth-local-btn">
            ${escapeHtml(t.continueLocal)}
          </button>
        </div>
      </div>
    `;

    container.querySelector('#auth-lang-btn')?.addEventListener('click', onLangToggle);
    container.querySelectorAll('[data-auth-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        mode = btn.dataset.authMode;
        paint();
      });
    });
    container.querySelector('#auth-local-btn')?.addEventListener('click', onLocalMode);

    container.querySelector('#auth-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      const email = String(fd.get('email') || '').trim();
      const password = String(fd.get('password') || '');
      const displayName = String(fd.get('displayName') || '').trim();
      const { auth } = window.__wtFirebase;
      try {
        if (mode === 'signup') {
          const cred = await fbFns.createUserWithEmailAndPassword(auth, email, password);
          if (displayName) await fbFns.updateProfile(cred.user, { displayName });
        } else {
          await fbFns.signInWithEmailAndPassword(auth, email, password);
        }
      } catch (err) {
        paint(err?.message || 'Authentication failed.');
      }
    });

    container.querySelector('#auth-google-btn')?.addEventListener('click', async () => {
      try {
        const { auth } = window.__wtFirebase;
        const provider = new fbFns.GoogleAuthProvider();
        await fbFns.signInWithPopup(auth, provider);
      } catch (err) {
        paint(err?.message || 'Google sign-in failed.');
      }
    });

    container.querySelector('#auth-reset-btn')?.addEventListener('click', async () => {
      const emailInput = container.querySelector('input[name="email"]');
      const email = emailInput?.value?.trim();
      if (!email) {
        paint(lang === 'ar' ? 'أدخل بريدك الإلكتروني أولاً.' : 'Enter your email address first.');
        return;
      }
      try {
        await fbFns.sendPasswordResetEmail(window.__wtFirebase.auth, email);
        paint('', t.passwordResetSent);
      } catch (err) {
        paint(err?.message || 'Could not send reset email.');
      }
    });
  }

  paint();
}
