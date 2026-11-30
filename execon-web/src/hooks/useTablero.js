import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchTablero } from '../services/tableroService';

/**
 * Carga los datos de una pestaña del tablero.
 * - Una petición por cambio de filtros (la anterior se cancela).
 * - Conserva los datos previos mientras recarga, así la pantalla no parpadea.
 * - Si `intervalMs` > 0, refresca solo cuando la pestaña del navegador está visible.
 */
export default function useTablero(seccion, params, { intervalMs = 0, refreshKey = 0 } = {}) {
  const [state, setState] = useState({ data: null, loading: true, error: '', actualizado: null });
  const controllerRef = useRef(null);
  const paramsKey = JSON.stringify(params || {});

  const cargar = useCallback(
    async (silencioso = false) => {
      controllerRef.current?.abort();
      const controller = new AbortController();
      controllerRef.current = controller;

      if (!silencioso) setState((prev) => ({ ...prev, loading: true, error: '' }));

      try {
        const body = await fetchTablero(seccion, JSON.parse(paramsKey), controller.signal);
        if (controller.signal.aborted) return;
        setState({
          data: body?.data ?? null,
          loading: false,
          error: '',
          actualizado: body?.actualizado ? new Date(body.actualizado) : new Date(),
        });
      } catch (error) {
        if (error.name === 'AbortError') return;
        setState((prev) => ({
          ...prev,
          loading: false,
          // En refrescos silenciosos se conserva la última información válida.
          error: silencioso && prev.data ? prev.error : error.message,
        }));
      }
    },
    [seccion, paramsKey],
  );

  useEffect(() => {
    cargar();
    return () => controllerRef.current?.abort();
  }, [cargar, refreshKey]);

  useEffect(() => {
    if (!intervalMs) return undefined;
    const tick = () => {
      if (!document.hidden) cargar(true);
    };
    const id = setInterval(tick, intervalMs);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [cargar, intervalMs]);

  return { ...state, recargar: cargar };
}
