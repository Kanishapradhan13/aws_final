export const silentLogger = { info() {}, warn() {}, error() {} };

/** A logger that keeps everything written to it. */
export function recordingLogger() {
  const lines = [];
  const log = (level) => (message, fields) => lines.push(JSON.stringify({ level, message, ...fields }));
  return { lines, info: log('info'), warn: log('warn'), error: log('error') };
}

/** A mocked AWS client. It records commands and answers by command type. */
export function fakeClient(handlers = {}) {
  const calls = [];
  return {
    calls,
    async send(command) {
      const type = command.constructor.name;
      calls.push({ type, input: command.input });
      return handlers[type] ? handlers[type](command.input) : {};
    },
    of(type) {
      return calls.filter((c) => c.type === type);
    },
  };
}

export function namedError(name, extra = {}) {
  return Object.assign(new Error(name), { name }, extra);
}
