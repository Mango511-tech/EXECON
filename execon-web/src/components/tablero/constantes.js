/* ===================== Paleta compartida ===================== */
export const ESTATUS = {
  mesa: { label: 'En mesa', color: '#1D6FB8' },
  campo: { label: 'En campo', color: '#0E9F6E' },
  comida: { label: 'En comida', color: '#D97706' },
  proyecto: { label: 'En proyecto', color: '#6D5BB8' },
  sin_reportar: { label: 'Sin reportar', color: '#C0392B' },
  vacaciones: { label: 'Vacaciones', color: '#64748B' },
};
export const ORDEN_ESTATUS = ['mesa', 'campo', 'comida', 'proyecto', 'sin_reportar', 'vacaciones'];

export const PRIORIDAD_COLOR = { P1: '#C0392B', P2: '#D97706', P3: '#1D6FB8', P4: '#64748B', P5: '#94A3B8' };
export const INCIDENTE_COLOR = { PENDIENTE: '#D97706', 'EN ATENCION': '#1D6FB8', FINALIZADO: '#0E9F6E' };

export const SERIE = { azul: '#1D6FB8', verde: '#0E9F6E', ambar: '#D97706', rojo: '#C0392B', gris: '#94A3B8' };

/* ===================== Formatos ===================== */
export function fmtMinutos(min) {
  if (min === null || min === undefined || Number.isNaN(Number(min))) return '—';
  const total = Math.round(Number(min));
  if (total < 60) return `${total} min`;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

export function fmtHoras(min) {
  return `${(Number(min || 0) / 60).toFixed(1)} h`;
}

const DIAS = ['', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
export function fmtDia(fecha, diaSemana) {
  const [, m, d] = String(fecha).split('-');
  return `${DIAS[diaSemana] || ''} ${d}/${m}`.trim();
}
