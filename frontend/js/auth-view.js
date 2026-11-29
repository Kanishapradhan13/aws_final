/** The sign-in screens: Cognito forms, or the Dev login picker when running locally. */
import { $, el, showMessage, withBusy } from './dom.js';
import { icon } from './icons.js';

function field(label, name, type, extra = {}) {
  return el('label', {}, label, el('input', { name, type, required: true, ...extra }));
}

function form(title, fields, submitText, onSubmit, ...footer) {
  const button = el('button', { type: 'submit', className: 'block big' }, submitText);
  return el('form', {
    className: 'card form auth-card',
    onsubmit(event) {
      event.preventDefault();
      const values = Object.fromEntries(new FormData(event.target));
      withBusy(button, () => onSubmit(values));
    },
  }, el('div', { className: 'auth-mark' }, icon('drinks')), el('h2', {}, title), ...fields, button, ...footer);
}

const link = (text, onclick) => el('button', { type: 'button', className: 'link', onclick }, text);

export function showAuth(auth, onSignedIn) {
  const root = $('#auth');
  root.hidden = false;
  const show = (node) => root.replaceChildren(node);

  if (auth.mode === 'dev') {
    show(form('Dev login (local only)', [
      field('Your name', 'name', 'text', { maxLength: 40 }),
      el('label', {}, 'Role', el('select', { name: 'role' },
        el('option', { value: 'student' }, 'Student'),
        el('option', { value: 'staff' }, 'Staff'))),
    ], 'Continue', async ({ name, role }) => {
      if (!name.trim()) throw new Error('Enter a name.');
      auth.signIn(name.trim(), role);
      onSignedIn();
    }));
    return;
  }

  const email = (value = '') => field('College email', 'email', 'email', { value, autocomplete: 'username' });
  const newPassword = () => field('Password', 'password', 'password', { autocomplete: 'new-password', minLength: 8 });

  async function signInWith(address, password) {
    try {
      if (await auth.signIn(address, password) === 'new-password') return choosePassword();
    } catch (err) {
      if (err.code !== 'UserNotConfirmedException') throw err;
      confirm(address, password);
      return showMessage(err.message, 'info');
    }
    onSignedIn();
  }

  function signIn(address) {
    show(form('Sign in', [
      email(address),
      field('Password', 'password', 'password', { autocomplete: 'current-password' }),
    ], 'Sign in', (v) => signInWith(v.email.trim(), v.password),
    link('New here? Create an account', () => { showMessage(''); signUp(); })));
  }

  function signUp() {
    show(form('Create an account', [
      email(),
      newPassword(),
    ], 'Sign up', async (v) => {
      const address = v.email.trim();
      await auth.signUp(address, v.password);
      confirm(address, v.password);
      showMessage('We emailed you a confirmation code.', 'info');
    }, link('I already have an account', () => { showMessage(''); signIn(); })));
  }

  function confirm(address, password) {
    show(form('Confirm your email', [
      el('p', { className: 'muted' }, `Enter the code sent to ${address}.`),
      field('Confirmation code', 'code', 'text', { inputMode: 'numeric', autocomplete: 'one-time-code' }),
    ], 'Confirm', async (v) => {
      await auth.confirmSignUp(address, v.code.trim());
      await signInWith(address, password);
    },
    link('Send a new code', async () => {
      try {
        await auth.resendCode(address);
        showMessage('A new code is on its way.', 'info');
      } catch (err) {
        showMessage(err.message);
      }
    }),
    link('Back to sign in', () => { showMessage(''); signIn(address); })));
  }

  function choosePassword() {
    show(form('Choose a new password', [newPassword()], 'Save password', async (v) => {
      await auth.setNewPassword(v.password);
      onSignedIn();
    }));
  }

  signIn();
}
