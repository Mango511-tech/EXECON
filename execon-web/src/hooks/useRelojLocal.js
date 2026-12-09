import { useEffect, useMemo, useState } from 'react';

/*
  Reloj solo del navegador: los minutos que manda el servidor ("Abierto",
  "Demora", "En mesa · 12 min"…) se calculan al momento de la carga. Este hook
  les suma los minutos transcurridos desde entonces cada 30 s, sin pedir nada al
  servidor. Solo avanzan los contadores que siguen corriendo.
*/
const SIEMPRE = new Set(['minutosEnEstatus', 'minutosSinReportar', 'minutosEnMesa', 'masLargoMin', 'atendiendoMaxMin']);

function sigueAbierto(o) {
  return o.estatus !== 'FINALIZADO' && !o.cerrado && !o.finalizado && !o.fechaFinalizado;
}

function avanzar(valor, extra) {
  if (Array.isArray(valor)) return valor.map((v) => avanzar(v, extra));
  if (!valor || typeof valor !== 'object') return valor;
  const abierto = sigueAbierto(valor);
  const sinIniciar = !valor.atendiendo && !valor.atencion && !valor.fechaAtencion;
  const out = {};
  for (const [k, v] of Object.entries(valor)) {
    if (typeof v === 'number' && v !== null) {
      const corre = SIEMPRE.has(k)
        || ((k === 'minutosAbierto' || k === 'minutosAtencion') && abierto)
        || (k === 'demoraMin' && abierto && sinIniciar);
      out[k] = corre ? v + extra : v;
    } else {
      out[k] = avanzar(v, extra);
    }
  }
  return out;
}

export default function useRelojLocal(datos, cargadoEn, cadaMs = 30000) {
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => {
      if (!document.hidden) setAhora(Date.now());
    }, cadaMs);
    return () => clearInterval(id);
  }, [cadaMs]);
  const extra = cargadoEn ? Math.max(0, Math.floor((ahora - cargadoEn) / 60000)) : 0;
  return useMemo(() => (datos && extra ? avanzar(datos, extra) : datos), [datos, extra]);
}
