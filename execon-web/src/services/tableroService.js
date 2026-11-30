const API_BASE_URL = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace(/\/+$/, '');

function authHeaders(headers = {}) {
  const token = localStorage.getItem('execon_token');
  return { ...headers, ...(token ? { Authorization: `Bearer ${token}` } : {}) };
}

/**
 * Una sola petición por pestaña del tablero.
 * `params` se convierte en query string ignorando valores vacíos.
 */
export async function fetchTablero(seccion, params = {}, signal) {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') query.append(key, value);
  });

  const qs = query.toString();
  const response = await fetch(`${API_BASE_URL}/tablero/${seccion}${qs ? `?${qs}` : ''}`, {
    headers: authHeaders({ Accept: 'application/json' }),
    signal,
  });

  const body = await response.json().catch(() => null);

  if (response.status === 401) {
    localStorage.removeItem('execon_token');
    localStorage.removeItem('execon_usuario');
    window.location.replace('/login');
    throw new Error('La sesión expiró.');
  }

  if (!response.ok) {
    throw new Error(body?.message || 'No fue posible obtener la información del tablero.');
  }

  return body;
}
