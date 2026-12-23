const TOKEN_KEY = 'techos_auth_token';

export function getStoredToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function setStoredToken(token) {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

async function request(path, options = {}) {
  const token = getStoredToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(`/api${path}`, {
    ...options,
    headers,
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const err = new Error(data.error || 'Erro ao comunicar com o servidor.');
    err.status = response.status;
    throw err;
  }
  return data;
}

export const api = {
  // Público (acompanhamento do cliente via WhatsApp)
  getPublicTracking: async (token) => {
    const response = await fetch(`/api/public/tracking/${encodeURIComponent(token)}`);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const err = new Error(data.error || 'Não foi possível carregar o acompanhamento.');
      err.status = response.status;
      throw err;
    }
    return data;
  },

  // Auth
  login: (username, password) =>
    request('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),
  logout: () => request('/auth/logout', { method: 'POST' }),
  me: () => request('/auth/me'),

  // Dashboard
  getDashboard: () => request('/dashboard'),

  // Technicians
  getTechnicians: () => request('/technicians'),

  // Orders
  getNextOsNumber: () => request('/orders/next-number'),
  getOrders: (q = '', status = 'Todos') => {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (status && status !== 'Todos') params.set('status', status);
    const qs = params.toString();
    return request(`/orders${qs ? `?${qs}` : ''}`);
  },
  getOrder: (id) => request(`/orders/${id}`),
  createOrder: (payload) =>
    request('/orders', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateOrder: (id, payload) =>
    request(`/orders/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  updateOrderStatus: (id, status, note = '') =>
    request(`/orders/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status, note }),
    }),
  addOrderNote: (id, note) =>
    request(`/orders/${id}/notes`, {
      method: 'POST',
      body: JSON.stringify({ note }),
    }),
  addOrderPayment: (id, payload) =>
    request(`/orders/${id}/payments`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteOrder: (id) =>
    request(`/orders/${id}`, {
      method: 'DELETE',
    }),

  // Customers
  getCustomers: (q = '') => {
    const qs = q ? `?q=${encodeURIComponent(q)}` : '';
    return request(`/customers${qs}`);
  },
  getCustomerDetails: (id) => request(`/customers/${id}`),
  createCustomer: (payload) =>
    request('/customers', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateCustomer: (id, payload) =>
    request(`/customers/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  anonymizeCustomer: (id) =>
    request(`/customers/${id}/anonymize`, {
      method: 'POST',
    }),

  // Financial
  getFinancial: (filters = {}) => {
    const params = new URLSearchParams();
    if (filters.startDate) params.set('startDate', filters.startDate);
    if (filters.endDate) params.set('endDate', filters.endDate);
    if (filters.paymentMethod && filters.paymentMethod !== 'Todos') {
      params.set('paymentMethod', filters.paymentMethod);
    }
    const qs = params.toString();
    return request(`/financial${qs ? `?${qs}` : ''}`);
  },

  // Settings & Users
  getSettings: () => request('/settings'),
  updateSettings: (payload) =>
    request('/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  getUsers: () => request('/users'),
  createUser: (payload) =>
    request('/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateUser: (id, payload) =>
    request(`/users/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  getAuditLogs: () => request('/audit-logs'),
};
