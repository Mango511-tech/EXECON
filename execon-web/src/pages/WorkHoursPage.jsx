import {
  AccessTimeOutlined,
  CalendarTodayOutlined,
  ChevronLeft,
  ChevronRight,
  DownloadOutlined,
  ErrorOutlineOutlined,
  LoginOutlined,
  PersonOffOutlined,
  RefreshOutlined,
  SearchOutlined,
  WarningAmberOutlined,
} from '@mui/icons-material';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  IconButton,
  InputBase,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import api from '../api/client';
import useEnVivo from '../hooks/useEnVivo';
import DashboardLayout from '../layouts/DashboardLayout';

/* ===================== Constantes de diseño (paleta Execon) ===================== */
const C = {
  navy: '#003359',
  green: '#16A34A',
  greenText: '#0E9F6E',
  brandGreen: '#8CC63F',
  orange: '#F59E0B',
  orangeDark: '#D97706',
  orangeText: '#B45309',
  blue: '#1D6FB8',
  text: '#0F172A',
  secondary: '#475569',
  muted: '#64748B',
  faint: '#94A3B8',
  border: '#E2E8F0',
  track: '#EEF2F6',
  soft: '#F8FAFC',
};
const MONO = '"JetBrains Mono", ui-monospace, "Cascadia Mono", Consolas, monospace';

const JORNADA_MINUTOS = 9 * 60;
const HORA_META_ENTRADA = 8 * 60; // 08:00
const TOLERANCIA_ENTRADA = 15; // min
const LINEA_INICIO = 7 * 60; // 07:00
const LINEA_FIN = 19 * 60; // 19:00
const LINEA_SPAN = LINEA_FIN - LINEA_INICIO;
const HORAS_EJE = [7, 9, 11, 13, 15, 17];

const ESTADOS = {
  ok: { label: 'Cumplió', bg: '#E9F9F1', fg: C.greenText, bar: C.green },
  no: { label: 'No cumplió', bg: '#FDF3E3', fg: C.orangeText, bar: C.orange },
  cur: { label: 'En curso', bg: '#E8F1FB', fg: C.blue, bar: C.blue },
  none: { label: 'Sin registro', bg: C.track, fg: C.muted, bar: '#CBD5E1' },
};

const AVATAR_COLORES = [
  ['#DBEAFE', '#1D4ED8'], ['#E0F2FE', '#0369A1'], ['#DCFCE7', '#15803D'], ['#EDE9FE', '#6D28D9'],
  ['#FCE7F3', '#BE185D'], ['#FFEDD5', '#C2410C'], ['#CCFBF1', '#0F766E'], ['#E0E7FF', '#4338CA'],
];

const cardSx = {
  bgcolor: '#FFFFFF',
  border: `1px solid ${C.border}`,
  borderRadius: '12px',
  boxShadow: '0 1px 3px rgba(15,23,42,.05)',
};

