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
  let polling = false;
  let stopped = false;

  async function pollOnce() {
    try {
      await poll();
    } catch {
      // The next round tries again. The API layer handles a lost session.
    }
  }

  async function pollLoop() {
    await pollOnce();
    if (polling && !stopped) pollTimer = setTimeout(pollLoop, pollIntervalMs);
  }

  function startPolling() {
    if (polling || stopped) return;
    polling = true;
    onState('polling');
    pollLoop();
  }

  function stopPolling() {
    polling = false;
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
