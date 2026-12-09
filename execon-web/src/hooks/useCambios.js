import { useEffect, useRef } from 'react';

import api from '../api/client';

/**
 * Refresco "al instante" ligero: cada `intervalMs` pide solo la firma de
 * /incidentes/cambios (un md5) y llama `recargar(true)` cuando cambia.
 * Así un cambio de estatus hecho en otra pantalla aparece en ~10 s sin
 * descargar todo el tablero en cada consulta.
 */
export default function useCambios(recargar, intervalMs = 10000) {
  const saved = useRef(recargar);
  useEffect(() => {
    saved.current = recargar;
  }, [recargar]);

  useEffect(() => {
    let firma = null;
    let vigente = true;
    const revisar = () => {
      if (document.hidden) return;
      api.get('/incidentes/cambios').then(
        (res) => {
          const nueva = res.data?.firma;
          if (!vigente || !nueva) return;
          if (firma && nueva !== firma) saved.current(true);
          firma = nueva;
        },
        () => {},
      );
    };
    revisar();
    const id = setInterval(revisar, intervalMs);
    return () => {
      vigente = false;
      clearInterval(id);
    };
  }, [intervalMs]);
}
