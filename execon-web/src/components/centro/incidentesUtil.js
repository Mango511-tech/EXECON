// Reglas y utilidades de incidentes compartidas por supervisor y distribuidor.
import { ReportProblemOutlined, TimerOutlined } from '@mui/icons-material';

import { C, PRIORIDAD, minutosTexto } from './tokens';

// Mismos umbrales que las alertas de la Vista General
export const MIN_CRITICO_SIN_ASIGNAR = 15;
export const MIN_EN_ATENCION_LARGO = 240;

export const ESTATUS_INC = {
  PENDIENTE: { label: 'Pendiente', en: 'Pending', color: C.redText, bg: '#FDECEC' },
  'EN ATENCION': { label: 'En atención', en: 'In progress', color: C.purple, bg: '#EFECFA' },
  FINALIZADO: { label: 'Finalizado', en: 'Completed', color: C.greenText, bg: '#E7F7EF' },
};

export const ESTATUS_ISM = {
  campo: { label: 'En campo', en: 'In field', color: '#0E9F6E', bg: '#E7F7EF' },
  mesa: { label: 'En mesa', en: 'At desk', color: C.blue, bg: '#E8F1FB' },
  proyecto: { label: 'En proyecto', en: 'In project', color: C.purple, bg: '#EFECFA' },
  comida: { label: 'En comida', en: 'At lunch', color: C.orangeDark, bg: '#FDF3E3' },
  sin_reportar: { label: 'Sin reportar', en: 'Unreported', color: C.red, bg: '#FDECEC' },
  offline: { label: 'Fuera de línea', en: 'Offline', color: '#64748B', bg: '#EEF1F5' },
  terminada: { label: 'Jornada terminada', en: 'Shift ended', color: C.muted, bg: C.track },
  vacaciones: { label: 'Vacaciones', en: 'On vacation', color: C.muted, bg: C.track },
};

export const safeText = (val) => (val === null || val === undefined ? '' : String(val).trim());

export const getNombreUsuario = (u) => safeText(u?.nombreCompleto || u?.nombre_completo || u?.nombre);

export function normalizarEstatus(status) {
  const n = safeText(status).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
  if (n === 'EN ATENCION' || n === 'ASIGNADO') return 'EN ATENCION';
  if (n === 'FINALIZADO' || n === 'RESUELTO' || n === 'CERRADO') return 'FINALIZADO';
  return 'PENDIENTE';
}

export function usuarioEsDistribuidor() {
  try {
    return safeText(JSON.parse(sessionStorage.getItem('execon_usuario') || 'null')?.rol).toLowerCase().startsWith('distribuidor');
  } catch {
    return false;
  }
}

// Demora en atención: de creado a inicio de atención; si no ha empezado, sigue corriendo.
// En rojo cuando un P1/P2 pasa de MIN_CRITICO_SIN_ASIGNAR minutos.
export function demoraDe(i) {
  if (i.demoraMin == null) return null;
  return {
    min: i.demoraMin,
    corriendo: !i.atencion && i.estatus !== 'FINALIZADO',
    tarde: ['P1', 'P2'].includes(i.prioridad) && i.demoraMin > MIN_CRITICO_SIN_ASIGNAR,
  };
}

// Texto corto de un incidente en listas: su task de Ivanti; los anteriores sin task, su resumen.
export function tituloTask(task, resumen) {
  return task ? `Task ${task}` : resumen || '';
}

export function ubicacionDe(i, tx = (es) => es) {
  return i.sitio || tx('Sin ubicación', 'No location');
}

// '2026-12-10T09:05' -> '09:05' si es de hoy; si no, '10 dic 09:05'
export function horaCorta(iso, locale = 'es-MX') {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const hora = String(iso).slice(11, 16);
  if (d.toDateString() === new Date().toDateString()) return hora;
  return `${new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(d)} ${hora}`;
}

export function calcularAlertas(incidentes, tx) {
  const list = [];
  incidentes.forEach((i) => {
    if (i.estatus === 'PENDIENTE' && ['P1', 'P2'].includes(i.prioridad) && i.minutosAbierto >= MIN_CRITICO_SIN_ASIGNAR) {
      const p = PRIORIDAD[i.prioridad];
      // Con técnico ya asignado la alerta es que no lo ha aceptado
      list.push({
        key: `c${i.id}`, icon: ReportProblemOutlined, color: C.redText, bg: '#FDECEC',
        texto: i.ingeniero
          ? `${i.folio} ${p.label} ${tx('sin aceptar', 'not accepted')} (${i.ingeniero}) · ${minutosTexto(i.minutosAbierto)}`
          : `${i.folio} ${p.label} ${tx('sin asignar', 'unassigned')} · ${minutosTexto(i.minutosAbierto)}`,
      });
    }
    if (i.estatus === 'EN ATENCION' && i.minutosAbierto >= MIN_EN_ATENCION_LARGO) {
      const quien = i.ingeniero ? ` (${i.ingeniero})` : '';
      list.push({
        key: `l${i.id}`, icon: TimerOutlined, color: '#B45309', bg: '#FDF3E3',
        texto: tx(`${i.folio} lleva ${minutosTexto(i.minutosAbierto)} abierto${quien}`, `${i.folio} open for ${minutosTexto(i.minutosAbierto)}${quien}`),
      });
    }
  });
  return list;
}