/* ===================== Utilidades ===================== */
function isoLocal(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
const hoy = () => isoLocal(new Date());

function moverFecha(fecha, dias) {
  const [y, m, d] = fecha.split('-').map(Number);
  return isoLocal(new Date(y, m - 1, d + dias));
}

const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
function fechaLarga(fecha) {
  const [y, m, d] = fecha.split('-').map(Number);
  const dia = DIAS[new Date(y, m - 1, d).getDay()];
  return `${dia} ${d} ${MESES[m - 1]} ${y}`;
}

function aMinutos(hhmm) {
  if (!hhmm) return null;
  const [h, m] = String(hhmm).split(':').map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null;
}

function aHora(min) {
  const m = Math.max(0, Math.round(min));
  return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

function formatMinutes(minutes) {
  const m = Math.max(0, Math.round(Number(minutes) || 0));
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
}

function iniciales(nombre = '') {
  const base = nombre.includes('@') ? nombre.split('@')[0].replace(/[._-]+/g, ' ') : nombre;
  return base.split(' ').filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || '?';
}

function estadoDe(r) {
  if (!r.entrada) return 'none';
  if (r.cumplio) return 'ok';
  return r.enCurso ? 'cur' : 'no';
}

const pctLinea = (min) => Math.min(100, Math.max(0, ((min - LINEA_INICIO) / LINEA_SPAN) * 100));

/* ===================== Piezas de UI ===================== */
function Kpi({ label, value, extra, color, valueColor, progress, barColor, meta, foot, footColor }) {
  return (
    <Box sx={{ ...cardSx, p: 2, minWidth: 0 }}>
      <Stack direction="row" spacing={0.9} sx={{ alignItems: 'center' }}>
        <Box sx={{ width: 3, height: 12, borderRadius: 2, bgcolor: color }} />
        <Typography noWrap sx={{ color: C.muted, fontSize: '0.66rem', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase' }}>
          {label}
        </Typography>
      </Stack>
      <Stack direction="row" spacing={0.75} sx={{ alignItems: 'baseline', mt: 0.9 }}>
        <Typography sx={{ color: valueColor || color, fontSize: '1.85rem', fontWeight: 800, lineHeight: 1 }}>{value}</Typography>
        {extra && <Typography noWrap sx={{ color: C.faint, fontSize: '0.8rem', fontWeight: 600 }}>{extra}</Typography>}
      </Stack>
      <Box sx={{ position: 'relative', mt: 1.6, height: 5, borderRadius: 3, bgcolor: C.track }}>
        <Box sx={{ width: `${Math.min(100, Math.max(0, progress * 100))}%`, height: '100%', borderRadius: 3, bgcolor: barColor || color }} />
        {meta && <Box sx={{ position: 'absolute', right: 0, top: -3, width: 2, height: 11, borderRadius: 1, bgcolor: C.navy }} />}
      </Box>
      <Typography noWrap sx={{ mt: 0.9, color: footColor || C.muted, fontSize: '0.72rem', fontWeight: 500 }}>{foot}</Typography>
    </Box>
  );
}

function LiveCard({ esHoy, ultima, onRefresh, onExport, refreshing }) {
  const btnSx = { flex: 1, minWidth: 0, px: 1, fontWeight: 600, fontSize: '0.76rem', whiteSpace: 'nowrap', '& .MuiButton-startIcon': { mr: 0.5 } };
  return (
    <Box sx={{ ...cardSx, p: 2, minWidth: 0, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 1 }}>
      <Box>
        <Stack direction="row" spacing={0.9} sx={{ alignItems: 'center' }}>
          <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: esHoy ? C.green : C.faint, boxShadow: esHoy ? '0 0 0 3px #DCF5E6' : 'none' }} />
          <Typography noWrap sx={{ color: esHoy ? '#0E7A43' : C.muted, fontSize: '0.66rem', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase' }}>
            {esHoy ? 'En vivo' : 'Histórico'}
          </Typography>
        </Stack>
        <Typography noWrap sx={{ mt: 1, fontSize: '0.74rem', color: C.secondary }}>
          {esHoy ? 'Actualiza cada 30 s' : 'Sin actualización automática'}
        </Typography>
        <Typography noWrap sx={{ mt: 0.25, fontSize: '0.72rem', color: C.faint }}>
          Última consulta <Box component="span" sx={{ fontFamily: MONO, color: C.secondary }}>{ultima || '—'}</Box>
        </Typography>
      </Box>
      <Stack direction="row" spacing={0.75}>
        <Button
          size="small" variant="outlined" onClick={onRefresh} disabled={refreshing}
          startIcon={refreshing ? <CircularProgress size={13} /> : <RefreshOutlined sx={{ fontSize: 16 }} />}
          sx={{ ...btnSx, borderColor: C.border, color: C.navy }}
        >
          Actualizar
        </Button>
        <Button
          size="small" variant="contained" disableElevation onClick={onExport}
          startIcon={<DownloadOutlined sx={{ fontSize: 16 }} />}
          sx={{ ...btnSx, bgcolor: C.navy, '&:hover': { bgcolor: '#002642' } }}
        >
          Exportar CSV
        </Button>
      </Stack>
    </Box>
  );
}

function Chip({ estado }) {
  const s = ESTADOS[estado];
  return (
    <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.6, px: 1, height: 22, borderRadius: 999, bgcolor: s.bg }}>
      <Box sx={{ width: 6, height: 6, borderRadius: '50%', bgcolor: s.fg }} />
      <Typography sx={{ fontSize: '0.72rem', fontWeight: 600, color: s.fg, whiteSpace: 'nowrap' }}>{s.label}</Typography>
    </Box>
  );
}

function DateNav({ fecha, setFecha }) {
  const esHoy = fecha === hoy();
  const inputRef = useRef(null);
  const abrir = () => {
    const el = inputRef.current;
    if (!el) return;
    if (typeof el.showPicker === 'function') el.showPicker();
    else el.click();
  };
  return (
    <Stack direction="row" sx={{ alignItems: 'center', border: `1px solid ${C.border}`, borderRadius: '8px', bgcolor: '#FFFFFF', height: 34 }}>
      <Tooltip title="Día anterior">
        <IconButton size="small" onClick={() => setFecha(moverFecha(fecha, -1))}><ChevronLeft sx={{ fontSize: 20, color: C.secondary }} /></IconButton>
      </Tooltip>
      <Box
        onClick={abrir}
        sx={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 0.9, px: 0.75, cursor: 'pointer', userSelect: 'none' }}
      >
        <CalendarTodayOutlined sx={{ fontSize: 15, color: C.navy }} />
        <Typography sx={{ fontSize: '0.8rem', fontWeight: 600, color: C.text, whiteSpace: 'nowrap' }}>
          {esHoy ? `Hoy · ${fechaLarga(fecha)}` : fechaLarga(fecha).replace(/^./, (c) => c.toUpperCase())}
        </Typography>
        <input
          ref={inputRef}
          type="date"
          value={fecha}
          max={hoy()}
          onChange={(e) => e.target.value && setFecha(e.target.value)}
          style={{ position: 'absolute', inset: 0, opacity: 0, pointerEvents: 'none', width: '100%' }}
          tabIndex={-1}
          aria-label="Elegir fecha"
        />
      </Box>
      <Tooltip title="Día siguiente">
        <span>
          <IconButton size="small" disabled={esHoy} onClick={() => setFecha(moverFecha(fecha, 1))}>
            <ChevronRight sx={{ fontSize: 20, color: esHoy ? '#CBD5E1' : C.secondary }} />
          </IconButton>
        </span>
      </Tooltip>
    </Stack>
  );
}

/* Línea del día: barra de jornada, tramo de comida, meta de 9 h */
function DayLine({ r, estado, ahora }) {
  const ent = aMinutos(r.entrada);
  if (ent == null) {
    return (
      <Box sx={{ position: 'relative', height: 28 }}>
        <Box sx={{ position: 'absolute', left: 0, right: 0, top: 11, height: 6, borderRadius: 3, bgcolor: '#F1F5F9' }} />
        <Typography sx={{ position: 'absolute', left: 4, top: 18, fontSize: '0.64rem', color: C.faint }}>Sin registro de entrada</Typography>
      </Box>
    );
  }
  const fin = aMinutos(r.salida) ?? (r.enCurso && ahora != null ? ahora : ent + (Number(r.minutos) || 0));
  const x1 = pctLinea(ent);
  const x2 = pctLinea(fin);
  const ci = aMinutos(r.inicioComida);
  const cf = aMinutos(r.finComida);
  const meta = pctLinea(ent + JORNADA_MINUTOS);
  const tip = `${r.entrada} – ${r.salida || 'en curso'}${r.comidaMin ? ` · comida ${r.comidaMin} min` : ''} · meta ${aHora(ent + JORNADA_MINUTOS)}`;
  return (
    <Tooltip title={tip} placement="top">
      <Box sx={{ position: 'relative', height: 28 }}>
        <Box sx={{ position: 'absolute', left: 0, right: 0, top: 11, height: 6, borderRadius: 3, bgcolor: '#F1F5F9' }} />
        <Box sx={{ position: 'absolute', left: `${x1}%`, width: `${Math.max(0.6, x2 - x1)}%`, top: 9, height: 10, borderRadius: '3px', bgcolor: ESTADOS[estado].bar }} />
        {ci != null && cf != null && cf > ci && (
          <Box sx={{ position: 'absolute', left: `${pctLinea(ci)}%`, width: `${pctLinea(cf) - pctLinea(ci)}%`, top: 9, height: 10, bgcolor: 'rgba(255,255,255,.55)' }} />
        )}
        {ahora != null && ahora > LINEA_INICIO && ahora < LINEA_FIN && (
          <Box sx={{ position: 'absolute', left: `${pctLinea(ahora)}%`, top: -11, bottom: -11, width: '1.5px', bgcolor: C.blue, opacity: 0.45 }} />
        )}
        <Box sx={{ position: 'absolute', left: `calc(${meta}% - 1px)`, top: 5, width: 2, height: 18, borderRadius: 1, bgcolor: C.navy, opacity: 0.75 }} />
      </Box>
    </Tooltip>
  );
}

function SectionCard({ title, subtitle, right, children, sx }) {
  return (
    <Box sx={{ ...cardSx, p: 2.25, ...sx }}>
      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'flex-start', mb: 1.75 }}>
        <Box>
          <Typography sx={{ fontSize: '0.92rem', fontWeight: 700, color: C.text }}>{title}</Typography>
          {subtitle && <Typography sx={{ fontSize: '0.75rem', color: C.muted, mt: 0.25 }}>{subtitle}</Typography>}
        </Box>
        {right}
      </Stack>
      {children}
    </Box>
  );
}

