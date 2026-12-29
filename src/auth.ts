import { sb, errText, rpc } from './shared/supabase';
import { h, mount } from './shared/ui';

export type Staff = { staff: boolean; workplace?: boolean; role?: 'owner' | 'support'; name?: string | null; email?: string };

function screen(root: HTMLElement, title: string, sub: string | null, ...body: (Node | null)[]) {
  root.className = '';
  mount(root, h('div', { class: 'auth' }, h('div', { class: 'box' },
    h('div', { class: 'tag' }, 'UIN'), h('div', { class: 'xs mut' }, 'App Backend'),
    h('h1', null, title), sub ? h('p', null, sub) : null, body)));
}

export async function signOut() {
  await sb.auth.signOut({ scope: 'local' });
  location.reload();
}

/** Email and password, then the authenticator app (set up the first time). Only App Backend staff get past it. */
export async function requireStaff(root: HTMLElement): Promise<Staff> {
  let { data: { session } } = await sb.auth.getSession();
  if (!session) session = await passwordStep(root);
  const me = await rpc<Staff>('vb_whoami').catch(() => ({ staff: false } as Staff));
  if (!me.staff) {
    screen(root, 'No access', me.workplace ? 'This is a Workplace login. App Backend has logins of its own, so sign in with your App Backend email.'
      : 'This login is not on the App Backend staff list. An App Backend owner can add it under Staff.',
      h('button', { class: 'go', type: 'button', onclick: signOut }, 'Sign out'));
    return new Promise<Staff>(() => {});
  }
  const { data: lvl } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
  if (lvl?.currentLevel !== 'aal2') await mfaStep(root);
  await rpc('vb_ready').catch(() => undefined);
  return me;
}

function passwordStep(root: HTMLElement): Promise<NonNullable<Awaited<ReturnType<typeof sb.auth.getSession>>['data']['session']>> {
  return new Promise((resolve) => {
    const email = h('input', { type: 'email', autocomplete: 'username', required: true });
    const pw = h('input', { type: 'password', autocomplete: 'current-password', required: true });
    const msg = h('div', { class: 'msg bad' });
    const go = h('button', { class: 'go', type: 'submit' }, 'Sign in');
    screen(root, 'Sign in', 'App Backend is for uinmgm staff only. It has its own sign-in, apart from Workplace.',
      h('form', { onsubmit: async (e: Event) => {
        e.preventDefault();
        msg.textContent = ''; go.disabled = true;
        const { data, error } = await sb.auth.signInWithPassword({ email: email.value.trim(), password: pw.value });
        go.disabled = false;
        if (error || !data.session) { msg.textContent = errText(error) || 'Sign-in failed.'; return; }
        resolve(data.session);
      } }, h('label', null, 'Email'), email, h('label', null, 'Password'), pw, go),
      msg);
    email.focus();
  });
}

function mfaStep(root: HTMLElement): Promise<void> {
  return new Promise((resolve) => {
    const code = h('input', { inputmode: 'numeric', autocomplete: 'one-time-code', pattern: '[0-9]{6}', maxlength: 6, required: true });
    const msg = h('div', { class: 'msg bad' });
    const show = (factorId: string, title: string, sub: string, qr?: string, secret?: string) => {
      const go = h('button', { class: 'go', type: 'submit' }, 'Verify');
      screen(root, title, sub,
        qr ? h('img', { src: qr, alt: 'QR code for your authenticator app', class: 'qr' }) : null,
        secret ? h('div', { class: 'key' }, 'Or type this key: ', secret) : null,
        h('form', { onsubmit: async (e: Event) => {
          e.preventDefault();
          msg.textContent = ''; go.disabled = true;
          const { error } = await sb.auth.mfa.challengeAndVerify({ factorId, code: code.value.trim() });
          go.disabled = false;
          if (error) { msg.textContent = errText(error); code.select(); return; }
          await sb.auth.refreshSession();
          resolve();
        } }, h('label', null, 'Code from your authenticator app'), code, go),
        msg,
        h('div', { class: 'links' }, h('span'), h('button', { type: 'button', class: 'lnk', onclick: signOut }, 'Sign out')));
      code.focus();
    };
    (async () => {
      const { data: factors } = await sb.auth.mfa.listFactors();
      const totp = factors?.totp?.find((f) => f.status === 'verified');
      if (totp) { show(totp.id, 'Second step', 'Enter the 6-digit code from your authenticator app.'); return; }
      for (const f of factors?.all ?? []) if (f.status === 'unverified') await sb.auth.mfa.unenroll({ factorId: f.id });
      const { data, error } = await sb.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'App Backend ' + new Date().toISOString().slice(0, 10) });
      if (error || !data) {
        screen(root, 'Second step', null, h('div', { class: 'msg bad' }, errText(error)), h('button', { class: 'go', type: 'button', onclick: signOut }, 'Sign out'));
        return;
      }
      show(data.id, 'Set up your authenticator', 'App Backend needs an authenticator app. Scan this code with it, then enter the 6-digit code it shows.', data.totp.qr_code, data.totp.secret);
    })();
  });
}
