/** Read a required environment variable. */
export function requireEnv(env, name) {
  if (!env[name]) throw new Error(`Missing environment variable ${name}`);
  return env[name];
}
