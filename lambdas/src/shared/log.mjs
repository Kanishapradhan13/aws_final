/** Structured logger: one JSON object per line. Never pass tokens to it. */
export function createLogger(service, write = (line) => console.log(line)) {
  const log = (level) => (message, fields = {}) =>
    write(JSON.stringify({ level, service, message, ...fields }));
  return { info: log('info'), warn: log('warn'), error: log('error') };
}
