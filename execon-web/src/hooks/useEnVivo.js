import { useEffect, useRef, useState } from 'react';

/*
  Actualización al instante por eventos del servidor (GET /api/eventos).
  Una sola conexión compartida por todas las vistas abiertas. Se usa fetch con
  ReadableStream porque EventSource no permite mandar el token en un header.
  - Cada escritura en el servidor llega como evento y las vistas recargan.
  - Si la conexión se cae, reintenta con espera creciente (1 s … 30 s) y, al
    volver, recarga una vez por si se perdió algo.
  - Al regresar a la pestaña también recarga una vez.
  - Una vez por minuto (con la pestaña visible) recarga para que avancen los
    contadores de tiempo ("abierto hace 12 min").
*/
const BASE = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace(/\/+$/, '');
const oyentes = new Set();
const estados = new Set();
let conectado = false;
let control = null;
let reintento = null;
let espera = 1000;

const avisar = (tipo) => oyentes.forEach((fn) => fn(tipo));
const ponerEstado = (valor) => {
  conectado = valor;
  estados.forEach((fn) => fn(valor));
};

function programarReintento() {
  ponerEstado(false);
  if (!oyentes.size || reintento) return;
  reintento = setTimeout(() => {
    reintento = null;
    conectar(true);
  }, espera);
  espera = Math.min(espera * 2, 30000);
}

async function conectar(esReconexion = false) {
  if (control || !oyentes.size) return;
  const token = localStorage.getItem('execon_token');
  if (!token) return programarReintento();
  const actual = new AbortController();
  control = actual;
  try {
    const res = await fetch(`${BASE}/eventos`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'text/event-stream' },
      signal: actual.signal,
      cache: 'no-store',
    });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    espera = 1000;
    ponerEstado(true);
    if (esReconexion) avisar('*');
    const lector = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let resto = '';
    for (;;) {
      const { value, done } = await lector.read();
      if (done) break;
      resto += value;
      const bloques = resto.split('\n\n');
      resto = bloques.pop();
      for (const bloque of bloques) {
        const evento = /^event: (.+)$/m.exec(bloque)?.[1];
        if (evento !== 'cambio') continue;
        try {
          avisar(JSON.parse(/^data: (.+)$/m.exec(bloque)?.[1] || '{}').tipo || '*');
        } catch {
          avisar('*');
        }
      }
    }
  } catch {
    // conexión caída o cancelada: se maneja abajo
  }
  if (control === actual) {
    control = null;
    if (!actual.signal.aborted) programarReintento();
  }
}

function desconectar() {
  clearTimeout(reintento);
  reintento = null;
  control?.abort();
  control = null;
  ponerEstado(false);
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !oyentes.size) return;
    if (!control) {
      clearTimeout(reintento);
      reintento = null;
      espera = 1000;
      conectar(true);
    } else {
      avisar('*');
    }
  });
}

/** Estado de la conexión en vivo (true = conectado), para el punto verde/gris. */
export function useConexionEnVivo() {
  const [enLinea, setEnLinea] = useState(conectado);
  useEffect(() => {
    estados.add(setEnLinea);
    return () => estados.delete(setEnLinea);
  }, []);
  return enLinea;
}

/**
 * recargar(true) se llama cuando llega un cambio de alguno de `tipos`
 * (incidentes, jornada, usuarios, clientes, planeacion, turnos…); sin `tipos`, con cualquiera.
 * Devuelve true mientras la conexión en vivo está activa.
 */
export default function useEnVivo(recargar, tipos = null) {
  const saved = useRef(recargar);
  const filtro = useRef(tipos);
  const [enLinea, setEnLinea] = useState(conectado);
  useEffect(() => {
    saved.current = recargar;
    filtro.current = tipos;
  });

  useEffect(() => {
    const oyente = (tipo) => {
      const lista = filtro.current;
      if (tipo === '*' || !lista || lista.includes(tipo)) saved.current(true);
    };
    oyentes.add(oyente);
    estados.add(setEnLinea);
    conectar();
    const minuto = setInterval(() => {
      if (!document.hidden) saved.current(true);
    }, 60000);
    return () => {
      clearInterval(minuto);
      oyentes.delete(oyente);
      estados.delete(setEnLinea);
      if (!oyentes.size) desconectar();
    };
  }, []);

  return enLinea;
}
