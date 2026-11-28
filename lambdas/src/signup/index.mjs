/** Cognito PreSignUp trigger: only college email addresses may sign themselves up. */
import { createLogger } from '../shared/log.mjs';

export const DEFAULT_DOMAINS = 'rub.edu.bt';

/** Turn "rub.edu.bt, @Other.edu.bt" into ['rub.edu.bt', 'other.edu.bt']. */
export function parseDomains(value) {
  return String(value || DEFAULT_DOMAINS)
    .split(',')
    .map((d) => d.trim().replace(/^@/, '').toLowerCase())
    .filter(Boolean);
}

/**
 * True when the address is plain printable ASCII with exactly one "@" and its
 * domain is exactly one of the allowed domains. Subdomains do not count.
 */
export function isAllowedEmail(email, domains) {
  // ASCII only, checked before lower casing, so look-alike letters cannot slip through.
  if (typeof email !== 'string' || !/^[!-~]+$/.test(email)) return false;
  const pieces = email.split('@');
  if (pieces.length !== 2 || !pieces[0]) return false;
  return domains.includes(pieces[1].toLowerCase());
}

export function createHandler({ env = process.env, logger = createLogger('signup') } = {}) {
  return async (event) => {
    // Accounts made by an administrator, such as staff, are trusted.
    if (event.triggerSource === 'PreSignUp_AdminCreateUser') return event;

    const domains = parseDomains(env.ALLOWED_EMAIL_DOMAINS);
    if (!isAllowedEmail(event.request?.userAttributes?.email, domains)) {
      logger.info('sign up rejected', { triggerSource: event.triggerSource });
      // Cognito shows this message to the person signing up.
      throw new Error(
        `Sign up needs a college email address ending in ${domains.map((d) => `@${d}`).join(' or ')}`,
      );
    }
    return event;
  };
}

export const handler = createHandler();
