/** Load config.json, written by the deploy script (or served locally by the dev server). */
export async function loadConfig() {
  const res = await fetch('config.json', { cache: 'no-store' });
  if (!res.ok) throw new Error('Could not load the app settings');
  const config = await res.json();
  return { apiBase: '/api', pollIntervalMs: 15000, ...config };
}
