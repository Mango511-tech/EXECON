import { SearchOutlined } from '@mui/icons-material';
import { Box, Button, InputBase, Stack, Tooltip, Typography } from '@mui/material';
import { memo, useEffect, useId, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import useTx from '../../hooks/useTx';
import { C, PRIORIDAD, cardSx, iniciales, rotuloSx } from './tokens';

export const Etiqueta = ({ children, color = C.muted }) => (
  <Typography noWrap sx={{ ...rotuloSx, color, fontSize: 'var(--x-rotulo, 0.64rem)', letterSpacing: 'var(--x-rotulo-espacio, 0.06em)' }}>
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
  const id = useId();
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

// Pestañas del distribuidor: Vista general | Incidentes
export function PestanasDistribuidor({ actual }) {
  const tx = useTx();
  const navigate = useNavigate();
  const tab = (clave, ruta, texto) => (
    <Box component="button" type="button" onClick={() => clave !== actual && navigate(ruta)}
      sx={{ px: 0.25, pb: 0.75, mr: 3, border: 0, bgcolor: 'transparent', cursor: 'pointer', font: 'inherit', fontSize: '0.84rem',
        fontWeight: clave === actual ? 700 : 500, color: clave === actual ? C.navy : C.muted, borderBottom: `2px solid ${clave === actual ? C.navy : 'transparent'}` }}>
      {texto}
    </Box>
  );
  return (
    <Box sx={{ display: 'flex', borderBottom: `1px solid ${C.border}`, flexShrink: 0 }}>
      {tab('general', '/distribuidor', tx('Vista general', 'Overview'))}
      {tab('incidentes', '/distribuidor/incidentes', tx('Incidentes', 'Incidents'))}
    </Box>
  );
}

// En la tira del administrador (.tira-kpi, index.css) todos usan un color y solo la alerta va en rojo
export function Kpi({ label, value, extra, color: colorBase, serie, serieTitulo, foot, footColor, onClick, activo, ayuda }) {
  const color = `var(--x-kpi, ${colorBase})`;
  return (
    <Box
      className="kpi"
      data-alerta={footColor === C.redText || undefined}
      data-activo={activo || undefined}
      onClick={onClick}
      title={ayuda}
      sx={{
        ...cardSx, px: 1.75, py: 1.4, minWidth: 0,
        ...(onClick && { cursor: 'pointer', '&:hover': { borderColor: color } }),
        ...(activo && { borderColor: color, boxShadow: `0 0 0 1px ${color}` }),
      }}
    >
      <Stack direction="row" spacing={0.9} sx={{ alignItems: 'center' }}>
        <Box className="kpi-marca" sx={{ width: 3, height: 11, borderRadius: 2, bgcolor: color }} />
        <Etiqueta>{label}</Etiqueta>
      </Stack>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-end', justifyContent: 'space-between', mt: 0.8 }}>
        <Stack direction="row" spacing={0.6} sx={{ alignItems: 'baseline', flexShrink: 0 }}>
          <Typography sx={{ color: `var(--x-kpi-valor, ${C.text})`, fontSize: '1.6rem', fontWeight: 800, lineHeight: 1 }}>{value}</Typography>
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
    <Box component="span" sx={{ px: 0.75, py: 0.1, borderRadius: 1, bgcolor: `var(--x-${p.label}-fondo, ${p.bg})`, color: `var(--x-${p.label}-texto, ${p.color})`, fontSize: '0.64rem', fontWeight: 700 }}>
      {tx(p.label, p.en)}
    </Box>
  );
}

export function Avatar({ nombre, color, size = 28 }) {
  return (
    <Box sx={{ width: size, height: size, flexShrink: 0, borderRadius: '50%', bgcolor: `var(--x-avatar-fondo, ${color[0]})`, color: `var(--x-avatar-texto, ${color[1]})`, display: 'grid', placeItems: 'center', fontSize: '0.66rem', fontWeight: 700 }}>
      {iniciales(nombre)}
    </Box>
  );
}

// Pestañas segmentadas. opciones: [[clave, texto, conteo?]]
export function Segmentos({ opciones, valor, onChange }) {
  return (
    <Stack direction="row" sx={{ bgcolor: '#F1F4F8', borderRadius: 2, p: 0.4 }}>
      {opciones.map(([clave, texto, conteo]) => {
        const activo = clave === valor;
        return (
          <Box
            key={clave} component="button" type="button" aria-pressed={activo} onClick={() => onChange(clave)}
            sx={{
              border: 0, cursor: 'pointer', font: 'inherit', px: { xs: 1.1, lg: 0.9, xl: 1.2 }, height: 26, borderRadius: 1.5, whiteSpace: 'nowrap',
              fontSize: '0.74rem', fontWeight: 600, bgcolor: activo ? '#FFFFFF' : 'transparent', color: activo ? C.navy : C.muted,
              boxShadow: activo ? '0 1px 2px rgba(15,23,42,.12)' : 'none',
            }}
          >
            {texto}{conteo == null ? '' : ` ${conteo}`}
          </Box>
        );
      })}
    </Stack>
  );
}

export function Buscador({ valor, onChange, placeholder, ancho = 200 }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, px: 1, height: 30, width: ancho, border: `1px solid ${C.border}`, borderRadius: 1.5, bgcolor: '#FFFFFF' }}>
      <SearchOutlined sx={{ fontSize: 16, color: C.faint }} />
      <InputBase type="search" value={valor} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} sx={{ fontSize: '0.76rem', flex: 1 }} />
    </Box>
  );
}

// Tarjeta de acciones a la derecha de los indicadores: acción principal + exportar
export function AccionesVista({ principal, icono, onPrincipal, deshabilitado, exportar, iconoExportar, onExportar }) {
  const sx = { height: 32, fontSize: '0.76rem', fontWeight: 600, whiteSpace: 'nowrap', textTransform: 'none' };
  return (
    <Box sx={{ ...cardSx, px: 1.5, py: 1.25, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 0.9, justifyContent: 'center' }}>
      <Button size="small" variant="contained" disableElevation disabled={deshabilitado} onClick={onPrincipal} startIcon={icono} sx={{ ...sx, bgcolor: C.navy, '&:hover': { bgcolor: C.navyDark } }}>{principal}</Button>
      <Button size="small" variant="outlined" onClick={onExportar} startIcon={iconoExportar} sx={{ ...sx, borderColor: C.border, color: C.navy }}>{exportar}</Button>
    </Box>
  );
}

// Lista de barras horizontales. filas: [[texto, valor, color]]
export function Barras({ filas, anchoTexto = 110 }) {
  const max = Math.max(1, ...filas.map(([, v]) => v));
  return (
    <Stack spacing={1}>
      {filas.map(([texto, v, color]) => (
        <Stack key={texto} direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <Typography noWrap title={texto} sx={{ width: anchoTexto, flexShrink: 0, fontSize: '0.74rem', color: C.secondary }}>{texto}</Typography>
          <Box sx={{ flex: 1, height: 7, borderRadius: 4, bgcolor: C.track, overflow: 'hidden' }}>
            <Box sx={{ width: `${(v / max) * 100}%`, height: '100%', borderRadius: 4, bgcolor: color }} />
          </Box>
          <Typography sx={{ width: 26, textAlign: 'right', fontSize: '0.78rem', fontWeight: 700, color: v ? C.text : C.faint }}>{v}</Typography>
        </Stack>
      ))}
    </Stack>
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
