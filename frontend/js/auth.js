/**
 * Sign in against the Cognito user pool API with fetch. Tokens are held in
 * memory and copied to sessionStorage so that a reload keeps the user signed in.
 * The ID token is what the API receives, because only it carries the email.
 */
const STORAGE_KEY = 'cafe.session';
const EXPIRY_MARGIN_MS = 60_000;

const FRIENDLY = {
  NotAuthorizedException: 'Wrong email or password.',
  UserNotFoundException: 'Wrong email or password.',
  UserNotConfirmedException: 'Confirm your email first.',
  UsernameExistsException: 'An account with this email already exists.',
  CodeMismatchException: 'That code is not right.',
  ExpiredCodeException: 'That code has expired. Ask for a new one.',
};

export class AuthError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function claimsOf(token) {
  const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
  const bytes = Uint8Array.from(atob(payload), (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}

export function createCognitoAuth({ region, clientId }) {
  let session = readSession();
  let refreshing = null;
  let pendingChallenge = null;

  function readSession() {
    try {
      return JSON.parse(sessionStorage.getItem(STORAGE_KEY));
    } catch {
      return null;
    }
  }

  function save(next) {
    session = next;
    if (next) sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    else sessionStorage.removeItem(STORAGE_KEY);
  }

  async function call(operation, body) {
    let res;
    try {
      res = await fetch(`https://cognito-idp.${region}.amazonaws.com/`, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-amz-json-1.1',
          'x-amz-target': `AWSCognitoIdentityProviderService.${operation}`,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new AuthError('NetworkError', 'Cannot reach the sign-in service. Check your connection.');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const code = String(data.__type || '').split('#').pop();
      // The sign-up Lambda's own message arrives wrapped in this prefix.
      const detail = String(data.message || '').replace(/^PreSignUp failed with error /, '');
      throw new AuthError(code, FRIENDLY[code] || detail || 'Sign in failed.');
    }
    return data;
  }

  function store(result, refreshToken) {
    save({ idToken: result.IdToken, refreshToken: result.RefreshToken || refreshToken });
  }

  /** Get a new ID token. Parallel callers share one request. */
  function refresh() {
    refreshing ??= (async () => {
      const used = session?.refreshToken;
      if (!used) throw new AuthError('SignedOut', 'Please sign in again.');
      try {
        const data = await call('InitiateAuth', {
          ClientId: clientId,
          AuthFlow: 'REFRESH_TOKEN_AUTH',
          AuthParameters: { REFRESH_TOKEN: used },
        });
        // The user may have signed out while this was in flight.
        if (session?.refreshToken === used) store(data.AuthenticationResult, used);
      } catch (err) {
        // A network problem is temporary: only a refusal ends the session.
        if (err.code === 'NotAuthorizedException') {
          save(null);
          throw new AuthError('SignedOut', 'Please sign in again.');
        }
        throw err;
      }
    })().finally(() => { refreshing = null; });
    return refreshing;
  }

  async function getIdToken() {
    if (!session) throw new AuthError('SignedOut', 'Please sign in again.');
    if (claimsOf(session.idToken).exp * 1000 - Date.now() < EXPIRY_MARGIN_MS) await refresh();
    if (!session) throw new AuthError('SignedOut', 'Please sign in again.');
    return session.idToken;
  }

  return {
    mode: 'cognito',
    getIdToken,
    refresh,
    user() {
      if (!session) return null;
      const claims = claimsOf(session.idToken);
      return {
        name: claims.email,
        isStaff: [claims['cognito:groups']].flat().includes('staff'),
      };
    },
    async headers() {
      return { authorization: `Bearer ${await getIdToken()}` };
    },
    signUp(email, password) {
      return call('SignUp', {
        ClientId: clientId,
        Username: email,
        Password: password,
        UserAttributes: [{ Name: 'email', Value: email }],
      });
    },
    confirmSignUp(email, code) {
      return call('ConfirmSignUp', { ClientId: clientId, Username: email, ConfirmationCode: code });
    },
    resendCode(email) {
      return call('ResendConfirmationCode', { ClientId: clientId, Username: email });
    },
    /** Resolves to 'new-password' when an admin-created account must choose one. */
    async signIn(email, password) {
      const data = await call('InitiateAuth', {
        ClientId: clientId,
        AuthFlow: 'USER_PASSWORD_AUTH',
        AuthParameters: { USERNAME: email, PASSWORD: password },
      });
      if (data.ChallengeName === 'NEW_PASSWORD_REQUIRED') {
        pendingChallenge = { email, session: data.Session };
        return 'new-password';
      }
      if (!data.AuthenticationResult) {
        throw new AuthError('Unsupported', 'This account needs a sign-in step the app does not support.');
      }
      store(data.AuthenticationResult);
      return 'signed-in';
    },
    async setNewPassword(password) {
      const data = await call('RespondToAuthChallenge', {
        ClientId: clientId,
        ChallengeName: 'NEW_PASSWORD_REQUIRED',
        Session: pendingChallenge.session,
        ChallengeResponses: { USERNAME: pendingChallenge.email, NEW_PASSWORD: password },
      });
      pendingChallenge = null;
      store(data.AuthenticationResult);
    },
    signOut() {
      save(null);
    },
  };
}

/**
 * Local development only: the picked name and role are sent in one header, which
 * the dev server turns into the headers the services expect in AUTH_MODE=local.
 */
export function createDevAuth() {
  const key = 'cafe.devUser';
  let user = null;
  try {
    user = JSON.parse(sessionStorage.getItem(key));
  } catch { /* start signed out */ }

  return {
    mode: 'dev',
    user: () => user && { name: `${user.name} (${user.role})`, isStaff: user.role === 'staff' },
    async headers() {
      if (!user) throw new AuthError('SignedOut', 'Please sign in again.');
      return { 'x-dev-identity': `${user.role}:${encodeURIComponent(user.name)}` };
    },
    signIn(name, role) {
      user = { name, role };
      sessionStorage.setItem(key, JSON.stringify(user));
    },
    signOut() {
      user = null;
      sessionStorage.removeItem(key);
    },
  };
}
