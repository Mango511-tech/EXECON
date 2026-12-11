import axios from 'axios';

import { esperarReingreso, sesionVencida } from '../auth/sesion';

const api = axios.create({
  baseURL: (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace(/\/+$/, ''),
  headers: {
    'Content-Type': 'application/json',
  },
});

api.interceptors.request.use(async (config) => {
  // Con la sesión vencida la petición espera a que el usuario vuelva a entrar
  if (sesionVencida() && !/\/auth\/login/.test(config.url || '')) await esperarReingreso();
  const token = sessionStorage.getItem('execon_token');

  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  return config;
});

// 401 (token vencido o inválido): se abre el pop-up y se reintenta con el token nuevo
api.interceptors.response.use(undefined, async (error) => {
  const config = error.config;
  const url = config?.url || '';
  if (error.response?.status === 401 && config && !config._reintento && !/\/auth\/(login|renovar)/.test(url) && sessionStorage.getItem('execon_token')) {
    const token = await esperarReingreso();
    config._reintento = true;
    config.headers.Authorization = `Bearer ${token}`;
    return api(config);
  }
  return Promise.reject(error);
});

export default api;