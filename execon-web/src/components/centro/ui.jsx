import { Box, Stack, Tooltip, Typography } from '@mui/material';
import { memo, useEffect, useState } from 'react';

import useTx from '../../hooks/useTx';
import { C, PRIORIDAD, cardSx, iniciales } from './tokens';

export const Etiqueta = ({ children, color = C.muted }) => (
  <Typography noWrap sx={{ color, fontSize: '0.64rem', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase' }}>
    {children}
  </Typography>
);

export const Titulo = ({ children, sub }) => (
  <Box sx={{ minWidth: 0 }}>
    <Typography noWrap sx={{ fontSize: '0.9rem', fontWeight: 700, color: C.text, lineHeight: 1.3 }}>{children}</Typography>
    {sub && <Typography noWrap sx={{ fontSize: '0.7rem', color: C.muted }}>{sub}</Typography>}
  </Box>
);

// Mini gráfica de línea en SVG (sin librerías). Los valores null no se dibujan.
export function Sparkline({ serie, color, titulo }) {
  const tx = useTx();
  const W = 84;
  const H = 34;
  const puntos = (serie || []).map((v, i) => [i, v]).filter(([, v]) => v != null);
  if (puntos.length < 2) {
    return (
      <Tooltip title={titulo ? `${titulo}: ${tx('aún sin historial suficiente', 'not enough history yet')}` : ''}>
        <Box sx={{ width: '100%', height: H, display: 'flex', alignItems: 'flex-end' }}>
          <Box sx={{ width: '100%', borderTop: `1px dashed ${C.border}` }} />
        </Box>
      </Tooltip>
    );
  }
  const n = serie.length - 1;
  const vals = puntos.map(([, v]) => v);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const rango = max - min || 1;
  const xy = puntos.map(([i, v]) => [(i / n) * (W - 4) + 2, H - 3 - ((v - min) / rango) * (H - 8)]);
  const linea = xy.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const area = `${xy[0][0].toFixed(1)},${H} ${linea} ${xy[xy.length - 1][0].toFixed(1)},${H}`;
  const [ux, uy] = xy[xy.length - 1];
  const id = `sp-${color.replace('#', '')}`;
  return (
    <Tooltip title={titulo || ''}>
      <Box component="svg" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" sx={{ display: 'block', width: '100%', height: H, overflow: 'visible' }}>
        <defs>
          <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.22" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        <polygon points={area} fill={`url(#${id})`} />
        <polyline points={linea} fill="none" stroke={color} strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        <circle cx={ux} cy={uy} r="2.4" fill={color} />
      </Box>
    </Tooltip>
  );
}

export function Kpi({ label, value, extra, color, serie, serieTitulo, foot, footColor, onClick, activo, ayuda }) {
  return (
    <Box
      onClick={onClick}
      title={ayuda}
      sx={{
        ...cardSx, px: 1.75, py: 1.4, minWidth: 0,
        ...(onClick && { cursor: 'pointer', '&:hover': { borderColor: color } }),
        ...(activo && { borderColor: color, boxShadow: `0 0 0 1px ${color}` }),
      }}
    >
      <Stack direction="row" spacing={0.9} sx={{ alignItems: 'center' }}>
        <Box sx={{ width: 3, height: 11, borderRadius: 2, bgcolor: color }} />
        <Etiqueta>{label}</Etiqueta>
      </Stack>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-end', justifyContent: 'space-between', mt: 0.8 }}>
        <Stack direction="row" spacing={0.6} sx={{ alignItems: 'baseline', flexShrink: 0 }}>
          <Typography sx={{ color: C.text, fontSize: '1.6rem', fontWeight: 800, lineHeight: 1 }}>{value}</Typography>
          {extra && <Typography noWrap sx={{ color: C.faint, fontSize: '0.78rem', fontWeight: 600 }}>{extra}</Typography>}
        </Stack>
        <Box sx={{ display: { xs: 'none', sm: 'block' }, flex: 1, minWidth: 0, maxWidth: 88 }}>
          {serie !== undefined && <Sparkline serie={serie} color={color} titulo={serieTitulo} />}
        </Box>
      </Stack>
      <Typography noWrap sx={{ mt: 0.7, color: footColor || C.muted, fontSize: '0.7rem', fontWeight: 500 }}>{foot}</Typography>
    </Box>
  );
}

export function ChipPrioridad({ prioridad }) {
  const tx = useTx();
  const p = PRIORIDAD[prioridad] || PRIORIDAD.P3;
  return (
    <Box component="span" sx={{ px: 0.75, py: 0.1, borderRadius: 1, bgcolor: p.bg, color: p.color, fontSize: '0.64rem', fontWeight: 700 }}>
      {tx(p.label, p.en)}
    </Box>
  );
}

export function Avatar({ nombre, color, size = 28 }) {
  return (
    <Box sx={{ width: size, height: size, flexShrink: 0, borderRadius: '50%', bgcolor: color[0], color: color[1], display: 'grid', placeItems: 'center', fontSize: '0.66rem', fontWeight: 700 }}>
      {iniciales(nombre)}
    </Box>
  );
}

// Contador "hace X s" aislado para no re-renderizar toda la página
export const HaceCuanto = memo(function HaceCuanto({ desde }) {
  const tx = useTx();
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => { if (!document.hidden) setAhora(Date.now()); }, 5000);
    return () => clearInterval(id);
  }, []);
  if (!desde) return tx('cargando…', 'loading…');
  const s = Math.max(0, Math.round((ahora - desde) / 1000));
  const tiempo = s < 60 ? `${s} s` : `${Math.floor(s / 60)} min`;
  return tx(`hace ${tiempo}`, `${tiempo} ago`);
});
