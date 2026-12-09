import { useMemo, useState } from 'react';

/**
 * Orden y filtro desde el encabezado de una tabla (sin DataGrid).
 * columnas: [{ clave, valor: (fila) => texto|número, filtrable?: boolean }]
 * Devuelve las filas ya filtradas/ordenadas y el estado para <ThTabla>.
 */
export default function useTabla(filas, columnas) {
  const [orden, setOrden] = useState(null); // { clave, dir: 1 | -1 }
  const [filtros, setFiltros] = useState({}); // { clave: valor }

  const porClave = useMemo(() => Object.fromEntries(columnas.filter((c) => c.valor).map((c) => [c.clave, c])), [columnas]);

  const opciones = useMemo(() => {
    const salida = {};
    columnas.filter((c) => c.filtrable && c.valor).forEach((c) => {
      salida[c.clave] = [...new Set(filas.map((f) => texto(c.valor(f))))].sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));
    });
    return salida;
  }, [filas, columnas]);

  const visibles = useMemo(() => {
    const activos = Object.entries(filtros).filter(([k, v]) => v != null && porClave[k]);
    let salida = activos.length
      ? filas.filter((f) => activos.every(([k, v]) => texto(porClave[k].valor(f)) === v))
      : filas;
    if (orden && porClave[orden.clave]) {
      const valor = porClave[orden.clave].valor;
      salida = [...salida].sort((a, b) => comparar(valor(a), valor(b)) * orden.dir);
    }
    return salida;
  }, [filas, filtros, orden, porClave]);

  const setFiltro = (clave, valor) => setFiltros((f) => ({ ...f, [clave]: valor }));
  return { visibles, orden, setOrden, filtros, setFiltro, opciones, limpiar: () => { setFiltros({}); setOrden(null); } };
}

const texto = (v) => (v == null || v === '' ? '—' : String(v));

function comparar(a, b) {
  const vacioA = a == null || a === '';
  const vacioB = b == null || b === '';
  if (vacioA || vacioB) return vacioA === vacioB ? 0 : vacioA ? 1 : -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b), 'es', { numeric: true, sensitivity: 'base' });
}
