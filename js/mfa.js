import {
  multiFactor,
  getMultiFactorResolver,
  TotpMultiFactorGenerator,
  sendEmailVerification,
  signOut
} from './firebase.js';
import { AUTH_MSG } from './config.js';
import { $ } from './utils.js';

export function createMfaController({ getAuth, tx, toast, shakeAuth, setAuthMode, authError }) {
  let mfaResolver = null;
  let mfaHintUid = null;
  let totpSecret = null;

  function clearResolver() {
    mfaResolver = null;
  }

  function handleSignInError(err) {
    const auth = getAuth();
    if (err && err.code === 'auth/multi-factor-auth-required') {
      mfaResolver = getMultiFactorResolver(auth, err);
      const hint = mfaResolver.hints.find((h) => h.factorId === TotpMultiFactorGenerator.FACTOR_ID);
      if (!hint) {
        mfaResolver = null;
        toast('This account uses a second step that this app does not support.');
        return;
      }
      mfaHintUid = hint.uid;
      $('mfa-code').value = '';
      setAuthMode('mfa');
      setTimeout(() => $('mfa-code').focus(), 60);
      return;
    }
    authError(err);
  }

  function enrolledTotp() {
    const auth = getAuth();
    const u = auth && auth.currentUser;
    if (!u) return [];
    return multiFactor(u).enrolledFactors.filter((f) => f.factorId === TotpMultiFactorGenerator.FACTOR_ID);
  }

  function renderMfa() {
    const auth = getAuth();
    const u = auth && auth.currentUser;
    if (!u) return;
    const on = enrolledTotp().length > 0;
    $('mfa-status').textContent = on
      ? 'ON: after your password, the app asks for a 6-digit code from your authenticator app.'
      : (u.emailVerified
        ? 'OFF: add a second step, so a stolen password is not enough to open your account.'
        : 'OFF: verify your email first, then you can turn it on.');
    $('mfa-start-btn').style.display = (!on && u.emailVerified && !totpSecret) ? '' : 'none';
    $('mfa-off-btn').style.display = on ? '' : 'none';
    $('mfa-verify-box').style.display = (!on && !u.emailVerified) ? 'flex' : 'none';
    $('mfa-setup-box').style.display = totpSecret ? 'flex' : 'none';
  }

  function mfaError(err) {
    toast(AUTH_MSG[err && err.code] || (err && err.message) || 'Something went wrong');
  }

  function bindEvents() {
    $('mfa-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const code = $('mfa-code').value.replace(/\s/g, '');
      if (!/^\d{6}$/.test(code)) {
        shakeAuth();
        toast('Type the 6-digit code from your authenticator app');
        return;
      }
      if (!mfaResolver) {
        setAuthMode('login');
        return;
      }
      const btn = $('mfa-submit-btn');
      const orig = btn.innerHTML;
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner"></span> Checking...';
      const assertion = TotpMultiFactorGenerator.assertionForSignIn(mfaHintUid, code);
      mfaResolver.resolveSignIn(assertion)
        .then(() => { mfaResolver = null; })
        .catch(authError)
        .finally(() => { btn.disabled = false; btn.innerHTML = orig; });
    });

    $('mfa-send-verify').addEventListener('click', () => {
      sendEmailVerification(getAuth().currentUser)
        .then(() => toast('Verification email sent. Check your inbox.'))
        .catch(mfaError);
    });

    $('mfa-recheck').addEventListener('click', async () => {
      const auth = getAuth();
      try {
        await auth.currentUser.reload();
        await auth.currentUser.getIdToken(true);
        renderMfa();
        if (!auth.currentUser.emailVerified) toast('Your email is not verified yet.');
      } catch (err) { mfaError(err); }
    });

    $('mfa-start-btn').addEventListener('click', async () => {
      const u = getAuth().currentUser;
      try {
        const session = await multiFactor(u).getSession();
        totpSecret = await TotpMultiFactorGenerator.generateSecret(session);
        const uri = totpSecret.generateQrCodeUrl(u.email || 'account', 'WorkTrack');
        $('mfa-key').textContent = totpSecret.secretKey;
        const qr = $('mfa-qr');
        qr.innerHTML = '';
        if (window.QRCode) new window.QRCode(qr, { text: uri, width: 168, height: 168 });
        $('mfa-enroll-code').value = '';
        renderMfa();
      } catch (err) { totpSecret = null; mfaError(err); }
    });

    $('mfa-cancel-btn').addEventListener('click', () => {
      totpSecret = null;
      renderMfa();
    });

    $('mfa-enroll-btn').addEventListener('click', async () => {
      const code = $('mfa-enroll-code').value.replace(/\s/g, '');
      if (!totpSecret) return;
      if (!/^\d{6}$/.test(code)) {
        toast('Type the 6-digit code from your authenticator app');
        return;
      }
      try {
        const assertion = TotpMultiFactorGenerator.assertionForEnrollment(totpSecret, code);
        await multiFactor(getAuth().currentUser).enroll(assertion, 'Authenticator app');
        totpSecret = null;
        renderMfa();
        toast('Two-step verification is ON');
      } catch (err) { mfaError(err); }
    });

    $('mfa-off-btn').addEventListener('click', async () => {
      if (!window.confirm(tx('Turn off two-step verification?'))) return;
      const f = enrolledTotp()[0];
      if (!f) { renderMfa(); return; }
      try {
        await multiFactor(getAuth().currentUser).unenroll(f.uid);
        renderMfa();
        toast('Two-step verification is OFF');
      } catch (err) {
        if (err && err.code === 'auth/user-token-expired') {
          toast('Turned off. Please log in again.');
          signOut(getAuth());
        } else mfaError(err);
      }
    });
  }

  return { clearResolver, handleSignInError, renderMfa, bindEvents };
}
