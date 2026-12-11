/*
  Sesión con vencimiento por inactividad y re-ingreso sin salir de la página.

  - Tras MIN_INACTIVIDAD minutos sin mouse/teclado/clic (en cualquier pestaña)
    la sesión se marca vencida y aparece el pop-up de SesionModal.
  - Mientras hay actividad se renueva el token cada pocos minutos (/auth/renovar).
  - Cualquier 401 de la API también abre el pop-up. Las peticiones quedan en
    espera y se reintentan con el token nuevo al volver a entrar, así no se pierde
    lo que estaba en pantalla.
  - La sesión vive en sessionStorage (solo en esta pestaña) y se descarta al abrir
    el link: siempre se entra por /login. Solo un refresco (F5) la conserva.
*/
export const MIN_INACTIVIDAD = 15;
const RENOVAR_CADA_MS = 5 * 60 * 1000;
const CLAVE_ACTIVIDAD = 'execon_actividad';
const BASE = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace(/\/+$/, '');

let vencida = false;
let espera = null; // { promesa, resolver, rechazar }
const oyentes = new Set();
let ultimaActividadLocal = Date.now();
let renovando = false;

// Avisa a las demás pestañas cuando se vuelve a entrar desde el pop-up
const canal = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('execon_sesion');

export const leerToken = () => sessionStorage.getItem('execon_token');
export function leerUsuario() {
  try {
    return JSON.parse(sessionStorage.getItem('execon_usuario') || 'null');
  } catch {
    return null;
  }
}

function emitidoEn(token) {
  try {
    const carga = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return (carga.iat || 0) * 1000;
  } catch {
    return 0;
  }
}

export const sesionVencida = () => vencida;
export function suscribirSesion(fn) {
  oyentes.add(fn);
  return () => oyentes.delete(fn);
}
const avisar = () => oyentes.forEach((fn) => fn(vencida));

// Marca la sesión vencida y devuelve una promesa que se cumple con el token nuevo
export function esperarReingreso() {
  if (!vencida) {
    vencida = true;
    avisar();
  }
  if (!espera) {
    let resolver;
    let rechazar;
    const promesa = new Promise((res, rej) => {
      resolver = res;
      rechazar = rej;
    });
    promesa.catch(() => {});
    espera = { promesa, resolver, rechazar };
  }
  return espera.promesa;
}

// Llamado por el pop-up al volver a entrar con la misma cuenta
export function sesionRenovada(token, avisarPestanas = true) {
  sessionStorage.setItem('execon_token', token);
  marcarActividad(true);
  vencida = false;
  const pendiente = espera;
  espera = null;
  pendiente?.resolver(token);
  avisar();
  if (avisarPestanas) canal?.postMessage({ token, usuarioId: leerUsuario()?.id });
}

export function cerrarSesion() {
  sessionStorage.removeItem('execon_token');
  sessionStorage.removeItem('execon_usuario');
  sessionStorage.removeItem('execon_usuario_demo');
  localStorage.removeItem(CLAVE_ACTIVIDAD);
  window.location.replace('/login');
}

function ultimaActividad() {
  const compartida = Number(localStorage.getItem(CLAVE_ACTIVIDAD)) || 0;
  return Math.max(compartida, ultimaActividadLocal);
}

function marcarActividad(forzar = false) {
  const ahora = Date.now();
  if (!forzar && ahora - ultimaActividadLocal < 15000) return;
  ultimaActividadLocal = ahora;
  localStorage.setItem(CLAVE_ACTIVIDAD, String(ahora));
}

async function renovarSiToca() {
  const token = leerToken();
  if (!token || vencida || renovando) return;
  if (Date.now() - emitidoEn(token) < RENOVAR_CADA_MS) return;
  renovando = true;
  try {
    const res = await fetch(`${BASE}/auth/renovar`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      const nuevo = (await res.json())?.token;
      if (nuevo && leerToken() === token) sessionStorage.setItem('execon_token', nuevo);
    }
  } catch {
    // sin red: se intenta en la siguiente actividad
  } finally {
    renovando = false;
  }
}

const esApi = (url) => String(url || '').startsWith(BASE);
const esLogin = (url) => /\/auth\/(login|renovar)(\?|$)/.test(String(url || ''));

// Sesión guardada en localStorage por versiones anteriores de la app
function borrarSesionAnterior() {
  ['execon_token', 'execon_usuario', 'execon_usuario_demo', 'token'].forEach((k) => localStorage.removeItem(k));
}

// Abrir el link (pestaña nueva, duplicada, restaurada o escribiendo la dirección)
// empieza sin sesión; solo se conserva si la página se refrescó.
function descartarSesionAlAbrir() {
  borrarSesionAnterior();
  if (performance.getEntriesByType('navigation')[0]?.type === 'reload') return;
  ['execon_token', 'execon_usuario', 'execon_usuario_demo'].forEach((k) => sessionStorage.removeItem(k));
}

let instalado = false;
export function instalarSesion() {
  if (instalado || typeof window === 'undefined') return;
  instalado = true;
  descartarSesionAlAbrir();
  marcarActividad(true);

  const alActuar = () => {
    if (vencida) return;
    marcarActividad();
    renovarSiToca();
  };
  ['mousedown', 'keydown', 'wheel', 'touchstart', 'mousemove'].forEach((ev) => window.addEventListener(ev, alActuar, { passive: true }));

  // Revisión de inactividad (solo con sesión iniciada)
  setInterval(() => {
    if (!leerToken() || vencida || window.location.pathname === '/login') return;
    if (Date.now() - ultimaActividad() >= MIN_INACTIVIDAD * 60000) esperarReingreso();
  }, 15000);

  // Si en otra pestaña se volvió a entrar con la misma cuenta, esta también continúa
  canal?.addEventListener('message', ({ data }) => {
    const usuarioId = leerUsuario()?.id;
    if (vencida && data?.token && usuarioId && data.usuarioId === usuarioId && Date.now() - emitidoEn(data.token) < 60000) {
      sesionRenovada(data.token, false);
    }
  });

  // La actividad en otra pestaña cuenta para esta, así que también renueva su token
  window.addEventListener('storage', (e) => {
    if (e.key === CLAVE_ACTIVIDAD && e.newValue) renovarSiToca();
  });

  // fetch directo (eventos en vivo y servicios que no usan axios): 401 -> pop-up y reintento
  const fetchOriginal = window.fetch.bind(window);
  window.fetch = async (recurso, opciones = {}) => {
    const url = typeof recurso === 'string' ? recurso : recurso?.url;
    if (!esApi(url) || esLogin(url)) return fetchOriginal(recurso, opciones);
    if (vencida) await esperarReingreso();
    const conToken = (token) => {
      const headers = new Headers(opciones.headers || (typeof recurso !== 'string' ? recurso.headers : undefined));
      if (headers.has('Authorization') && token) headers.set('Authorization', `Bearer ${token}`);
      return { ...opciones, headers };
    };
    let res = await fetchOriginal(recurso, conToken(leerToken()));
    if (res.status === 401 && leerToken()) {
      const token = await esperarReingreso();
      res = await fetchOriginal(recurso, conToken(token));
    }
    return res;
  };
}
