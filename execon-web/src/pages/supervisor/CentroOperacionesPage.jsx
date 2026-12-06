import {
  CloseOutlined,
  DownloadOutlined,
  CheckCircleOutlined,
  ErrorOutlineOutlined,
  PersonOffOutlined,
  RefreshOutlined,
  ReportProblemOutlined,
  SearchOutlined,
  TimerOutlined,
} from '@mui/icons-material';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Drawer,
  IconButton,
  InputBase,
  MenuItem,
  Select,
  Snackbar,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import { lazy, memo, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import api from '../../api/client';
import usePolling from '../../hooks/usePolling';
import DashboardLayout from '../../layouts/DashboardLayout';

// Las gráficas históricas (ECharts + DataGrid) solo se descargan si se abre Tendencias.
const TendenciasPanel = lazy(() => import('../DashboardPage'));

/* ===================== Paleta Execon ===================== */
const C = {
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
const MONO = '"JetBrains Mono", ui-monospace, "Cascadia Mono", Consolas, monospace';

const cardSx = {
  bgcolor: '#FFFFFF',
  border: `1px solid ${C.border}`,
  borderRadius: '12px',
  boxShadow: '0 1px 3px rgba(15,23,42,.05)',
};

// Estatus del día (registros_jornada) en el orden de la barra apilada
const ESTATUS = {
  campo: { label: 'En campo', color: '#0E9F6E', bg: '#E7F7EF' },
  mesa: { label: 'En mesa', color: C.blue, bg: '#E8F1FB' },
  proyecto: { label: 'En proyecto', color: C.purple, bg: '#EFECFA' },
  comida: { label: 'En comida', color: C.orangeDark, bg: '#FDF3E3' },
  sin_reportar: { label: 'Sin reportar', color: C.red, bg: '#FDECEC' },
  terminada: { label: 'Jornada terminada', color: C.faint, bg: C.track },
  vacaciones: { label: 'Vacaciones', color: C.muted, bg: C.track },
};
const ORDEN_ESTATUS = Object.keys(ESTATUS);

const PRIORIDAD = {
  P1: { label: 'Crítica', color: C.red, bg: '#FDECEC' },
  P2: { label: 'Alta', color: C.orangeDark, bg: '#FDF3E3' },
  P3: { label: 'Media', color: C.blue, bg: '#E8F1FB' },
  P4: { label: 'Baja', color: C.muted, bg: C.track },
  P5: { label: 'Baja', color: C.muted, bg: C.track },
};

const AVATAR_COLORES = [
  ['#DBEAFE', '#1D4ED8'], ['#E0F2FE', '#0369A1'], ['#DCFCE7', '#15803D'], ['#EDE9FE', '#6D28D9'],
  ['#FCE7F3', '#BE185D'], ['#FFEDD5', '#C2410C'], ['#CCFBF1', '#0F766E'], ['#E0E7FF', '#4338CA'],
];

// Umbrales de las alertas
const MIN_CRITICO_SIN_ASIGNAR = 15;
const MIN_SIN_REPORTAR = 120;
const MIN_EN_ATENCION_LARGO = 240;

/* ===================== Utilidades ===================== */
function iniciales(nombre = '') {
  const base = nombre.includes('@') ? nombre.split('@')[0].replace(/[._-]+/g, ' ') : nombre;
  return base.split(' ').filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || '?';
}

function duracion(min) {
  if (min == null) return '—';
  const m = Math.max(0, Math.round(min));
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

function minutosTexto(min) {
  if (min == null) return '—';
  const m = Math.max(0, Math.round(min));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
}

const pct = (a, b) => (b > 0 ? Math.round((a / b) * 100) : 0);

async function consultarHoy({ plaza, turno }) {
  const params = {};
  if (plaza) params.plaza = plaza;
  if (turno) params.turno = turno;
  const res = await api.get('/centro/hoy', { params });
  return res.data?.data;
}

/* ===================== Alertas (cálculo puro) ===================== */
function calcularAlertas(datos) {
  const list = [];
  if (!datos) return list;
  datos.cola.forEach((c) => {
    if (['P1', 'P2'].includes(c.prioridad) && !c.ingeniero && c.minutosAbierto >= MIN_CRITICO_SIN_ASIGNAR) {
      list.push({ key: `c${c.id}`, icon: ReportProblemOutlined, color: C.redText, bg: '#FDECEC', texto: `${c.folio} ${PRIORIDAD[c.prioridad].label.toLowerCase()} sin asignar · ${minutosTexto(c.minutosAbierto)}` });
    }
    if (c.ingeniero && c.atendiendo && c.minutosAbierto >= MIN_EN_ATENCION_LARGO) {
      list.push({ key: `l${c.id}`, icon: TimerOutlined, color: '#B45309', bg: '#FDF3E3', texto: `${c.folio} lleva ${minutosTexto(c.minutosAbierto)} abierto (${c.ingeniero})` });
    }
  });
  datos.ingenieros.forEach((r) => {
    if (r.estatus === 'sin_reportar' && r.minutosSinReportar >= MIN_SIN_REPORTAR) {
      list.push({ key: `s${r.id}`, icon: PersonOffOutlined, color: C.redText, bg: '#FDECEC', texto: `${r.nombre} sin reportar · ${minutosTexto(r.minutosSinReportar)} de su turno` });
    }
  });
  return list;
}

/* ===================== Piezas pequeñas ===================== */
const Etiqueta = ({ children, color = C.muted }) => (
  <Typography noWrap sx={{ color, fontSize: '0.64rem', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase' }}>
    {children}
  </Typography>
);

const Titulo = ({ children, sub }) => (
  <Box sx={{ minWidth: 0 }}>
    <Typography noWrap sx={{ fontSize: '0.9rem', fontWeight: 700, color: C.text, lineHeight: 1.3 }}>{children}</Typography>
    {sub && <Typography noWrap sx={{ fontSize: '0.7rem', color: C.muted }}>{sub}</Typography>}
  </Box>
);

// Mini gráfica de línea en SVG (sin librerías). Los valores null no se dibujan.
function Sparkline({ serie, color, titulo }) {
  const W = 84;
  const H = 34;
  const puntos = (serie || []).map((v, i) => [i, v]).filter(([, v]) => v != null);
  if (puntos.length < 2) {
    return (
      <Tooltip title={titulo ? `${titulo}: aún sin historial suficiente` : ''}>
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

function Kpi({ label, value, extra, color, serie, serieTitulo, foot, footColor }) {
  return (
    <Box sx={{ ...cardSx, px: 1.75, py: 1.4, minWidth: 0 }}>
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
          <Sparkline serie={serie} color={color} titulo={serieTitulo} />
        </Box>
      </Stack>
      <Typography noWrap sx={{ mt: 0.7, color: footColor || C.muted, fontSize: '0.7rem', fontWeight: 500 }}>{foot}</Typography>
    </Box>
  );
}

function ChipEstatus({ estatus }) {
  const s = ESTATUS[estatus] || ESTATUS.sin_reportar;
  return (
    <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.6, px: 1, height: 21, borderRadius: 999, bgcolor: s.bg }}>
      <Box sx={{ width: 6, height: 6, borderRadius: '50%', bgcolor: s.color }} />
      <Typography sx={{ fontSize: '0.7rem', fontWeight: 600, color: s.color, whiteSpace: 'nowrap' }}>{s.label}</Typography>
    </Box>
  );
}

function ChipPrioridad({ prioridad }) {
  const p = PRIORIDAD[prioridad] || PRIORIDAD.P3;
  return (
    <Box component="span" sx={{ px: 0.75, py: 0.1, borderRadius: 1, bgcolor: p.bg, color: p.color, fontSize: '0.64rem', fontWeight: 700 }}>
      {p.label}
    </Box>
  );
}

function Avatar({ nombre, color, size = 28 }) {
  return (
    <Box sx={{ width: size, height: size, flexShrink: 0, borderRadius: '50%', bgcolor: color[0], color: color[1], display: 'grid', placeItems: 'center', fontSize: '0.66rem', fontWeight: 700 }}>
      {iniciales(nombre)}
    </Box>
  );
}

// Contador "hace X s" aislado para no re-renderizar toda la página
const HaceCuanto = memo(function HaceCuanto({ desde }) {
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => { if (!document.hidden) setAhora(Date.now()); }, 5000);
    return () => clearInterval(id);
  }, []);
  if (!desde) return 'cargando…';
  const s = Math.max(0, Math.round((ahora - desde) / 1000));
  return s < 60 ? `hace ${s} s` : `hace ${Math.floor(s / 60)} min`;
});

/* ===================== Tarjeta En vivo (como en Horas de jornada) ===================== */
function LiveCard({ actualizado, alertas, onRefresh, onExport, refrescando }) {
  const primera = alertas[0];
  const btnSx = { flex: 1, minWidth: 0, height: 28, px: 1, fontWeight: 600, fontSize: '0.74rem', whiteSpace: 'nowrap', '& .MuiButton-startIcon': { mr: 0.5 } };
  return (
    <Box sx={{ ...cardSx, px: 1.5, py: 1.25, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 0.75 }}>
      <Stack direction="row" spacing={0.8} sx={{ alignItems: 'center' }}>
        <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: C.green, boxShadow: '0 0 0 3px #DCF5E6', flexShrink: 0 }} />
        <Etiqueta color={C.greenText}>En vivo</Etiqueta>
        <Typography noWrap sx={{ fontSize: '0.7rem', color: C.muted }}>
          · cada 30 s · <Box component="span" sx={{ fontFamily: MONO }}><HaceCuanto desde={actualizado} /></Box>
        </Typography>
      </Stack>

      {/* Alertas dentro de la tarjeta */}
      <Tooltip
        placement="bottom-start"
        title={alertas.length > 1 ? <Box>{alertas.map((a) => <div key={a.key}>{a.texto}</div>)}</Box> : ''}
      >
        <Stack
          direction="row" spacing={0.6}
          sx={{ alignItems: 'center', px: 1, height: 26, borderRadius: 1.5, bgcolor: primera ? primera.bg : '#E9F9F1', minWidth: 0 }}
        >
          {primera ? <primera.icon sx={{ fontSize: 14, color: primera.color, flexShrink: 0 }} /> : <CheckCircleOutlined sx={{ fontSize: 14, color: C.greenText }} />}
          <Typography noWrap sx={{ fontSize: '0.7rem', fontWeight: 600, color: primera ? primera.color : C.greenText, flex: 1, minWidth: 0 }}>
            {primera ? primera.texto : 'Sin alertas en este momento'}
          </Typography>
          {alertas.length > 1 && (
            <Typography sx={{ fontSize: '0.66rem', fontWeight: 700, color: primera.color, flexShrink: 0 }}>+{alertas.length - 1}</Typography>
          )}
        </Stack>
      </Tooltip>

      <Stack direction="row" spacing={0.75}>
        <Button
          size="small" variant="outlined" onClick={onRefresh} disabled={refrescando}
          startIcon={refrescando ? <CircularProgress size={12} /> : <RefreshOutlined sx={{ fontSize: 15 }} />}
          sx={{ ...btnSx, borderColor: C.border, color: C.navy }}
        >
          Actualizar
        </Button>
        <Button
          size="small" variant="contained" disableElevation onClick={onExport}
          startIcon={<DownloadOutlined sx={{ fontSize: 15 }} />}
          sx={{ ...btnSx, bgcolor: C.navy, '&:hover': { bgcolor: '#002642' } }}
        >
          Exportar CSV
        </Button>
      </Stack>
    </Box>
  );
}

/* ===================== Secciones ===================== */
const selectSx = { height: 30, fontSize: '0.76rem', bgcolor: '#FFFFFF', minWidth: 118, '& .MuiSelect-select': { py: 0.5 } };

function EstatusIngenieros({ ingenieros, resumen, filtros, plaza, turno, setParam, onSelect }) {
  const [filtro, setFiltro] = useState(null);
  const [busqueda, setBusqueda] = useState('');
  const total = resumen.total || 0;
  const visibles = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return ingenieros.filter((r) => (!filtro || r.estatus === filtro) && (!q || String(r.nombre).toLowerCase().includes(q)));
  }, [ingenieros, filtro, busqueda]);

  const th = { fontSize: '0.62rem', fontWeight: 700, letterSpacing: '0.05em', color: C.muted, textTransform: 'uppercase', whiteSpace: 'nowrap', textAlign: 'left', px: 1.5, py: 0.75, borderBottom: `1px solid ${C.border}`, bgcolor: C.soft, position: 'sticky', top: 0, zIndex: 1 };
  const td = { px: 1.5, py: 0.6, borderBottom: `1px solid ${C.track}`, fontSize: '0.78rem', color: C.text, verticalAlign: 'middle' };

  return (
    <Box sx={{ ...cardSx, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <Box sx={{ px: 2, pt: 1.5, pb: 1 }}>
        <Stack direction="row" useFlexGap sx={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
          <Titulo>Estatus de ingenieros</Titulo>
          <Stack direction="row" useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 0.75 }}>
            <Select size="small" value={plaza} displayEmpty onChange={(e) => setParam('plaza', e.target.value)} sx={selectSx}>
              <MenuItem value="">Plaza: todas</MenuItem>
              {filtros.plazas.map((p) => <MenuItem key={p} value={p}>{p}</MenuItem>)}
            </Select>
            <Select size="small" value={turno} displayEmpty onChange={(e) => setParam('turno', e.target.value)} sx={selectSx}>
              <MenuItem value="">Turno: todos</MenuItem>
              {filtros.turnos.map((t) => <MenuItem key={t.id} value={String(t.id)}>{`${t.nombre} · ${t.horaInicio}–${t.horaFin}`}</MenuItem>)}
            </Select>
            <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', px: 1, height: 30, borderRadius: 2, border: `1px solid ${C.border}`, width: 170 }}>
              <SearchOutlined sx={{ fontSize: 15, color: C.faint }} />
              <InputBase value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar ingeniero" sx={{ fontSize: '0.76rem', flex: 1 }} />
            </Stack>
          </Stack>
        </Stack>

        {/* Barra apilada con la distribución actual */}
        <Box sx={{ display: 'flex', gap: '2px', height: 7, borderRadius: 4, overflow: 'hidden', bgcolor: C.track, mt: 1.25 }}>
          {total > 0 && ORDEN_ESTATUS.map((k) => (resumen[k] > 0 ? (
            <Box key={k} sx={{ width: `${(resumen[k] / total) * 100}%`, bgcolor: ESTATUS[k].color }} />
          ) : null))}
        </Box>

        {/* Leyenda: también filtra la tabla */}
        <Stack direction="row" useFlexGap sx={{ flexWrap: 'wrap', gap: 0.25, mt: 0.75 }}>
          {ORDEN_ESTATUS.map((k) => {
            const activo = filtro === k;
            return (
              <Box
                key={k}
                component="button"
                type="button"
                onClick={() => setFiltro(activo ? null : k)}
                sx={{
                  display: 'inline-flex', alignItems: 'center', gap: 0.5, px: 0.8, py: 0.25, border: `1px solid ${activo ? ESTATUS[k].color : 'transparent'}`,
                  borderRadius: 999, bgcolor: activo ? ESTATUS[k].bg : 'transparent', cursor: 'pointer', font: 'inherit',
                }}
              >
                <Box sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: ESTATUS[k].color }} />
                <Typography component="span" sx={{ fontSize: '0.7rem', color: C.secondary }}>{ESTATUS[k].label}</Typography>
                <Typography component="span" sx={{ fontSize: '0.7rem', fontWeight: 700, color: C.text }}>{resumen[k] || 0}</Typography>
              </Box>
            );
          })}
        </Stack>
      </Box>

      <Box sx={{ overflow: 'auto', flex: 1, minHeight: 0, maxHeight: { xs: 420, lg: 'none' } }}>
        <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse', minWidth: 620 }}>
          <thead>
            <tr>
              <Box component="th" sx={th}>Ingeniero</Box>
              <Box component="th" sx={th}>Estado</Box>
              <Box component="th" sx={th}>Actividad actual</Box>
              <Box component="th" sx={th}>Tiempo</Box>
              <Box component="th" sx={th}>Tareas del día</Box>
            </tr>
          </thead>
          <tbody>
            {visibles.map((r) => {
              const tareas = r.finalizadosHoy + r.abiertos;
              const alerta = r.estatus === 'sin_reportar' && r.minutosSinReportar >= MIN_SIN_REPORTAR;
              return (
                <Box component="tr" key={r.id} onClick={() => onSelect(r)} sx={{ cursor: 'pointer', '&:hover': { bgcolor: C.soft } }}>
                  <Box component="td" sx={td}>
                    <Stack direction="row" spacing={1} sx={{ alignItems: 'center', minWidth: 0 }}>
                      <Avatar nombre={r.nombre} color={r.color} />
                      <Box sx={{ minWidth: 0 }}>
                        <Typography noWrap sx={{ fontSize: '0.8rem', fontWeight: 600, lineHeight: 1.25 }}>{r.nombre}</Typography>
                        <Typography noWrap sx={{ fontSize: '0.68rem', color: C.muted, lineHeight: 1.25 }}>
                          {r.turno ? `${r.turno} · ${r.turnoInicio}–${r.turnoFin}` : 'Sin turno asignado'}
                        </Typography>
                      </Box>
                    </Stack>
                  </Box>
                  <Box component="td" sx={td}><ChipEstatus estatus={r.estatus} /></Box>
                  <Box component="td" sx={{ ...td, maxWidth: { xs: 180, xl: 320 } }}>
                    <Typography noWrap sx={{ fontSize: '0.76rem', color: C.secondary }}>
                      {r.incidenteFolio
                        ? `${r.incidenteFolio} · ${r.incidenteResumen}${r.incidenteSitio ? ` · ${r.incidenteSitio}` : ''}`
                        : r.estatus === 'terminada' ? `Salió ${r.salida || ''}`.trim()
                          : r.actividad || (r.estatus === 'sin_reportar' ? 'Sin registro hoy' : '—')}
                    </Typography>
                  </Box>
                  <Box component="td" sx={{ ...td, fontFamily: MONO, fontSize: '0.76rem', color: alerta ? C.red : C.text, fontWeight: alerta ? 700 : 500 }}>
                    {r.estatus === 'sin_reportar' ? duracion(r.minutosSinReportar) : duracion(r.minutosEnEstatus)}
                  </Box>
                  <Box component="td" sx={td}>
                    {tareas > 0 ? (
                      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                        <Box sx={{ width: 60, height: 5, borderRadius: 3, bgcolor: C.track, overflow: 'hidden' }}>
                          <Box sx={{ width: `${pct(r.finalizadosHoy, tareas)}%`, height: '100%', bgcolor: r.finalizadosHoy === tareas ? C.green : C.blue }} />
                        </Box>
                        <Typography sx={{ fontSize: '0.74rem', color: C.secondary, fontFamily: MONO }}>{r.finalizadosHoy}/{tareas}</Typography>
                      </Stack>
                    ) : (
                      <Typography noWrap sx={{ fontSize: '0.72rem', color: C.faint }}>Sin asignaciones</Typography>
                    )}
                  </Box>
                </Box>
              );
            })}
            {!visibles.length && (
              <tr>
                <Box component="td" colSpan={5} sx={{ ...td, textAlign: 'center', color: C.muted, py: 4 }}>
                  {ingenieros.length ? 'Ningún ingeniero coincide con el filtro.' : 'No hay ingenieros ISM/MESA activos.'}
                </Box>
              </tr>
            )}
          </tbody>
        </Box>
      </Box>
    </Box>
  );
}