/* ===================== Página ===================== */
async function consultarHoras(fecha) {
  const response = await api.get('/jornada/horas', { params: { fecha } });
  return Array.isArray(response.data?.data) ? response.data.data : [];
}

const COLS = '200px 58px 66px 62px 72px minmax(170px, 1fr) 110px';
const FILTROS = [
  ['todos', 'Todos'],
  ['ok', 'Cumplieron'],
  ['no', 'No cumplieron'],
  ['cur', 'En curso'],
  ['none', 'Sin registro'],
];

export default function WorkHoursPage() {
  const [fecha, setFecha] = useState(hoy());
  const [filtro, setFiltro] = useState('todos');
  const [busqueda, setBusqueda] = useState('');
  const [rows, setRows] = useState([]);
  const [fechaCargada, setFechaCargada] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [ultima, setUltima] = useState('');
  const [ahora, setAhora] = useState(() => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); });

  const esHoy = fecha === hoy();

  const loading = fechaCargada !== fecha;

  const aplicar = useCallback((data, f) => {
    setRows(data);
    setFechaCargada(f);
    setError('');
    const d = new Date();
    setAhora(d.getHours() * 60 + d.getMinutes());
    setUltima(d.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }));
  }, []);

  const fallo = useCallback((err, f) => {
    setFechaCargada(f);
    setError(err.response?.data?.message || 'No fue posible consultar las horas de jornada.');
  }, []);

  const load = useCallback(() => (
    consultarHoras(fecha)
      .then((data) => aplicar(data, fecha), (err) => fallo(err, fecha))
      .finally(() => setRefreshing(false))
  ), [fecha, aplicar, fallo]);

  useEffect(() => {
    let vigente = true;
    consultarHoras(fecha).then(
      (data) => { if (vigente) aplicar(data, fecha); },
      (err) => { if (vigente) fallo(err, fecha); },
    );
    return () => { vigente = false; };
  }, [fecha, aplicar, fallo]);

  // Solo se refresca automáticamente cuando se mira el día de hoy
  useEnVivo(
    useCallback(() => {
      if (fecha === hoy()) load();
    }, [fecha, load]),
    ['jornada', 'usuarios', 'turnos', 'incidentes'],
  );

  const datos = useMemo(() => rows.map((r, i) => ({ ...r, estado: estadoDe(r), color: AVATAR_COLORES[i % AVATAR_COLORES.length] })), [rows]);

  const stats = useMemo(() => {
    const total = datos.length;
    const con = datos.filter((r) => r.entrada);
    const cuenta = (e) => datos.filter((r) => r.estado === e).length;
    const ok = cuenta('ok');
    const no = cuenta('no');
    const cur = cuenta('cur');
    const none = cuenta('none');
    const prom = con.length ? con.reduce((s, r) => s + (Number(r.minutos) || 0), 0) / con.length : 0;
    const entradas = con.map((r) => aMinutos(r.entrada)).filter((v) => v != null);
    const entProm = entradas.length ? entradas.reduce((a, b) => a + b, 0) / entradas.length : null;
    const aTiempo = entradas.filter((v) => v <= HORA_META_ENTRADA + TOLERANCIA_ENTRADA).length;
    const faltante = datos.filter((r) => r.estado === 'no').reduce((s, r) => s + Math.max(0, JORNADA_MINUTOS - (Number(r.minutos) || 0)), 0);
    const buckets = [
      ['< 8 h', con.filter((r) => r.minutos < 480).length, C.orangeDark],
      ['8 – 9 h', con.filter((r) => r.minutos >= 480 && r.minutos < 540).length, C.orange],
      ['9 – 9.5 h', con.filter((r) => r.minutos >= 540 && r.minutos <= 570).length, C.green],
      ['> 9.5 h', con.filter((r) => r.minutos > 570).length, C.blue],
    ];
    return { total, con: con.length, ok, no, cur, none, prom, entProm, aTiempo, nEntradas: entradas.length, faltante, buckets };
  }, [datos]);

  const conteos = { todos: stats.total, ok: stats.ok, no: stats.no, cur: stats.cur, none: stats.none };

  const visibles = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return datos.filter((r) => (filtro === 'todos' || r.estado === filtro) && (!q || String(r.nombre || '').toLowerCase().includes(q)));
  }, [datos, filtro, busqueda]);

  const alertas = useMemo(() => {
    const list = [];
    datos.forEach((r) => {
      if (r.estado === 'no') {
        list.push({ tipo: 'salida', icon: WarningAmberOutlined, bg: '#FDF3E3', fg: C.orangeDark, titulo: `${r.nombre} salió antes`, sub: `Faltaron ${formatMinutes(JORNADA_MINUTOS - r.minutos)} para las 9 h`, hora: r.salida || '—' });
      }
      const ent = aMinutos(r.entrada);
      if (ent != null && ent > HORA_META_ENTRADA + TOLERANCIA_ENTRADA) {
        list.push({ tipo: 'tarde', icon: AccessTimeOutlined, bg: '#FDF3E3', fg: C.orangeDark, titulo: `Entrada tardía · ${r.nombre}`, sub: `${ent - HORA_META_ENTRADA} min después de las 08:00`, hora: r.entrada });
      }
      if (r.estado === 'none') {
        list.push({ tipo: 'sin', icon: PersonOffOutlined, bg: C.track, fg: C.muted, titulo: `${r.nombre} sin registro`, sub: esHoy ? 'No ha marcado entrada hoy' : 'No marcó entrada ese día', hora: '—' });
      }
    });
    const abiertas = datos.filter((r) => r.estado === 'cur');
    if (abiertas.length) {
      list.push({ tipo: 'abiertas', icon: LoginOutlined, bg: '#E8F1FB', fg: C.blue, titulo: abiertas.length === 1 ? '1 jornada sigue abierta' : `${abiertas.length} jornadas siguen abiertas`, sub: abiertas.slice(0, 3).map((r) => r.nombre).join(' · '), hora: esHoy ? aHora(ahora) : '—' });
    }
    return list;
  }, [datos, esHoy, ahora]);

  const exportar = () => {
    const header = ['Ingeniero', 'Fecha', 'Entrada', 'Salida', 'Comida (min)', 'Horas de jornada', 'Resultado'];
    const lines = visibles.map((r) => [
      r.nombre, fecha, r.entrada || '', r.salida || (r.enCurso ? 'En curso' : ''), r.comidaMin,
      r.entrada ? formatMinutes(r.minutos) : '', ESTADOS[r.estado].label,
    ]);
    const csv = [header, ...lines].map((l) => l.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `horas_jornada_${fecha}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const pctOk = stats.total ? Math.round((stats.ok / stats.total) * 100) : 0;
  const pctOkReg = stats.con ? Math.round((stats.ok / stats.con) * 100) : 0;
  const difProm = Math.round(stats.prom - JORNADA_MINUTOS);
  const maxBucket = Math.max(1, ...stats.buckets.map((b) => b[1]));

  // Dona con conic-gradient (sin librerías de gráficas)
  const segs = [[stats.ok, C.green], [stats.cur, C.blue], [stats.no, C.orange], [stats.none, '#CBD5E1']];
  let acc = 0;
  const gradiente = stats.total
    ? segs.filter(([v]) => v > 0).map(([v, c]) => { const a = (acc / stats.total) * 360; acc += v; const b = (acc / stats.total) * 360; return `${c} ${a}deg ${b}deg`; }).join(', ')
    : `${C.track} 0deg 360deg`;

  const nowPct = esHoy ? pctLinea(ahora) : null;

  const thSx = { fontSize: '0.64rem', fontWeight: 700, letterSpacing: '0.05em', color: C.muted, textTransform: 'uppercase', whiteSpace: 'nowrap' };

  return (
    <DashboardLayout>
      <Box sx={{ pt: 1, pb: 3 }}>
        {error && <Alert severity="error" onClose={() => setError('')} sx={{ mb: 2, borderRadius: 2 }}>{error}</Alert>}

        {/* KPIs + tarjeta En vivo */}
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', lg: 'repeat(3, 1fr)', xl: 'repeat(5, minmax(0, 1fr)) minmax(0, 1.35fr)' }, gap: 1.5, mb: 2 }}>
          <Kpi
            label="Con registro" value={stats.con} extra={`/ ${stats.total}`} color={C.navy} valueColor={C.text}
            progress={stats.total ? stats.con / stats.total : 0}
            foot={stats.none ? `${stats.none} sin registro de entrada` : 'Todos registraron entrada'}
          />
          <Kpi
            label="Cumplieron 9 h" value={stats.ok} color={C.green} progress={stats.con ? stats.ok / stats.con : 0}
            foot={`${pctOkReg}% de los que registraron`} footColor="#0E7A43"
          />
          <Kpi
            label="No cumplieron" value={stats.no} extra={stats.cur ? `+${stats.cur} en curso` : null} color={C.orangeDark}
            barColor={C.orange} progress={stats.con ? stats.no / stats.con : 0}
            foot={stats.no ? `Faltaron ${formatMinutes(stats.faltante)} en total` : 'Nadie se quedó corto'} footColor={stats.no ? C.orangeText : C.muted}
          />
          <Kpi
            label="Promedio de horas" value={formatMinutes(stats.prom)} color={C.blue} progress={stats.prom / JORNADA_MINUTOS} meta
            foot={stats.con ? `Meta 9h 00m · ${difProm >= 0 ? '+' : '−'}${Math.abs(difProm)} min` : 'Sin datos'}
          />
          <Kpi
            label="Entrada promedio" value={stats.entProm != null ? aHora(stats.entProm) : '—'} color={C.navy} valueColor={C.text}
            barColor={C.brandGreen} progress={stats.nEntradas ? stats.aTiempo / stats.nEntradas : 0}
            foot={stats.nEntradas ? `Meta 08:00 · ${stats.aTiempo} de ${stats.nEntradas} a tiempo` : 'Sin entradas'}
          />
          <LiveCard esHoy={esHoy} ultima={ultima} onRefresh={() => { setRefreshing(true); load(); }} onExport={exportar} refreshing={refreshing} />
        </Box>

        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1fr) 330px' }, gap: 2, alignItems: 'start' }}>
          {/* Tabla con línea del día */}
          <Box sx={{ ...cardSx, overflow: 'hidden' }}>
            <Box sx={{ px: 2.25, pt: 2, pb: 1.75 }}>
              <Stack direction="row" spacing={1.5} sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 1.75, flexWrap: 'wrap' }} useFlexGap>
                <Typography sx={{ fontSize: '0.95rem', fontWeight: 700, color: C.text }}>Jornada por ingeniero</Typography>
                <DateNav fecha={fecha} setFecha={setFecha} />
              </Stack>
              <Stack direction="row" spacing={1.5} sx={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap' }} useFlexGap>
                <Stack direction="row" sx={{ bgcolor: '#F1F5F9', borderRadius: '8px', p: '3px', gap: '2px', flexWrap: 'wrap' }}>
                  {FILTROS.map(([key, label]) => {
                    const activo = filtro === key;
                    return (
                      <Box
                        key={key}
                        component="button"
                        type="button"
                        onClick={() => setFiltro(key)}
                        sx={{
                          display: 'flex', alignItems: 'center', gap: 0.75, height: 28, px: 1.25, border: 0, borderRadius: '6px', cursor: 'pointer',
                          bgcolor: activo ? '#FFFFFF' : 'transparent', boxShadow: activo ? '0 1px 2px rgba(15,23,42,.08)' : 'none',
                          fontFamily: 'inherit', fontSize: '0.75rem', fontWeight: activo ? 600 : 500, color: activo ? C.navy : C.secondary,
                          '&:hover': { color: C.navy },
                        }}
                      >
                        {label}
                        <Box component="span" sx={{ minWidth: 18, px: 0.6, height: 18, lineHeight: '18px', borderRadius: 999, fontSize: '0.66rem', fontWeight: 700, bgcolor: activo ? C.navy : C.border, color: activo ? '#FFFFFF' : C.secondary }}>
                          {conteos[key]}
                        </Box>
                      </Box>
                    );
                  })}
                </Stack>
                <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', border: `1px solid ${C.border}`, borderRadius: '8px', px: 1.1, height: 34, width: { xs: '100%', sm: 220 } }}>
                  <SearchOutlined sx={{ fontSize: 17, color: C.faint }} />
                  <InputBase value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar ingeniero…" sx={{ flex: 1, fontSize: '0.8rem' }} />
                </Stack>
              </Stack>
            </Box>

            <Box sx={{ overflowX: 'auto' }}>
              <Box sx={{ minWidth: 820 }}>
                {/* Encabezado */}
                <Box sx={{ display: 'grid', gridTemplateColumns: COLS, columnGap: 1.5, alignItems: 'center', px: 2.25, height: 34, bgcolor: C.soft, borderTop: `1px solid ${C.track}`, borderBottom: `1px solid ${C.track}` }}>
                  <Typography sx={thSx}>Ingeniero</Typography>
                  <Typography sx={thSx}>Entrada</Typography>
                  <Typography sx={thSx}>Salida</Typography>
                  <Typography sx={thSx}>Comida</Typography>
                  <Typography sx={thSx}>Horas</Typography>
                  <Box sx={{ position: 'relative', height: 14 }}>
                    {HORAS_EJE.filter((h) => nowPct == null || Math.abs(pctLinea(h * 60) - nowPct) > 6).map((h) => (
                      <Typography key={h} sx={{ position: 'absolute', left: `${pctLinea(h * 60)}%`, transform: 'translateX(-50%)', fontFamily: MONO, fontSize: '0.62rem', color: C.faint, lineHeight: '14px' }}>
                        {String(h).padStart(2, '0')}
                      </Typography>
                    ))}
                    {nowPct != null && nowPct > 0 && nowPct < 100 && (
                      <Box sx={{ position: 'absolute', left: `${nowPct}%`, top: -1, transform: 'translateX(-50%)', px: 0.5, borderRadius: '4px', bgcolor: C.blue, color: '#FFF', fontFamily: MONO, fontSize: '0.6rem', fontWeight: 700, lineHeight: '16px' }}>
                        {aHora(ahora)}
                      </Box>
                    )}
                  </Box>
                  <Typography sx={thSx}>Resultado</Typography>
                </Box>

                {/* Filas */}
                <Box sx={{ position: 'relative' }}>
                  {loading ? (
                    <Box sx={{ py: 6, textAlign: 'center' }}><CircularProgress size={26} /></Box>
                  ) : visibles.length === 0 ? (
                    <Typography sx={{ py: 5, textAlign: 'center', color: C.muted, fontSize: '0.85rem' }}>No hay registros para mostrar.</Typography>
                  ) : (
                    visibles.map((r) => {
                      const ent = aMinutos(r.entrada);
                      const tarde = ent != null && ent > HORA_META_ENTRADA + TOLERANCIA_ENTRADA;
                      return (
                        <Box
                          key={r.id}
                          sx={{
                            display: 'grid', gridTemplateColumns: COLS, columnGap: 1.5, alignItems: 'center', px: 2.25, minHeight: 50,
                            borderBottom: `1px solid ${C.track}`, bgcolor: r.estado === 'no' ? '#FFFBF3' : 'transparent',
                            '&:hover': { bgcolor: r.estado === 'no' ? '#FFF7EA' : C.soft },
                          }}
                        >
                          <Stack direction="row" spacing={1.1} sx={{ alignItems: 'center', minWidth: 0 }}>
                            <Box sx={{ width: 28, height: 28, flexShrink: 0, borderRadius: '50%', bgcolor: r.color[0], color: r.color[1], display: 'grid', placeItems: 'center', fontSize: '0.64rem', fontWeight: 700 }}>
                              {iniciales(r.nombre)}
                            </Box>
                            <Typography noWrap title={r.nombre} sx={{ fontSize: '0.8rem', fontWeight: 600, color: C.text }}>{r.nombre}</Typography>
                          </Stack>
                          <Typography sx={{ fontFamily: MONO, fontSize: '0.76rem', fontWeight: 500, color: ent == null ? C.faint : tarde ? C.orangeText : C.text }}>{r.entrada || '—'}</Typography>
                          {r.salida ? (
                            <Typography sx={{ fontFamily: MONO, fontSize: '0.76rem', fontWeight: 500, color: C.text }}>{r.salida}</Typography>
                          ) : r.enCurso ? (
                            <Typography sx={{ fontSize: '0.74rem', fontWeight: 600, color: C.blue, whiteSpace: 'nowrap' }}>En curso</Typography>
                          ) : (
                            <Typography sx={{ fontFamily: MONO, fontSize: '0.76rem', color: C.faint }}>—</Typography>
                          )}
                          <Typography sx={{ fontSize: '0.76rem', color: r.comidaMin ? C.secondary : C.faint, whiteSpace: 'nowrap' }}>{r.comidaMin ? `${r.comidaMin} min` : '—'}</Typography>
                          <Typography sx={{ fontSize: '0.8rem', fontWeight: 700, whiteSpace: 'nowrap', color: ent == null ? C.faint : r.estado === 'no' ? C.orangeText : C.text }}>
                            {ent != null ? formatMinutes(r.minutos) : '—'}
                          </Typography>
                          <DayLine r={r} estado={r.estado} ahora={esHoy ? ahora : null} />
                          <Box><Chip estado={r.estado} /></Box>
                        </Box>
                      );
                    })
                  )}
                </Box>
              </Box>
            </Box>

            {/* Leyenda */}
            <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', px: 2.25, py: 1.5, flexWrap: 'wrap', gap: 1 }}>
              <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 2 }}>
                {[['Cumplió 9 h', C.green, 14, 8], ['No cumplió', C.orange, 14, 8], ['En curso', C.blue, 14, 8], ['Comida', C.border, 14, 8], ['Meta 9 h', C.navy, 2, 14], ...(esHoy ? [['Ahora', C.blue, 1.5, 14]] : [])].map(([l, c, w, h]) => (
                  <Stack key={l} direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
                    <Box sx={{ width: w, height: h, borderRadius: w > 3 ? '2px' : '1px', bgcolor: c }} />
                    <Typography sx={{ fontSize: '0.72rem', color: C.secondary }}>{l}</Typography>
                  </Stack>
                ))}
              </Stack>
              <Typography sx={{ fontSize: '0.72rem', color: C.faint }}>
                {visibles.length} de {stats.total} ingenieros
              </Typography>
            </Stack>
          </Box>

          {/* Columna derecha */}
          <Stack spacing={2}>
            <SectionCard title="Cumplimiento del día" subtitle={`${stats.total} ingenieros en plantilla`}>
              <Stack direction="row" spacing={2.5} sx={{ alignItems: 'center' }}>
                <Box sx={{ position: 'relative', width: 124, height: 124, flexShrink: 0, borderRadius: '50%', background: `conic-gradient(${gradiente})` }}>
                  <Box sx={{ position: 'absolute', inset: 16, borderRadius: '50%', bgcolor: '#FFFFFF', display: 'grid', placeItems: 'center', alignContent: 'center' }}>
                    <Typography sx={{ fontSize: '1.4rem', fontWeight: 800, color: C.text, lineHeight: 1 }}>{pctOk}%</Typography>
                    <Typography sx={{ fontSize: '0.64rem', color: C.muted, mt: 0.4 }}>cumplió 9 h</Typography>
                  </Box>
                </Box>
                <Stack spacing={1.1} sx={{ flex: 1, minWidth: 0 }}>
                  {[['Cumplieron 9 h', stats.ok, C.green], ['En curso', stats.cur, C.blue], ['No cumplieron', stats.no, C.orange], ['Sin registro', stats.none, '#CBD5E1']].map(([l, v, c]) => (
                    <Stack key={l} direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                      <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: c, flexShrink: 0 }} />
                      <Typography noWrap sx={{ flex: 1, fontSize: '0.75rem', color: C.secondary }}>{l}</Typography>
                      <Typography sx={{ fontSize: '0.78rem', fontWeight: 700, color: C.text }}>{v}</Typography>
                    </Stack>
                  ))}
                </Stack>
              </Stack>
            </SectionCard>

            <SectionCard title="Distribución de horas" subtitle="Ingenieros por horas trabajadas">
              <Stack spacing={1.25}>
                {stats.buckets.map(([l, v, c]) => (
                  <Stack key={l} direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
                    <Typography sx={{ width: 64, fontSize: '0.75rem', color: C.secondary, whiteSpace: 'nowrap' }}>{l}</Typography>
                    <Box sx={{ flex: 1, height: 8, borderRadius: 4, bgcolor: '#F1F5F9' }}>
                      <Box sx={{ width: `${(v / maxBucket) * 100}%`, height: '100%', borderRadius: 4, bgcolor: c }} />
                    </Box>
                    <Typography sx={{ width: 20, textAlign: 'right', fontSize: '0.78rem', fontWeight: 700, color: C.text }}>{v}</Typography>
                  </Stack>
                ))}
              </Stack>
            </SectionCard>

            <SectionCard
              title={(
                <Stack direction="row" spacing={1} component="span" sx={{ alignItems: 'center' }}>
                  <span>Alertas del día</span>
                  {alertas.length > 0 && (
                    <Box component="span" sx={{ px: 0.8, borderRadius: 999, bgcolor: '#FDF3E3', color: C.orangeText, fontSize: '0.68rem', fontWeight: 700, lineHeight: '20px' }}>{alertas.length}</Box>
                  )}
                </Stack>
              )}
            >
              {alertas.length === 0 ? (
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center', color: C.muted }}>
                  <ErrorOutlineOutlined sx={{ fontSize: 18 }} />
                  <Typography sx={{ fontSize: '0.78rem' }}>Sin alertas para este día.</Typography>
                </Stack>
              ) : (
                <Box sx={{ maxHeight: 300, overflowY: 'auto', mr: -1, pr: 1 }}>
                  {alertas.map((a, i) => {
                    const Icon = a.icon;
                    return (
                      <Stack key={`${a.tipo}-${i}`} direction="row" spacing={1.25} sx={{ py: 1, borderTop: i ? '1px solid #F1F5F9' : 'none', alignItems: 'flex-start' }}>
                        <Box sx={{ width: 30, height: 30, flexShrink: 0, borderRadius: '8px', bgcolor: a.bg, display: 'grid', placeItems: 'center' }}>
                          <Icon sx={{ fontSize: 17, color: a.fg }} />
                        </Box>
                        <Box sx={{ flex: 1, minWidth: 0 }}>
                          <Typography noWrap title={a.titulo} sx={{ fontSize: '0.78rem', fontWeight: 600, color: C.text }}>{a.titulo}</Typography>
                          <Typography noWrap title={a.sub} sx={{ fontSize: '0.72rem', color: C.muted }}>{a.sub}</Typography>
                        </Box>
                        <Typography sx={{ fontFamily: MONO, fontSize: '0.7rem', color: C.faint, pt: 0.25 }}>{a.hora}</Typography>
                      </Stack>
                    );
                  })}
                </Box>
              )}
            </SectionCard>
          </Stack>
        </Box>
      </Box>
    </DashboardLayout>
  );
}
