// Paleta y utilidades compartidas por las vistas del supervisor.
export const C = {
  navy: '#003359',
  green: '#16A34A',
  greenText: '#0E7A43',
  brandGreen: '#8CC63F',
  blue: '#1D6FB8',
  orange: '#F59E0B',
  orangeDark: '#D97706',
  red: '#DC2626',
  redText: '#B91C1C',
  purple: '#6D5BB8',
  text: '#0F172A',
  secondary: '#475569',
  muted: '#64748B',
  faint: '#94A3B8',
  border: '#E2E8F0',
  track: '#EEF2F6',
  soft: '#F8FAFC',
};
export const MONO = '"JetBrains Mono", ui-monospace, "Cascadia Mono", Consolas, monospace';

export const cardSx = {
  bgcolor: '#FFFFFF',
  border: `1px solid ${C.border}`,
  borderRadius: '12px',
  boxShadow: '0 1px 3px rgba(15,23,42,.05)',
};

export const PRIORIDAD = {
  P1: { label: 'Crítica', en: 'Critical', color: C.red, bg: '#FDECEC' },
  P2: { label: 'Alta', en: 'High', color: C.orangeDark, bg: '#FDF3E3' },
  P3: { label: 'Media', en: 'Medium', color: C.blue, bg: '#E8F1FB' },
  P4: { label: 'Baja', en: 'Low', color: C.muted, bg: C.track },
  P5: { label: 'Baja', en: 'Low', color: C.muted, bg: C.track },
};

export const AVATAR_COLORES = [
  ['#DBEAFE', '#1D4ED8'], ['#E0F2FE', '#0369A1'], ['#DCFCE7', '#15803D'], ['#EDE9FE', '#6D28D9'],
  ['#FCE7F3', '#BE185D'], ['#FFEDD5', '#C2410C'], ['#CCFBF1', '#0F766E'], ['#E0E7FF', '#4338CA'],
];

export function iniciales(nombre = '') {
  const base = nombre.includes('@') ? nombre.split('@')[0].replace(/[._-]+/g, ' ') : nombre;
  return base.split(' ').filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || '?';
}

export function minutosTexto(min) {
  if (min == null) return '—';
  const m = Math.max(0, Math.round(min));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
}
