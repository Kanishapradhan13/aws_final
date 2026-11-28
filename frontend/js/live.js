/**
 * Live updates. Uses the WebSocket while it is open and falls back to polling
 * while it is down (or when no wsUrl is configured, as in local development).
 */
const MAX_RETRY_MS = 30_000;

export function createLiveUpdates({ wsUrl, getToken, onMessage, poll, onState, pollIntervalMs = 15_000 }) {
  let socket = null;
  let pollTimer = null;
  let retryTimer = null;
  let attempts = 0;
  // The id of the running poll loop, or null. Old loops see a different id and end.
  let loop = null;
  let loops = 0;
  let stopped = false;

  async function pollOnce() {
    try {
      await poll();
    } catch {
      // The next round tries again. The API layer handles a lost session.
    }
  }

  async function pollLoop(id) {
    await pollOnce();
    if (loop === id) pollTimer = setTimeout(pollLoop, pollIntervalMs, id);
  }

  function startPolling() {
    if (loop !== null || stopped) return;
    loop = ++loops;
    onState('polling');
    pollLoop(loop);
  }

  function stopPolling() {
    loop = null;
    clearTimeout(pollTimer);
  }

  function reconnectLater() {
    if (stopped) return;
    // Exponential backoff with jitter, so browsers do not reconnect in step.
    const delay = Math.min(MAX_RETRY_MS, 1000 * 2 ** attempts) * (0.5 + Math.random() / 2);
    attempts += 1;
    retryTimer = setTimeout(connect, delay);
  }

  async function connect() {
    if (stopped || !wsUrl) return;
    try {
      const url = new URL(wsUrl);
      url.searchParams.set('token', await getToken());
      if (stopped) return;
      socket = new WebSocket(url);
    } catch {
      reconnectLater();
      return;
    }
    socket.onopen = () => {
      attempts = 0;
      stopPolling();
      onState('live');
      // Catch up on anything that happened while the socket was down.
      pollOnce();
    };
    socket.onmessage = (event) => {
      let message;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }
      if (message?.order?.orderId) onMessage(message);
    };
    socket.onclose = () => {
      socket = null;
      startPolling();
      reconnectLater();
    };
  }

  return {
    start() {
      startPolling();
      connect();
    },
    stop() {
      stopped = true;
      stopPolling();
      clearTimeout(retryTimer);
      socket?.close();
    },
  };
}
