/** Calls to the menu and order services. */
export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function createApi({ apiBase, auth, onSignedOut }) {
  async function request(method, path, body, retried = false) {
    let res;
    try {
      const headers = await auth.headers();
      if (body) headers['content-type'] = 'application/json';
      res = await fetch(`${apiBase}${path}`, {
        method,
        headers,
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      });
    } catch (err) {
      if (err.code === 'SignedOut') onSignedOut();
      // Sign-in errors have a text code. Timeouts (numeric code) become the message below.
      if (typeof err.code === 'string') throw err;
      throw new ApiError(0, 'Cannot reach the cafe. Check your connection and try again.');
    }
    if (res.status === 401) {
      // One retry with a fresh token, in case it expired early or was revoked.
      if (!retried && auth.refresh) {
        await auth.refresh().catch(() => {});
        if (auth.user()) return request(method, path, body, true);
      }
      auth.signOut();
      onSignedOut();
      throw new ApiError(401, 'Please sign in again.');
    }
    if (res.status === 204) return null;
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const fallback = res.status === 429 ? 'Too many requests. Wait a moment.' : 'Something went wrong.';
      throw new ApiError(res.status, data?.error?.message || fallback);
    }
    return data;
  }

  const id = encodeURIComponent;
  return {
    menu: async () => (await request('GET', '/menu')).items,
    addItem: (item) => request('POST', '/menu', item),
    updateItem: (itemId, item) => request('PUT', `/menu/${id(itemId)}`, item),
    deleteItem: (itemId) => request('DELETE', `/menu/${id(itemId)}`),
    photoUpload: (itemId, { contentType, size }) =>
      request('POST', `/menu/${id(itemId)}/image-upload`, { contentType, size }),
    placeOrder: (items) => request('POST', '/orders', { items }),
    myOrders: async () => (await request('GET', '/orders/mine')).orders,
    todaysOrders: async () => (await request('GET', '/orders')).orders,
    setStatus: async (orderId, status) =>
      (await request('PATCH', `/orders/${id(orderId)}/status`, { status })).order,
  };
}
