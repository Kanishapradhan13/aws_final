/** Start-up shared by both pages: settings, sign in and sign out. */
import { createApi } from './api.js';
import { showAuth } from './auth-view.js';
import { createCognitoAuth, createDevAuth } from './auth.js';
import { loadConfig } from './config.js';
import { $, showMessage } from './dom.js';

export async function startPage(onSignedIn) {
  let config;
  try {
    config = await loadConfig();
  } catch (err) {
    showMessage(`${err.message}. Reload the page.`);
    return;
  }
  const auth = config.devLogin ? createDevAuth() : createCognitoAuth(config.cognito);
  // Reloading is the simplest way to drop every timer, socket and rendered order.
  const signedOut = () => {
    auth.signOut();
    location.reload();
  };
  const api = createApi({ apiBase: config.apiBase, auth, onSignedOut: signedOut });

  function enter() {
    $('#auth').hidden = true;
    $('#auth').replaceChildren();
    showMessage('');
    const user = auth.user();
    $('#who').textContent = user.name;
    $('#sign-out').hidden = false;
    $('#sign-out').onclick = signedOut;
    onSignedIn({ config, auth, api, user });
  }

  if (auth.user()) enter();
  else showAuth(auth, enter);
}