function ColaIncidentes({ cola }) {
  return (
    <Box sx={{ ...cardSx, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <Stack direction="row" spacing={1} sx={{ px: 2, pt: 1.5, pb: 1, justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <Titulo sub="Por prioridad y tiempo abierto">Cola de incidentes y onsites</Titulo>
        <Box sx={{ px: 1, py: 0.25, borderRadius: 999, bgcolor: cola.length ? '#FDECEC' : C.track, color: cola.length ? C.redText : C.muted, fontSize: '0.7rem', fontWeight: 700, whiteSpace: 'nowrap' }}>
          {cola.length} abiertos
        </Box>
      </Stack>
      <Box sx={{ overflow: 'auto', flex: 1, minHeight: 0, maxHeight: { xs: 420, lg: 'none' }, px: 1.25, pb: 1.25, display: 'flex', flexDirection: 'column', gap: 0.75 }}>
        {cola.map((c) => {
          const p = PRIORIDAD[c.prioridad] || PRIORIDAD.P3;
          const sinAsignar = !c.ingeniero;
          const urgente = c.prioridad === 'P1' && sinAsignar;
          return (
            <Box key={c.id} sx={{ flexShrink: 0, borderLeft: `3px solid ${p.color}`, borderRadius: '6px', px: 1.1, py: 0.75, bgcolor: urgente ? '#FEF2F2' : C.soft }}>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
                <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', minWidth: 0 }}>
                  <Typography noWrap sx={{ fontFamily: MONO, fontSize: '0.7rem', color: C.blue, fontWeight: 600 }}>{c.folio}</Typography>
                  <ChipPrioridad prioridad={c.prioridad} />
                </Stack>
                <Typography sx={{ fontFamily: MONO, fontSize: '0.7rem', color: urgente ? C.red : C.secondary, fontWeight: 600 }}>{duracion(c.minutosAbierto)}</Typography>
              </Stack>
              <Typography noWrap sx={{ fontSize: '0.78rem', fontWeight: 600, color: C.text, mt: 0.25 }}>{c.resumen}</Typography>
              <Stack direction="row" spacing={1} sx={{ justifyContent: 'space-between' }}>
                <Typography noWrap sx={{ fontSize: '0.68rem', color: C.muted }}>{[c.sitio, c.plaza].filter(Boolean).join(' · ') || 'Sin ubicación'}</Typography>
                <Typography noWrap sx={{ fontSize: '0.68rem', fontWeight: 600, color: sinAsignar ? C.red : C.secondary }}>
                  {sinAsignar ? 'Sin asignar' : `${c.ingeniero}${c.atendiendo ? '' : ' · por iniciar'}`}
                </Typography>
              </Stack>
            </Box>
          );
        })}
        {!cola.length && (
          <Typography sx={{ fontSize: '0.78rem', color: C.muted, textAlign: 'center', py: 4 }}>No hay incidentes ni onsites abiertos.</Typography>
        )}
      </Box>
    </Box>
  );
}

const panelSx = { ...cardSx, px: 2, py: 1.5, minWidth: 0 };

function DisponibilidadPorHora({ horas, horaActual }) {
  const max = Math.max(1, ...horas.map((h) => Math.max(h.registrado || 0, h.planeado || 0)));
  const alto = 92;
  return (
    <Box sx={panelSx}>
      <Stack direction="row" useFlexGap sx={{ justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 1 }}>
        <Titulo sub="Ingenieros trabajando (sin comida) · hoy">Disponibilidad por hora</Titulo>
        <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center' }}>
          {[['Registrado', C.blue], ['Ahora', C.brandGreen], ['Planeado por turno', C.navy]].map(([l, c], i) => (
            <Stack key={l} direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
              <Box sx={i === 2 ? { width: 10, height: 2, bgcolor: c, opacity: 0.55 } : { width: 8, height: 8, borderRadius: '2px', bgcolor: c }} />
              <Typography sx={{ fontSize: '0.68rem', color: C.secondary }}>{l}</Typography>
            </Stack>
          ))}
        </Stack>
      </Stack>
      <Box sx={{ display: 'grid', gridTemplateColumns: `repeat(${horas.length}, minmax(0, 1fr))`, gap: '5px', alignItems: 'end', height: alto + 16, mt: 1.25 }}>
        {horas.map((h) => {
          const futura = h.registrado == null;
          const valor = futura ? h.planeado : h.registrado;
          const color = futura ? '#DCE3EC' : h.h === horaActual ? C.brandGreen : C.blue;
          return (
            <Box key={h.h} title={`${String(h.h).padStart(2, '0')}:00 · registrado ${h.registrado ?? '—'} · planeado ${h.planeado}`} sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', height: '100%' }}>
              <Box sx={{ position: 'relative', width: '100%', maxWidth: 24, height: alto, display: 'flex', alignItems: 'flex-end' }}>
                <Box sx={{ width: '100%', height: `${(valor / max) * alto}px`, minHeight: valor ? 2 : 0, bgcolor: color, borderRadius: '3px 3px 0 0' }} />
                {!futura && h.planeado > 0 && (
                  <Box sx={{ position: 'absolute', left: -2, right: -2, bottom: `${(h.planeado / max) * alto}px`, height: 2, bgcolor: C.navy, opacity: 0.55 }} />
                )}
              </Box>
              <Typography sx={{ fontSize: '0.6rem', mt: 0.25, color: h.h === horaActual ? C.text : C.faint, fontWeight: h.h === horaActual ? 700 : 500 }}>{String(h.h).padStart(2, '0')}h</Typography>
            </Box>
          );
        })}
      </Box>
    </Box>
  );
}

function OnsitesDelDia({ inc }) {
  const filas = [
    ['Pendientes', inc.pendientes, C.orange],
    ['Asignados, por iniciar', inc.asignados, C.blue],
    ['En atención', inc.enAtencion, C.purple],
    ['Finalizados hoy', inc.finalizadosHoy, C.green],
  ];
  const max = Math.max(1, ...filas.map((f) => f[1]));
  return (
    <Box sx={panelSx}>
      <Stack direction="row" spacing={1} sx={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <Titulo sub={`Respuesta promedio hoy: ${minutosTexto(inc.respuestaHoy)}`}>Incidentes y onsites</Titulo>
        <Box sx={{ px: 1, py: 0.25, borderRadius: 999, bgcolor: '#E8F1FB', color: C.blue, fontSize: '0.7rem', fontWeight: 700, whiteSpace: 'nowrap' }}>
          {inc.creadosHoy} creados hoy
        </Box>
      </Stack>
      <Stack spacing={1.1} sx={{ mt: 1.5 }}>
        {filas.map(([l, v, c]) => (
          <Stack key={l} direction="row" spacing={1.1} sx={{ alignItems: 'center' }}>
            <Box sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: c, flexShrink: 0 }} />
            <Typography noWrap sx={{ fontSize: '0.74rem', color: C.secondary, width: 136, flexShrink: 0 }}>{l}</Typography>
            <Box sx={{ flex: 1, height: 6, borderRadius: 3, bgcolor: C.track, overflow: 'hidden' }}>
              <Box sx={{ width: `${(v / max) * 100}%`, height: '100%', bgcolor: c }} />
            </Box>
            <Typography sx={{ fontSize: '0.8rem', fontWeight: 700, color: C.text, width: 22, textAlign: 'right' }}>{v}</Typography>
          </Stack>
        ))}
      </Stack>
    </Box>
  );
}

function Cumplimiento({ inc }) {
  const completadas = inc.finalizadosHoy;
  const enCurso = inc.enAtencion;
  const pendientes = inc.pendientes + inc.asignados;
  const total = completadas + enCurso + pendientes;
  const porcentaje = pct(completadas, total);
  const r = 38;
  const circ = 2 * Math.PI * r;
  let acumulado = 0;
  const segmentos = [[completadas, C.green], [enCurso, C.blue], [pendientes, '#CBD5E1']].filter(([v]) => v > 0);

  return (
    <Box sx={panelSx}>
      <Titulo sub={`Finalizados hoy contra el trabajo abierto · ${total} en total`}>Cumplimiento del día</Titulo>
      <Stack direction="row" spacing={2.25} sx={{ alignItems: 'center', mt: 1.25 }}>
        <Box sx={{ position: 'relative', width: 96, height: 96, flexShrink: 0 }}>
          <svg width="96" height="96" viewBox="0 0 96 96" aria-hidden="true">
            <circle cx="48" cy="48" r={r} fill="none" stroke={C.track} strokeWidth="10" />
            {total > 0 && segmentos.map(([v, c]) => {
              const largo = (v / total) * circ;
              const el = (
                <circle key={c} cx="48" cy="48" r={r} fill="none" stroke={c} strokeWidth="10"
                  strokeDasharray={`${largo} ${circ - largo}`} strokeDashoffset={-acumulado} transform="rotate(-90 48 48)" />
              );
              acumulado += largo;
              return el;
            })}
          </svg>
          <Box sx={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}>
            <Typography sx={{ fontSize: '1.25rem', fontWeight: 800, color: C.text }}>{porcentaje}%</Typography>
          </Box>
        </Box>
        <Stack spacing={0.8} sx={{ minWidth: 0 }}>
          {[['Completadas', completadas, C.green], ['En atención', enCurso, C.blue], ['Pendientes', pendientes, '#CBD5E1']].map(([l, v, c]) => (
            <Stack key={l} direction="row" spacing={0.9} sx={{ alignItems: 'center' }}>
              <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: c }} />
              <Typography sx={{ fontSize: '0.76rem', color: C.secondary }}>{l}</Typography>
              <Typography sx={{ fontSize: '0.78rem', fontWeight: 700, color: C.text }}>{v}</Typography>
            </Stack>
          ))}
        </Stack>
      </Stack>
    </Box>
  );
}

function DetalleIngeniero({ ingeniero, onClose }) {
  const r = ingeniero;
  const fila = (l, v) => (
    <Stack direction="row" sx={{ justifyContent: 'space-between', py: 0.9, borderBottom: `1px solid ${C.track}` }}>
      <Typography sx={{ fontSize: '0.8rem', color: C.muted }}>{l}</Typography>
      <Typography sx={{ fontSize: '0.8rem', fontWeight: 600, color: C.text, textAlign: 'right' }}>{v}</Typography>
    </Stack>
  );
  return (
    <Drawer anchor="right" open={Boolean(r)} onClose={onClose} slotProps={{ paper: { sx: { width: { xs: '100%', sm: 380 }, p: 2.5 } } }}>
      {r && (
        <>
          <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
            <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center' }}>
              <Avatar nombre={r.nombre} color={r.color} size={34} />
              <Box>
                <Typography sx={{ fontSize: '1rem', fontWeight: 700, color: C.text }}>{r.nombre}</Typography>
                <Typography sx={{ fontSize: '0.74rem', color: C.muted }}>{r.turno ? `${r.turno} · ${r.turnoInicio}–${r.turnoFin}` : 'Sin turno asignado'}</Typography>
              </Box>
            </Stack>
            <IconButton size="small" onClick={onClose} aria-label="Cerrar"><CloseOutlined fontSize="small" /></IconButton>
          </Stack>
          <ChipEstatus estatus={r.estatus} />
          <Box sx={{ mt: 2 }}>
            {fila('Actividad', r.actividad || '—')}
            {fila('Tiempo en el estatus', r.minutosEnEstatus != null ? minutosTexto(r.minutosEnEstatus) : '—')}
            {fila('Entrada', r.entrada || 'Sin registro')}
            {fila('Comida', r.inicioComida ? `${r.inicioComida} – ${r.finComida || 'en curso'}` : '—')}
            {fila('Salida', r.salida || (r.entrada ? 'Jornada abierta' : '—'))}
            {fila('Incidentes abiertos', r.abiertos)}
            {fila('Finalizados hoy', r.finalizadosHoy)}
          </Box>
          {r.incidenteFolio && (
            <Box sx={{ mt: 2, p: 1.5, borderRadius: 2, bgcolor: C.soft }}>
              <Etiqueta>Atendiendo</Etiqueta>
              <Typography sx={{ fontFamily: MONO, fontSize: '0.76rem', color: C.blue, mt: 0.5 }}>{r.incidenteFolio}</Typography>
              <Typography sx={{ fontSize: '0.82rem', fontWeight: 600, color: C.text }}>{r.incidenteResumen}</Typography>
              {r.incidenteSitio && <Typography sx={{ fontSize: '0.74rem', color: C.muted }}>{r.incidenteSitio}</Typography>}
            </Box>
          )}
        </>
      )}
    </Drawer>
  );
}

/* ===================== Vista "Hoy" ===================== */
function VistaHoy({ datos, alertas, actualizado, plaza, turno, setParam, onRefresh, refrescando, onExport }) {
  const [seleccionado, setSeleccionado] = useState(null);

  const { resumen, incidentes: inc, comparacion } = datos;
  const ingenieros = useMemo(
    () => datos.ingenieros.map((r, i) => ({ ...r, color: AVATAR_COLORES[i % AVATAR_COLORES.length] })),
    [datos.ingenieros],
  );
  const sinReportarLargo = ingenieros.filter((r) => r.estatus === 'sin_reportar' && r.minutosSinReportar >= MIN_SIN_REPORTAR).length;
  const difEntradas = comparacion.entradasHoy - comparacion.entradasAyer;

  // Series reales para las mini gráficas
  const semana = datos.series?.semana || [];
  const porHora = datos.series?.porHora;
  const serieActivos = datos.disponibilidad.filter((h) => h.registrado != null).map((h) => h.registrado);
  const serieCampo = porHora ? porHora.map((h) => h.campo) : null;
  const serieMesa = porHora ? porHora.map((h) => h.mesa) : null;
  const serieSinReportar = semana.map((d) => d.sinReportar);
  const serieCreados = semana.map((d) => d.creados);
  const serieRespuesta = semana.map((d) => d.respuesta);

  return (
    <>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', md: 'repeat(4, minmax(0, 1fr))', lg: 'repeat(6, minmax(0, 1fr)) minmax(0, 1.7fr)' }, gap: 1.25, flexShrink: 0 }}>
        <Kpi
          label="Activos" value={resumen.activos} extra={`/ ${resumen.plantilla}`} color={C.navy}
          serie={serieActivos} serieTitulo="Trabajando por hora · hoy"
          foot={`${difEntradas >= 0 ? '+' : '−'}${Math.abs(difEntradas)} entradas vs ayer`}
          footColor={difEntradas >= 0 ? C.greenText : C.redText}
        />
        <Kpi
          label="En campo" value={resumen.campo} color={ESTATUS.campo.color}
          serie={serieCampo} serieTitulo="En campo por hora · hoy"
          foot={`${pct(resumen.campo, resumen.activos)} % de activos`}
        />
        <Kpi
          label="En mesa" value={resumen.mesa} color={ESTATUS.mesa.color}
          serie={serieMesa} serieTitulo="En mesa por hora · hoy"
          foot={`${pct(resumen.mesa, resumen.activos)} % de activos`}
        />
        <Kpi
          label="Sin reportar" value={resumen.sin_reportar} color={C.red}
          serie={serieSinReportar} serieTitulo="Sin registro de entrada por día · últimos 7 días"
          foot={sinReportarLargo ? `${sinReportarLargo} con más de 2 h` : `${resumen.terminada} cerraron jornada`}
          footColor={sinReportarLargo ? C.redText : C.muted}
        />
        <Kpi
          label="Incidentes" value={inc.abiertos} color={C.orangeDark}
          serie={serieCreados} serieTitulo="Incidentes creados por día · últimos 7 días"
          foot={inc.criticos ? `${inc.criticos} críticos/altos abiertos` : 'Sin críticos abiertos'}
          footColor={inc.criticos ? C.redText : C.muted}
        />
        <Kpi
          label="Respuesta prom." value={inc.respuestaHoy != null ? inc.respuestaHoy : '—'} extra={inc.respuestaHoy != null ? 'min' : null} color={C.brandGreen}
          serie={serieRespuesta} serieTitulo="Respuesta promedio (min) por día · últimos 7 días"
          foot={inc.respuestaAyer != null ? `Ayer: ${inc.respuestaAyer} min` : 'De creado a atención'}
        />
        <LiveCard actualizado={actualizado} alertas={alertas} onRefresh={onRefresh} onExport={onExport} refrescando={refrescando} />
      </Box>

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1fr) 330px' }, gap: 1.5, flex: { lg: 1 }, minHeight: { lg: 0 } }}>
        <EstatusIngenieros
          ingenieros={ingenieros} resumen={resumen} filtros={datos.filtros}
          plaza={plaza} turno={turno} setParam={setParam}
          onSelect={setSeleccionado}
        />
        <ColaIncidentes cola={datos.cola} />
      </Box>

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1.5fr) minmax(0, 1fr) minmax(0, 1fr)' }, gap: 1.5, flexShrink: 0 }}>
        <DisponibilidadPorHora horas={datos.disponibilidad} horaActual={datos.horaActual} />
        <OnsitesDelDia inc={inc} />
        <Cumplimiento inc={inc} />
      </Box>

      <DetalleIngeniero ingeniero={seleccionado} onClose={() => setSeleccionado(null)} />
    </>
  );
}

/* ===================== Página ===================== */
function CentroOperacionesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const vista = searchParams.get('vista') === 'tendencias' ? 'tendencias' : 'hoy';
  const plaza = searchParams.get('plaza') || '';
  const turno = searchParams.get('turno') || '';

  const [datos, setDatos] = useState(null);
  const [alertas, setAlertas] = useState([]);
  const [aviso, setAviso] = useState(null);
  const [error, setError] = useState('');
  const [cargando, setCargando] = useState(true);
  const [refrescando, setRefrescando] = useState(false);
  const [actualizado, setActualizado] = useState(null);
  const vistas = useRef(null);

  const setParam = useCallback((clave, valor) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (valor) next.set(clave, valor); else next.delete(clave);
      return next;
    }, { replace: true });
  }, [setSearchParams]);

  const aplicar = useCallback((data) => {
    const lista = calcularAlertas(data);
    // Aviso emergente de 2 s solo para alertas nuevas (no en la primera carga)
    if (vistas.current) {
      const nueva = lista.find((a) => !vistas.current.has(a.key));
      if (nueva) setAviso(nueva);
    }
    vistas.current = new Set(lista.map((a) => a.key));
    setDatos(data);
    setAlertas(lista);
    setActualizado(Date.now());
    setError('');
    setCargando(false);
    setRefrescando(false);
  }, []);

  const fallo = useCallback((err, silencioso) => {
    setCargando(false);
    setRefrescando(false);
    if (!silencioso) setError(err.response?.data?.message || 'No fue posible cargar el centro de operaciones.');
  }, []);

  const cargar = useCallback((silencioso = false) => (
    consultarHoy({ plaza, turno }).then(aplicar, (err) => fallo(err, silencioso))
  ), [plaza, turno, aplicar, fallo]);

  useEffect(() => {
    if (vista !== 'hoy') return undefined;
    let vigente = true;
    consultarHoy({ plaza, turno }).then(
      (data) => { if (vigente) aplicar(data); },
      (err) => { if (vigente) fallo(err, false); },
    );
    return () => { vigente = false; };
  }, [plaza, turno, vista, aplicar, fallo]);

  // Se refresca cada 30 s solo en la vista Hoy y con la pestaña del navegador visible
  usePolling(useCallback(() => { if (vista === 'hoy') cargar(true); }, [cargar, vista]), 30000);

  const exportar = () => {
    if (!datos) return;
    const header = ['Ingeniero', 'Turno', 'Estado', 'Actividad', 'Entrada', 'Salida', 'Minutos en estatus', 'Incidente actual', 'Abiertos', 'Finalizados hoy'];
    const lines = datos.ingenieros.map((r) => [
      r.nombre, r.turno || '', ESTATUS[r.estatus]?.label || r.estatus, r.actividad || '', r.entrada || '', r.salida || '',
      r.minutosEnEstatus ?? '', r.incidenteFolio ? `${r.incidenteFolio} ${r.incidenteResumen}` : '', r.abiertos, r.finalizadosHoy,
    ]);
    const csv = [header, ...lines].map((l) => l.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `centro_operaciones_${datos.fecha}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const tabSx = (activa) => ({
    px: 0.25, pb: 0.75, mr: 3, border: 0, bgcolor: 'transparent', cursor: 'pointer', font: 'inherit',
    fontSize: '0.84rem', fontWeight: activa ? 700 : 500, color: activa ? C.navy : C.muted,
    borderBottom: `2px solid ${activa ? C.navy : 'transparent'}`,
  });

  const esHoy = vista === 'hoy';

  return (
    <DashboardLayout>
      {/* En pantallas grandes la vista Hoy ocupa exactamente el alto de la ventana (sin scroll de página) */}
      <Box
        sx={{
          display: 'flex', flexDirection: 'column', gap: 1.5,
          height: esHoy ? { lg: 'calc(100vh - 32px)' } : 'auto',
          minHeight: esHoy ? { lg: 620 } : 0,
        }}
      >
        <Box sx={{ display: 'flex', borderBottom: `1px solid ${C.border}`, flexShrink: 0 }}>
          <Box component="button" type="button" onClick={() => setParam('vista', '')} sx={tabSx(esHoy)}>Hoy</Box>
          <Box component="button" type="button" onClick={() => setParam('vista', 'tendencias')} sx={tabSx(!esHoy)}>Tendencias</Box>
        </Box>

        {esHoy ? (
          <>
            {error && (
              <Alert severity="error" icon={<ErrorOutlineOutlined />} sx={{ borderRadius: 2, flexShrink: 0 }}
                action={<Button color="inherit" size="small" onClick={() => cargar()}>Reintentar</Button>}>
                {error}
              </Alert>
            )}
            {cargando && !datos ? (
              <Box sx={{ display: 'grid', placeItems: 'center', py: 10 }}><CircularProgress size={28} /></Box>
            ) : datos ? (
              <VistaHoy
                datos={datos} alertas={alertas} actualizado={actualizado}
                plaza={plaza} turno={turno} setParam={setParam}
                onRefresh={() => { setRefrescando(true); cargar(); }} refrescando={refrescando}
                onExport={exportar}
              />
            ) : null}
          </>
        ) : (
          <Suspense fallback={<Box sx={{ display: 'grid', placeItems: 'center', py: 10 }}><CircularProgress size={28} /></Box>}>
            <TendenciasPanel embedded />
          </Suspense>
        )}
      </Box>

      {/* Aviso emergente de 2 s cuando aparece una alerta nueva */}
      <Snackbar
        open={Boolean(aviso)}
        autoHideDuration={2000}
        onClose={() => setAviso(null)}
        anchorOrigin={{ vertical: 'top', horizontal: 'right' }}
      >
        <Alert severity="warning" variant="filled" onClose={() => setAviso(null)} sx={{ fontSize: '0.8rem', alignItems: 'center' }}>
          {aviso?.texto}
        </Alert>
      </Snackbar>
    </DashboardLayout>
  );
}

export default CentroOperacionesPage;
