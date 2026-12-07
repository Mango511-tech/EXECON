import {
  AddOutlined,
  CheckCircleOutlined,
  CloseOutlined,
  DownloadOutlined,
  EditOutlined,
  ErrorOutlineOutlined,
  NavigateBefore,
  NavigateNext,
  ReportProblemOutlined,
  SearchOutlined,
  TimerOutlined,
  VisibilityOutlined,
} from '@mui/icons-material';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControl,
  IconButton,
  InputBase,
  InputLabel,
  ListSubheader,
  Menu,
  MenuItem,
  Select,
  Snackbar,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import api from '../api/client';
import { AVATAR_COLORES, C, MONO, PRIORIDAD, cardSx, minutosTexto } from '../components/centro/tokens';
import { Avatar, ChipPrioridad, Etiqueta, HaceCuanto, Kpi, Titulo } from '../components/centro/ui';
import { usePreferences } from '../context/PreferencesContext';
import usePolling from '../hooks/usePolling';
import DashboardLayout from '../layouts/DashboardLayout';

/* ===================== Constantes ===================== */
const INITIAL_INCIDENTE_FORM = {
  folio: '',
  resumen: '',
  descripcion: '',
  ubicacion: '',
  tecnicoId: '',
  estatus: 'Pendiente',
};

// Mismos umbrales que las alertas de la Vista General
const MIN_CRITICO_SIN_ASIGNAR = 15;
const MIN_EN_ATENCION_LARGO = 240;
const HISTORIAL_POR_PAGINA = 15;
const HORA_INICIO_GRAFICA = 6;
const HORA_FIN_GRAFICA = 22;

const ESTATUS_INC = {
  PENDIENTE: { label: 'Pendiente', color: C.redText, bg: '#FDECEC' },
  'EN ATENCION': { label: 'En atención', color: C.purple, bg: '#EFECFA' },
  FINALIZADO: { label: 'Finalizado', color: C.greenText, bg: '#E7F7EF' },
};

const SEGMENTOS = [
  { clave: 'abiertos', label: 'Abiertos', filtro: (i) => i.estatus !== 'FINALIZADO' },
  { clave: 'pendientes', label: 'Pendientes', filtro: (i) => i.estatus === 'PENDIENTE' },
  { clave: 'atencion', label: 'En atención', filtro: (i) => i.estatus === 'EN ATENCION' },
  { clave: 'cerrados', label: 'Cerrados hoy', filtro: (i) => i.estatus === 'FINALIZADO' },
  { clave: 'todos', label: 'Todos', filtro: () => true },
];

/* ===================== Utilidades ===================== */
const safeText = (val) => (val === null || val === undefined ? '' : String(val).trim());

const getNombreUsuario = (u) => safeText(u?.nombreCompleto || u?.nombre_completo || u?.nombre);

function normalizarEstatus(status) {
  const n = safeText(status).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
  if (n === 'EN ATENCION' || n === 'ASIGNADO') return 'EN ATENCION';
  if (n === 'FINALIZADO' || n === 'RESUELTO' || n === 'CERRADO') return 'FINALIZADO';
  return 'PENDIENTE';
}

function getStoredUserId() {
  try {
    return JSON.parse(localStorage.getItem('execon_usuario') || 'null')?.id || null;
  } catch {
    return null;
  }
}

const esIsmMesa = (u) => {
  const rol = safeText(u?.rol).toUpperCase();
  if (rol.includes('SUPERVISOR') || rol.includes('ADMIN') || rol.includes('DISTRIBUIDOR')) return false;
  return rol.includes('ISM') || rol.includes('MESA');
};

// 94 -> "1 h 34", 45 -> "45" (la unidad va aparte)
function duracionCorta(min) {
  const m = Math.max(0, Math.round(min));
  return m < 60 ? String(m) : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
}

function ubicacionDe(i) {
  return [i.sitio, i.plaza].filter(Boolean).join(' · ') || 'Sin ubicación';
}

function descargarCsv(nombre, encabezados, filas) {
  const csv = [encabezados, ...filas]
    .map((l) => l.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','))
    .join('\n');
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = nombre;
  link.click();
  URL.revokeObjectURL(url);
}

function calcularAlertas(incidentes) {
  const list = [];
  incidentes.forEach((i) => {
    if (i.estatus === 'PENDIENTE' && ['P1', 'P2'].includes(i.prioridad) && i.minutosAbierto >= MIN_CRITICO_SIN_ASIGNAR) {
      list.push({ key: `c${i.id}`, icon: ReportProblemOutlined, color: C.redText, bg: '#FDECEC', texto: `${i.folio} ${PRIORIDAD[i.prioridad].label.toLowerCase()} sin asignar · ${minutosTexto(i.minutosAbierto)}` });
    }
    if (i.estatus === 'EN ATENCION' && i.minutosAbierto >= MIN_EN_ATENCION_LARGO) {
      list.push({ key: `l${i.id}`, icon: TimerOutlined, color: '#B45309', bg: '#FDF3E3', texto: `${i.folio} lleva ${minutosTexto(i.minutosAbierto)} abierto${i.ingeniero ? ` (${i.ingeniero})` : ''}` });
    }
  });
  return list;
}

// Color del tiempo abierto con las mismas reglas que las alertas
function colorTiempo(i) {
  if (i.estatus === 'FINALIZADO') return null;
  if (i.estatus === 'PENDIENTE' && ['P1', 'P2'].includes(i.prioridad) && i.minutosAbierto >= MIN_CRITICO_SIN_ASIGNAR) return C.red;
  if (i.minutosAbierto >= MIN_EN_ATENCION_LARGO) return C.orangeDark;
  return C.faint;
}

/* ===================== Piezas ===================== */
function ChipEstatusInc({ estatus }) {
  const s = ESTATUS_INC[estatus] || ESTATUS_INC.PENDIENTE;
  return (
    <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.6, px: 1, height: 21, borderRadius: 999, bgcolor: s.bg }}>
      <Box sx={{ width: 6, height: 6, borderRadius: '50%', bgcolor: s.color }} />
      <Typography sx={{ fontSize: '0.7rem', fontWeight: 600, color: s.color, whiteSpace: 'nowrap' }}>{s.label}</Typography>
    </Box>
  );
}

function AccionesCard({ actualizado, alertas, onCrear, onExport }) {
  const primera = alertas[0];
  const btnSx = { flex: 1, minWidth: 0, height: 30, px: 1, fontWeight: 600, fontSize: '0.74rem', whiteSpace: 'nowrap', '& .MuiButton-startIcon': { mr: 0.5 } };
  return (
    <Box sx={{ ...cardSx, px: 1.5, py: 1.25, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 0.75 }}>
      <Stack direction="row" spacing={0.75}>
        <Button
          size="small" variant="contained" disableElevation onClick={onCrear}
          startIcon={<AddOutlined sx={{ fontSize: 16 }} />}
          sx={{ ...btnSx, bgcolor: C.navy, '&:hover': { bgcolor: '#002642' } }}
        >
          Crear
        </Button>
        <Button
          size="small" variant="outlined" onClick={onExport}
          startIcon={<DownloadOutlined sx={{ fontSize: 15 }} />}
          sx={{ ...btnSx, borderColor: C.border, color: C.navy }}
        >
          Exportar
        </Button>
      </Stack>
      <Tooltip
        placement="bottom-start"
        title={alertas.length > 1 ? <Box>{alertas.map((a) => <div key={a.key}>{a.texto}</div>)}</Box> : ''}
      >
        <Stack direction="row" spacing={0.6} sx={{ alignItems: 'center', px: 1, height: 26, borderRadius: 1.5, bgcolor: primera ? primera.bg : '#E9F9F1', minWidth: 0 }}>
          {primera ? <primera.icon sx={{ fontSize: 14, color: primera.color, flexShrink: 0 }} /> : <CheckCircleOutlined sx={{ fontSize: 14, color: C.greenText }} />}
          <Typography noWrap sx={{ fontSize: '0.7rem', fontWeight: 600, color: primera ? primera.color : C.greenText, flex: 1, minWidth: 0 }}>
            {primera ? primera.texto : 'Sin alertas en este momento'}
          </Typography>
          {alertas.length > 1 && (
            <Typography sx={{ fontSize: '0.66rem', fontWeight: 700, color: primera.color, flexShrink: 0 }}>+{alertas.length - 1}</Typography>
          )}
        </Stack>
      </Tooltip>
      <Stack direction="row" spacing={0.8} sx={{ alignItems: 'center' }}>
        <Box sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: C.green, boxShadow: '0 0 0 3px #DCF5E6', flexShrink: 0 }} />
        <Typography noWrap sx={{ fontSize: '0.68rem', color: C.muted }}>
          En vivo · cada 30 s · <Box component="span" sx={{ fontFamily: MONO }}><HaceCuanto desde={actualizado} /></Box>
        </Typography>
      </Stack>
    </Box>
  );
}

// Menú para elegir a quién asignar: primero los libres en mesa
function MenuAsignar({ anchor, onClose, libres, tecnicos, onElegir }) {
  const idsLibres = new Set(libres.map((l) => l.id));
  const otros = tecnicos.filter((t) => !idsLibres.has(t.id));
  return (
    <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={onClose} slotProps={{ paper: { sx: { maxHeight: 360, minWidth: 240 } } }}>
      <ListSubheader sx={{ lineHeight: '30px', fontSize: '0.68rem', fontWeight: 700, color: C.greenText }}>Libres en mesa</ListSubheader>
      {libres.length === 0 && <MenuItem disabled sx={{ fontSize: '0.78rem' }}>Nadie libre en mesa ahora</MenuItem>}
      {libres.map((l) => (
        <MenuItem key={`l${l.id}`} onClick={() => onElegir(l.id)} sx={{ fontSize: '0.8rem', gap: 1 }}>
          {l.nombre}
          <Typography component="span" sx={{ ml: 'auto', fontSize: '0.68rem', color: C.muted }}>{minutosTexto(l.minutosEnMesa)}</Typography>
        </MenuItem>
      ))}
      {otros.length > 0 && <Divider />}
      {otros.length > 0 && <ListSubheader sx={{ lineHeight: '30px', fontSize: '0.68rem', fontWeight: 700 }}>Otros ISM/MESA</ListSubheader>}
      {otros.map((t) => (
        <MenuItem key={`t${t.id}`} onClick={() => onElegir(t.id)} sx={{ fontSize: '0.8rem' }}>{getNombreUsuario(t)}</MenuItem>
      ))}
    </Menu>
  );
}

// Menú inverso: desde un ingeniero libre, elegir qué incidente pendiente tomar
function MenuPendientes({ anchor, onClose, pendientes, onElegir }) {
  return (
    <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={onClose} slotProps={{ paper: { sx: { maxHeight: 360, minWidth: 280 } } }}>
      <ListSubheader sx={{ lineHeight: '30px', fontSize: '0.68rem', fontWeight: 700 }}>Asignar incidente pendiente</ListSubheader>
      {pendientes.length === 0 && <MenuItem disabled sx={{ fontSize: '0.78rem' }}>No hay incidentes pendientes</MenuItem>}
      {pendientes.map((i) => (
        <MenuItem key={i.id} onClick={() => onElegir(i.id)} sx={{ fontSize: '0.8rem', gap: 1 }}>
          <Box component="span" sx={{ fontFamily: MONO, fontWeight: 700, color: C.blue, fontSize: '0.74rem' }}>{i.folio}</Box>
          <ChipPrioridad prioridad={i.prioridad} />
          <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 160 }}>{i.resumen}</Box>
        </MenuItem>
      ))}
    </Menu>
  );
}

const thSx = { fontSize: '0.62rem', fontWeight: 700, letterSpacing: '0.05em', color: C.muted, textTransform: 'uppercase', whiteSpace: 'nowrap', textAlign: 'left', px: { lg: 1, xl: 1.25 }, py: 0.75, borderBottom: `1px solid ${C.border}`, bgcolor: C.soft, position: 'sticky', top: 0, zIndex: 1 };
const tdSx = { px: { lg: 1, xl: 1.25 }, py: 0.7, borderBottom: `1px solid ${C.track}`, fontSize: '0.78rem', color: C.text, verticalAlign: 'middle', whiteSpace: 'nowrap' };
const segSx = (activo) => ({
  border: 0, cursor: 'pointer', font: 'inherit', px: 1.1, height: 26, borderRadius: 1.5, whiteSpace: 'nowrap',
  fontSize: '0.74rem', fontWeight: 600, bgcolor: activo ? '#FFFFFF' : 'transparent', color: activo ? C.navy : C.muted,
  boxShadow: activo ? '0 1px 2px rgba(15,23,42,.12)' : 'none',
});
const buscadorSx = { display: 'flex', alignItems: 'center', gap: 0.5, px: 1, height: 30, border: `1px solid ${C.border}`, borderRadius: 1.5, bgcolor: '#FFFFFF' };
const selectSx = { height: 30, fontSize: '0.76rem', bgcolor: '#FFFFFF', minWidth: 104, '& .MuiSelect-select': { py: 0.5 } };

function TablaTrabajo({ incidentes, onAsignar, onVer, onEditar, asignandoId }) {
  const [segmento, setSegmento] = useState('abiertos');
  const [plaza, setPlaza] = useState('');
  const [busqueda, setBusqueda] = useState('');

  const plazas = useMemo(() => [...new Set(incidentes.map((i) => i.plaza).filter(Boolean))].sort(), [incidentes]);
  const conteo = useMemo(() => Object.fromEntries(SEGMENTOS.map((s) => [s.clave, incidentes.filter(s.filtro).length])), [incidentes]);
  const visibles = useMemo(() => {
    const seg = SEGMENTOS.find((s) => s.clave === segmento);
    const q = busqueda.trim().toLowerCase();
    return incidentes.filter((i) => seg.filtro(i)
      && (!plaza || i.plaza === plaza)
      && (!q || [i.folio, i.resumen, i.sitio, i.plaza, i.ingeniero].some((v) => safeText(v).toLowerCase().includes(q))));
  }, [incidentes, segmento, plaza, busqueda]);

  return (
    <Box sx={{ ...cardSx, display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: { xs: 420, lg: 0 } }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', px: 2, py: 1.25, flexWrap: 'wrap', rowGap: 1 }}>
        <Titulo sub="Pendientes primero, por prioridad">Incidentes y onsites</Titulo>
        <Box sx={{ flex: 1 }} />
        <Stack direction="row" sx={{ bgcolor: '#F1F4F8', borderRadius: 2, p: 0.4 }}>
          {SEGMENTOS.map((s) => (
            <Box key={s.clave} component="button" type="button" onClick={() => setSegmento(s.clave)} sx={segSx(segmento === s.clave)}>
              {s.label} {conteo[s.clave]}
            </Box>
          ))}
        </Stack>
        <Select size="small" value={plaza} displayEmpty onChange={(e) => setPlaza(e.target.value)} sx={selectSx}>
          <MenuItem value="">Plaza: todas</MenuItem>
          {plazas.map((p) => <MenuItem key={p} value={p}>{p}</MenuItem>)}
        </Select>
        <Box sx={{ ...buscadorSx, width: 160 }}>
          <SearchOutlined sx={{ fontSize: 16, color: C.faint }} />
          <InputBase value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Folio o ubicación" sx={{ fontSize: '0.76rem', flex: 1 }} />
        </Box>
      </Stack>

      <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
        <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              {['Folio', 'Incidente', 'Ubicación', 'ISM/MESA', 'Estatus', 'Abierto', ''].map((h) => (
                <Box component="th" key={h} sx={thSx}>{h}</Box>
              ))}
            </tr>
          </thead>
          <tbody>
            {visibles.map((i) => {
              const color = colorTiempo(i);
              return (
                <Box component="tr" key={i.id} sx={{ '&:hover': { bgcolor: C.soft } }}>
                  <Box component="td" sx={tdSx}>
                    <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
                      <Box component="span" sx={{ fontFamily: MONO, fontWeight: 700, color: C.blue, fontSize: '0.74rem' }}>{i.folio}</Box>
                      <ChipPrioridad prioridad={i.prioridad} />
                    </Stack>
                  </Box>
                  <Box component="td" sx={{ ...tdSx, fontWeight: 600, maxWidth: 210, overflow: 'hidden', textOverflow: 'ellipsis' }} title={i.resumen}>{i.resumen}</Box>
                  <Box component="td" sx={{ ...tdSx, color: C.muted, maxWidth: 150, overflow: 'hidden', textOverflow: 'ellipsis' }} title={ubicacionDe(i)}>{ubicacionDe(i)}</Box>
                  <Box component="td" sx={tdSx}>
                    {i.ingeniero ? (
                      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                        <Avatar nombre={i.ingeniero} color={AVATAR_COLORES[(i.idIsm || 0) % AVATAR_COLORES.length]} size={24} />
                        <Typography noWrap sx={{ fontSize: '0.78rem', maxWidth: 130 }} title={i.ingeniero}>{i.ingeniero}</Typography>
                      </Stack>
                    ) : i.estatus === 'FINALIZADO' ? (
                      <Typography sx={{ fontSize: '0.76rem', color: C.faint }}>—</Typography>
                    ) : (
                      <Button
                        size="small" variant="contained" disableElevation
                        disabled={asignandoId === i.id}
                        onClick={(e) => onAsignar(e.currentTarget, i)}
                        sx={{ height: 24, px: 1.25, minWidth: 0, fontSize: '0.72rem', fontWeight: 700, bgcolor: C.navy, '&:hover': { bgcolor: '#002642' } }}
                      >
                        {asignandoId === i.id ? <CircularProgress size={12} color="inherit" /> : 'Asignar ▾'}
                      </Button>
                    )}
                  </Box>
                  <Box component="td" sx={tdSx}><ChipEstatusInc estatus={i.estatus} /></Box>
                  <Box component="td" sx={tdSx}>
                    <Typography sx={{ fontSize: '0.78rem', fontWeight: color && color !== C.faint ? 700 : 500, color: color && color !== C.faint ? color : C.text }}>
                      {minutosTexto(i.minutosAbierto)}
                    </Typography>
                    {color && (
                      <Box sx={{ height: 3, width: 60, bgcolor: C.track, borderRadius: 2, mt: 0.3 }}>
                        <Box sx={{ height: 3, borderRadius: 2, bgcolor: color, width: `${Math.min(100, (i.minutosAbierto / MIN_EN_ATENCION_LARGO) * 100)}%` }} />
                      </Box>
                    )}
                  </Box>
                  <Box component="td" sx={{ ...tdSx, textAlign: 'right' }}>
                    <IconButton size="small" onClick={() => onVer(i)} title="Ver detalle"><VisibilityOutlined sx={{ fontSize: 16 }} /></IconButton>
                    <IconButton size="small" onClick={() => onEditar(i)} title="Editar"><EditOutlined sx={{ fontSize: 16 }} /></IconButton>
                  </Box>
                </Box>
              );
            })}
          </tbody>
        </Box>
        {visibles.length === 0 && (
          <Typography sx={{ textAlign: 'center', py: 6, fontSize: '0.82rem', color: C.muted }}>
            {incidentes.length === 0 ? 'No hay incidentes abiertos ni cerrados hoy.' : 'Ningún incidente coincide con el filtro.'}
          </Typography>
        )}
      </Box>
    </Box>
  );
}

function LibresEnMesa({ libres, onElegir }) {
  return (
    <Box sx={{ ...cardSx, px: 2, py: 1.5, display: 'flex', flexDirection: 'column', minHeight: 0, flex: { lg: 1 } }}>
      <Stack direction="row" sx={{ alignItems: 'flex-start', justifyContent: 'space-between' }}>
        <Titulo sub="Más tiempo esperando primero · clic para asignar">Disponibles en mesa</Titulo>
        <Box sx={{ px: 1, py: 0.25, borderRadius: 999, bgcolor: '#E8F1FB', color: C.blue, fontSize: '0.7rem', fontWeight: 700 }}>{libres.length}</Box>
      </Stack>
      <Box sx={{ mt: 1, flex: 1, minHeight: 0, overflow: 'auto' }}>
        {libres.length === 0 && (
          <Typography sx={{ py: 4, textAlign: 'center', fontSize: '0.8rem', color: C.muted }}>Nadie libre en mesa en este momento.</Typography>
        )}
        {libres.map((l, idx) => (
          <Stack
            key={l.id} direction="row" spacing={1.1} onClick={(e) => onElegir(e.currentTarget, l)}
            sx={{ alignItems: 'center', py: 0.8, borderBottom: `1px solid ${C.track}`, cursor: 'pointer', borderRadius: 1, '&:hover': { bgcolor: C.soft } }}
          >
            <Avatar nombre={l.nombre} color={AVATAR_COLORES[idx % AVATAR_COLORES.length]} size={28} />
            <Box sx={{ minWidth: 0, flex: 1 }}>
              <Typography noWrap sx={{ fontSize: '0.8rem', fontWeight: 600, color: C.text }}>{l.nombre}</Typography>
              <Typography noWrap sx={{ fontSize: '0.68rem', color: C.muted }}>
                En mesa · {minutosTexto(l.minutosEnMesa)}{l.actividad ? ` · ${l.actividad}` : ''}
              </Typography>
            </Box>
            <Typography sx={{ fontSize: '0.68rem', color: C.muted, whiteSpace: 'nowrap' }}>{l.finalizadosHoy} hoy</Typography>
          </Stack>
        ))}
      </Box>
    </Box>
  );
}

function IncidentesPorHora({ porHora }) {
  const horas = porHora.filter((h) => h.h >= HORA_INICIO_GRAFICA && h.h <= HORA_FIN_GRAFICA);
  const max = Math.max(1, ...horas.map((h) => Math.max(h.creados, h.finalizados)));
  const total = horas.reduce((a, h) => a + h.creados, 0);
  return (
    <Box sx={{ ...cardSx, px: 2, py: 1.5, flexShrink: 0 }}>
      <Stack direction="row" sx={{ alignItems: 'flex-start', justifyContent: 'space-between' }}>
        <Titulo sub={`Hoy · ${total} creados`}>Incidentes por hora</Titulo>
        <Stack direction="row" spacing={1.25} sx={{ fontSize: '0.66rem', color: C.muted }}>
          <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}><Box sx={{ width: 8, height: 8, borderRadius: 0.5, bgcolor: C.blue }} />Creados</Stack>
          <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}><Box sx={{ width: 8, height: 8, borderRadius: 0.5, bgcolor: C.brandGreen }} />Finalizados</Stack>
        </Stack>
      </Stack>
      <Box sx={{ display: 'flex', alignItems: 'flex-end', gap: '3px', height: 96, mt: 1.25 }}>
        {horas.map((h) => (
          <Tooltip key={h.h} title={`${String(h.h).padStart(2, '0')}:00 · ${h.creados} creados · ${h.finalizados} finalizados`}>
            <Box sx={{ flex: 1, height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end' }}>
              <Box sx={{ display: 'flex', alignItems: 'flex-end', gap: '1px', height: 78 }}>
                <Box sx={{ flex: 1, height: `${(h.creados / max) * 100}%`, minHeight: h.creados ? 2 : 0, bgcolor: C.blue, borderRadius: '2px 2px 0 0' }} />
                <Box sx={{ flex: 1, height: `${(h.finalizados / max) * 100}%`, minHeight: h.finalizados ? 2 : 0, bgcolor: C.brandGreen, borderRadius: '2px 2px 0 0' }} />
              </Box>
              <Box sx={{ borderTop: `1px solid ${h.futura ? C.track : C.border}`, mt: '1px' }} />
              <Typography sx={{ fontSize: '0.56rem', color: C.faint, textAlign: 'center', mt: 0.25 }}>
                {h.h % 2 === 0 ? `${String(h.h).padStart(2, '0')}h` : '\u00A0'}
              </Typography>
            </Box>
          </Tooltip>
        ))}
      </Box>
    </Box>
  );
}

/* ===================== Historial (todos los incidentes) ===================== */
function VistaHistorial({ onVer, onEditar }) {
  const { preferences } = usePreferences();
  const locale = preferences?.idioma === 'en-US' ? 'en-US' : 'es-MX';
  const [lista, setLista] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [estatus, setEstatus] = useState('');
  const [pagina, setPagina] = useState(1);

  useEffect(() => {
    let vigente = true;
    api.get('/incidentes').then(
      (res) => {
        if (!vigente) return;
        const datos = res.data?.data || [];
        setLista(Array.isArray(datos) ? datos : []);
        setCargando(false);
      },
      (err) => {
        if (!vigente) return;
        setError(err.response?.data?.message || 'No fue posible cargar el historial.');
        setCargando(false);
      },
    );
    return () => { vigente = false; };
  }, []);

  const formatoFecha = useMemo(() => new Intl.DateTimeFormat(locale, { day: '2-digit', month: 'short', year: 'numeric' }), [locale]);
  const fecha = (f) => {
    if (!f) return '—';
    const d = new Date(`${f}T12:00:00`);
    return Number.isNaN(d.getTime()) ? f : formatoFecha.format(d);
  };

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return lista.filter((i) => (!estatus || normalizarEstatus(i.estatus) === estatus)
      && (!q || [i.folio, i.resumen, i.ubicacion, i.ismMesa].some((v) => safeText(v).toLowerCase().includes(q))));
  }, [lista, busqueda, estatus]);

  const totalPaginas = Math.max(1, Math.ceil(filtrados.length / HISTORIAL_POR_PAGINA));
  const paginaActual = Math.min(pagina, totalPaginas);
  const visibles = filtrados.slice((paginaActual - 1) * HISTORIAL_POR_PAGINA, paginaActual * HISTORIAL_POR_PAGINA);

  const exportar = () => descargarCsv(
    `incidentes_historial_${new Date().toISOString().slice(0, 10)}.csv`,
    ['Fecha', 'Folio', 'Prioridad', 'Resumen', 'Ubicación', 'ISM/MESA', 'Estatus', 'Duración (min)'],
    filtrados.map((i) => [i.fecha, i.folio, i.prioridad, i.resumen, i.ubicacion, i.ismMesa || 'Sin asignar', ESTATUS_INC[normalizarEstatus(i.estatus)].label, i.duracionMinutos || '']),
  );

  const aDetalle = (i) => ({
    id: i.id, folio: i.folio, resumen: i.resumen, descripcion: i.descripcion, prioridad: i.prioridad,
    sitio: i.ubicacion, plaza: null, ingeniero: i.ismMesa, idIsm: i.idIsmMesa, estatus: normalizarEstatus(i.estatus),
  });

  return (
    <Box sx={{ ...cardSx, display: 'flex', flexDirection: 'column', flex: { lg: 1 }, minHeight: { xs: 420, lg: 0 } }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', px: 2, py: 1.25, flexWrap: 'wrap', rowGap: 1 }}>
        <Titulo sub={`${filtrados.length} de ${lista.length} incidentes registrados`}>Historial de incidentes</Titulo>
        <Box sx={{ flex: 1 }} />
        <Select size="small" value={estatus} displayEmpty onChange={(e) => { setEstatus(e.target.value); setPagina(1); }} sx={selectSx}>
          <MenuItem value="">Estatus: todos</MenuItem>
          {Object.entries(ESTATUS_INC).map(([k, v]) => <MenuItem key={k} value={k}>{v.label}</MenuItem>)}
        </Select>
        <Box sx={{ ...buscadorSx, width: 220 }}>
          <SearchOutlined sx={{ fontSize: 16, color: C.faint }} />
          <InputBase value={busqueda} onChange={(e) => { setBusqueda(e.target.value); setPagina(1); }} placeholder="Folio, incidente, ubicación o ISM" sx={{ fontSize: '0.76rem', flex: 1 }} />
        </Box>
        <Button size="small" variant="outlined" onClick={exportar} startIcon={<DownloadOutlined sx={{ fontSize: 15 }} />}
          sx={{ height: 30, fontSize: '0.74rem', fontWeight: 600, borderColor: C.border, color: C.navy }}>
          Exportar CSV
        </Button>
      </Stack>
      {error && <Alert severity="error" sx={{ mx: 2, mb: 1 }}>{error}</Alert>}
      <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
        {cargando ? (
          <Box sx={{ display: 'grid', placeItems: 'center', py: 8 }}><CircularProgress size={26} /></Box>
        ) : (
          <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                {['Fecha', 'Folio', 'Prior.', 'Incidente', 'Ubicación', 'ISM/MESA', 'Estatus', 'Duración', ''].map((h) => (
                  <Box component="th" key={h} sx={thSx}>{h}</Box>
                ))}
              </tr>
            </thead>
            <tbody>
              {visibles.map((i) => (
                <Box component="tr" key={i.id} sx={{ '&:hover': { bgcolor: C.soft } }}>
                  <Box component="td" sx={{ ...tdSx, color: C.muted }}>{fecha(i.fecha)}</Box>
                  <Box component="td" sx={{ ...tdSx, fontFamily: MONO, fontWeight: 700, color: C.blue, fontSize: '0.74rem' }}>{i.folio}</Box>
                  <Box component="td" sx={tdSx}><ChipPrioridad prioridad={safeText(i.prioridad).toUpperCase()} /></Box>
                  <Box component="td" sx={{ ...tdSx, fontWeight: 600, maxWidth: 280, overflow: 'hidden', textOverflow: 'ellipsis' }} title={i.resumen}>{i.resumen || '—'}</Box>
                  <Box component="td" sx={{ ...tdSx, color: C.muted, maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis' }}>{i.ubicacion}</Box>
                  <Box component="td" sx={tdSx}>{i.ismMesa || <Box component="span" sx={{ color: C.faint }}>Sin asignar</Box>}</Box>
                  <Box component="td" sx={tdSx}><ChipEstatusInc estatus={normalizarEstatus(i.estatus)} /></Box>
                  <Box component="td" sx={tdSx}>{i.duracionMinutos ? minutosTexto(i.duracionMinutos) : '—'}</Box>
                  <Box component="td" sx={{ ...tdSx, textAlign: 'right' }}>
                    <IconButton size="small" onClick={() => onVer(aDetalle(i))} title="Ver detalle"><VisibilityOutlined sx={{ fontSize: 16 }} /></IconButton>
                    <IconButton size="small" onClick={() => onEditar(aDetalle(i))} title="Editar"><EditOutlined sx={{ fontSize: 16 }} /></IconButton>
                  </Box>
                </Box>
              ))}
            </tbody>
          </Box>
        )}
        {!cargando && visibles.length === 0 && (
          <Typography sx={{ textAlign: 'center', py: 6, fontSize: '0.82rem', color: C.muted }}>Sin incidentes que mostrar.</Typography>
        )}
      </Box>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'flex-end', px: 2, py: 0.75, borderTop: `1px solid ${C.border}` }}>
        <Typography sx={{ fontSize: '0.72rem', color: C.muted }}>Página {paginaActual} de {totalPaginas}</Typography>
        <IconButton size="small" disabled={paginaActual <= 1} onClick={() => setPagina(paginaActual - 1)}><NavigateBefore fontSize="small" /></IconButton>
        <IconButton size="small" disabled={paginaActual >= totalPaginas} onClick={() => setPagina(paginaActual + 1)}><NavigateNext fontSize="small" /></IconButton>
      </Stack>
    </Box>
  );
}

/* ===================== Página ===================== */
export default function OnsiteDistributionPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const vista = searchParams.get('vista') === 'historial' ? 'historial' : 'curso';

  const [datos, setDatos] = useState(null);
  const [tecnicos, setTecnicos] = useState([]);
  const [alertas, setAlertas] = useState([]);
  const [aviso, setAviso] = useState(null);
  const [error, setError] = useState('');
  const [actualizado, setActualizado] = useState(null);
  const vistas = useRef(null);

  // Asignación
  const [menuAsignar, setMenuAsignar] = useState(null); // { anchor, incidente }
  const [menuPendientes, setMenuPendientes] = useState(null); // { anchor, ingeniero }
  const [asignandoId, setAsignandoId] = useState(null);

  // Modales
  const [modalDetalle, setModalDetalle] = useState(null);
  const [modalFormulario, setModalFormulario] = useState(false);
  const [formulario, setFormulario] = useState(INITIAL_INCIDENTE_FORM);
  const [editandoId, setEditandoId] = useState(null);
  const [guardandoForm, setGuardandoForm] = useState(false);
  const [mensaje, setMensaje] = useState(null);

  const aplicar = useCallback((data) => {
    const lista = calcularAlertas(data.incidentes);
    if (vistas.current) {
      const nueva = lista.find((a) => !vistas.current.has(a.key));
      if (nueva) setAviso(nueva);
    }
    vistas.current = new Set(lista.map((a) => a.key));
    setDatos(data);
    setAlertas(lista);
    setActualizado(Date.now());
    setError('');
  }, []);

  const fallo = useCallback((err, silencioso) => {
    if (!silencioso) setError(err.response?.data?.message || 'No fue posible cargar los incidentes.');
  }, []);

  const cargar = useCallback((silencioso = false) => (
    api.get('/centro/incidentes').then((res) => aplicar(res.data?.data), (err) => fallo(err, silencioso))
  ), [aplicar, fallo]);

  useEffect(() => {
    let vigente = true;
    api.get('/centro/incidentes').then(
      (res) => { if (vigente) aplicar(res.data?.data); },
      (err) => { if (vigente) fallo(err, false); },
    );
    api.get('/usuarios?rol=ISM/MESA').then(
      (res) => {
        if (!vigente) return;
        const lista = res.data?.data || res.data || [];
        setTecnicos((Array.isArray(lista) ? lista : []).filter((t) => t && t.activo !== false && esIsmMesa(t) && getNombreUsuario(t)));
      },
      () => {},
    );
    return () => { vigente = false; };
  }, [aplicar, fallo]);

  usePolling(useCallback(() => { if (vista === 'curso') cargar(true); }, [cargar, vista]), 30000);

  const setVista = (v) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (v === 'historial') next.set('vista', 'historial'); else next.delete('vista');
      return next;
    }, { replace: true });
  };

  const asignar = async (incidenteId, ingenieroId) => {
    setMenuAsignar(null);
    setMenuPendientes(null);
    setAsignandoId(incidenteId);
    try {
      await api.put(`/incidentes/${incidenteId}`, { idIsmAsignado: ingenieroId, estatus: 'EN ATENCION' });
      const inc = datos?.incidentes.find((i) => i.id === incidenteId);
      const nombre = getNombreUsuario(tecnicos.find((t) => t.id === ingenieroId)) || datos?.libres.find((l) => l.id === ingenieroId)?.nombre || '';
      setMensaje({ tipo: 'success', texto: `${inc?.folio || 'Incidente'} asignado${nombre ? ` a ${nombre}` : ''}.` });
      await cargar(true);
    } catch (err) {
      setMensaje({ tipo: 'error', texto: err.response?.data?.message || 'No fue posible asignar el incidente.' });
    } finally {
      setAsignandoId(null);
    }
  };

  const handleGuardarIncidente = async (e) => {
    e.preventDefault();
    if (!formulario.folio.trim() || !formulario.resumen.trim()) {
      setMensaje({ tipo: 'warning', texto: 'El folio y el resumen del incidente son obligatorios.' });
      return;
    }
    setGuardandoForm(true);
    try {
      const cuerpo = {
        ...formulario,
        nombreSitio: formulario.ubicacion,
        idIsmAsignado: formulario.tecnicoId || null,
        estatus: normalizarEstatus(formulario.estatus),
      };
      if (editandoId) {
        await api.put(`/incidentes/${editandoId}`, cuerpo);
        setMensaje({ tipo: 'success', texto: 'Incidente actualizado correctamente.' });
      } else {
        await api.post('/incidentes', { ...cuerpo, asignadoPor: getStoredUserId() });
        setMensaje({ tipo: 'success', texto: 'Incidente registrado correctamente.' });
      }
      setModalFormulario(false);
      setEditandoId(null);
      setFormulario(INITIAL_INCIDENTE_FORM);
      cargar(true);
    } catch (err) {
      setMensaje({ tipo: 'error', texto: err.response?.data?.message || 'Ocurrió un error al guardar el incidente.' });
    } finally {
      setGuardandoForm(false);
    }
  };

  const abrirCreacion = () => {
    setEditandoId(null);
    setFormulario(INITIAL_INCIDENTE_FORM);
    setModalFormulario(true);
  };

  const abrirEdicion = (item) => {
    setEditandoId(item.id);
    setFormulario({
      folio: item.folio || '',
      resumen: item.resumen || '',
      descripcion: item.descripcion || '',
      ubicacion: item.sitio || '',
      tecnicoId: item.idIsm || '',
      estatus: ESTATUS_INC[item.estatus]?.label || 'Pendiente',
    });
    setModalFormulario(true);
  };

  const exportar = () => {
    if (!datos) return;
    descargarCsv(
      `incidentes_en_curso_${new Date().toISOString().slice(0, 10)}.csv`,
      ['Folio', 'Prioridad', 'Resumen', 'Ubicación', 'ISM/MESA', 'Estatus', 'Minutos abierto', 'Creado'],
      datos.incidentes.map((i) => [i.folio, i.prioridad, i.resumen, ubicacionDe(i), i.ingeniero || 'Sin asignar', ESTATUS_INC[i.estatus].label, i.minutosAbierto, i.creado]),
    );
  };

  const tabSx = (activa) => ({
    px: 0.25, pb: 0.75, mr: 3, border: 0, bgcolor: 'transparent', cursor: 'pointer', font: 'inherit',
    fontSize: '0.84rem', fontWeight: activa ? 700 : 500, color: activa ? C.navy : C.muted,
    borderBottom: `2px solid ${activa ? C.navy : 'transparent'}`,
  });

  const r = datos?.resumen;
  const semana = datos?.semana || [];
  const hoy = semana[semana.length - 1] || {};
  const pendientes = useMemo(() => (datos?.incidentes || []).filter((i) => i.estatus === 'PENDIENTE'), [datos]);
  const difFinalizados = r ? r.finalizadosHoy - r.finalizadosAyer : 0;

  return (
    <DashboardLayout>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, height: { lg: 'calc(100vh - 32px)' }, minHeight: { lg: 620 } }}>
        <Box sx={{ display: 'flex', borderBottom: `1px solid ${C.border}`, flexShrink: 0 }}>
          <Box component="button" type="button" onClick={() => setVista('curso')} sx={tabSx(vista === 'curso')}>En curso</Box>
          <Box component="button" type="button" onClick={() => setVista('historial')} sx={tabSx(vista === 'historial')}>Historial</Box>
        </Box>

        {error && (
          <Alert severity="error" icon={<ErrorOutlineOutlined />} sx={{ borderRadius: 2, flexShrink: 0 }}
            action={<Button color="inherit" size="small" onClick={() => cargar()}>Reintentar</Button>}>
            {error}
          </Alert>
        )}

        {vista === 'historial' ? (
          <VistaHistorial onVer={setModalDetalle} onEditar={abrirEdicion} />
        ) : !datos ? (
          !error && <Box sx={{ display: 'grid', placeItems: 'center', py: 10 }}><CircularProgress size={28} /></Box>
        ) : (
          <>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', md: 'repeat(4, minmax(0, 1fr))', lg: 'repeat(6, minmax(0, 1fr)) minmax(0, 1.7fr)' }, gap: 1.25, flexShrink: 0 }}>
              <Kpi
                label="Libres en mesa" value={datos.libres.length} color={C.blue}
                serie={datos.mesaPorHora} serieTitulo="Ingenieros en mesa por hora · hoy"
                foot={datos.libres.length ? 'Listos para asignar' : 'Nadie libre ahora'}
              />
              <Kpi
                label="Pendientes" value={r.pendientes} color={C.red}
                serie={semana.map((d) => d.creados)} serieTitulo="Incidentes creados por día · últimos 7 días"
                foot={r.criticosPendientes ? `${r.criticosPendientes} P1/P2 sin asignar` : `${r.creadosHoy} creados hoy`}
                footColor={r.criticosPendientes ? C.redText : C.muted}
              />
              <Kpi
                label="En atención" value={r.enAtencion} color={C.purple}
                serie={semana.map((d) => d.abiertos)} serieTitulo="Abiertos al cierre de cada día · últimos 7 días"
                foot={r.masLargoMin != null ? `Máx. ${minutosTexto(r.masLargoMin)}` : 'Nadie atendiendo'}
              />
              <Kpi
                label="Cerrados hoy" value={r.finalizadosHoy} color={C.green}
                serie={semana.map((d) => d.finalizados)} serieTitulo="Finalizados por día · últimos 7 días"
                foot={`${difFinalizados >= 0 ? '+' : '−'}${Math.abs(difFinalizados)} vs ayer`}
                footColor={difFinalizados >= 0 ? C.greenText : C.redText}
              />
              <Kpi
                label="Respuesta" value={hoy.respuesta != null ? hoy.respuesta : '—'} extra={hoy.respuesta != null ? 'min' : null} color={C.orangeDark}
                serie={semana.map((d) => d.respuesta)} serieTitulo="Respuesta promedio (min) por día · últimos 7 días"
                foot="Hoy, hasta atención"
              />
              <Kpi
                label="Duración" value={hoy.duracion != null ? duracionCorta(hoy.duracion) : '—'} extra={hoy.duracion != null && hoy.duracion < 60 ? 'min' : null} color="#0F7C8C"
                serie={semana.map((d) => d.duracion)} serieTitulo="Duración promedio (min) por día · últimos 7 días"
                foot="Hoy, hasta cierre"
              />
              <AccionesCard actualizado={actualizado} alertas={alertas} onCrear={abrirCreacion} onExport={exportar} />
            </Box>

            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1fr) 300px', xl: 'minmax(0, 1fr) 330px' }, gap: 1.5, flex: { lg: 1 }, minHeight: { lg: 0 } }}>
              <TablaTrabajo
                incidentes={datos.incidentes}
                asignandoId={asignandoId}
                onAsignar={(anchor, incidente) => setMenuAsignar({ anchor, incidente })}
                onVer={setModalDetalle}
                onEditar={abrirEdicion}
              />
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, minHeight: 0 }}>
                <LibresEnMesa libres={datos.libres} onElegir={(anchor, ingeniero) => setMenuPendientes({ anchor, ingeniero })} />
                <IncidentesPorHora porHora={datos.porHora} />
              </Box>
            </Box>
          </>
        )}
      </Box>

      <MenuAsignar
        anchor={menuAsignar?.anchor}
        onClose={() => setMenuAsignar(null)}
        libres={datos?.libres || []}
        tecnicos={tecnicos}
        onElegir={(idIng) => asignar(menuAsignar.incidente.id, idIng)}
      />
      <MenuPendientes
        anchor={menuPendientes?.anchor}
        onClose={() => setMenuPendientes(null)}
        pendientes={pendientes}
        onElegir={(idInc) => asignar(idInc, menuPendientes.ingeniero.id)}
      />

      {/* Aviso emergente de 2 s para alertas nuevas */}
      <Snackbar open={Boolean(aviso)} autoHideDuration={2000} onClose={() => setAviso(null)} anchorOrigin={{ vertical: 'top', horizontal: 'right' }}>
        {aviso ? <Alert severity="warning" icon={<aviso.icon fontSize="small" />} sx={{ fontSize: '0.8rem' }}>{aviso.texto}</Alert> : <span />}
      </Snackbar>
      <Snackbar open={Boolean(mensaje)} autoHideDuration={3500} onClose={() => setMensaje(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}>
        {mensaje ? <Alert severity={mensaje.tipo} onClose={() => setMensaje(null)} sx={{ fontSize: '0.8rem' }}>{mensaje.texto}</Alert> : <span />}
      </Snackbar>

      {/* Modal detalle */}
      <Dialog open={Boolean(modalDetalle)} onClose={() => setModalDetalle(null)} maxWidth="sm" fullWidth slotProps={{ paper: { sx: { borderRadius: 2.5, p: 1 } } }}>
        <DialogTitle sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontWeight: 800, fontSize: '1.05rem', color: C.text }}>
          Detalle del incidente
          <IconButton size="small" onClick={() => setModalDetalle(null)}><CloseOutlined fontSize="small" /></IconButton>
        </DialogTitle>
        {modalDetalle && (
          <DialogContent dividers sx={{ borderColor: C.border }}>
            <Stack spacing={2}>
              <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
                <Typography sx={{ fontFamily: MONO, fontSize: '1.1rem', fontWeight: 800, color: C.blue }}>{modalDetalle.folio}</Typography>
                <ChipPrioridad prioridad={modalDetalle.prioridad} />
                <ChipEstatusInc estatus={modalDetalle.estatus} />
              </Stack>
              <Box>
                <Etiqueta>Resumen</Etiqueta>
                <Typography sx={{ fontSize: '0.92rem', fontWeight: 700, color: C.text }}>{modalDetalle.resumen || '—'}</Typography>
              </Box>
              {modalDetalle.descripcion && (
                <Box>
                  <Etiqueta>Descripción</Etiqueta>
                  <Typography sx={{ fontSize: '0.85rem', color: C.secondary, mt: 0.3 }}>{modalDetalle.descripcion}</Typography>
                </Box>
              )}
              <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 2 }}>
                <Box>
                  <Etiqueta>Ubicación</Etiqueta>
                  <Typography sx={{ fontSize: '0.85rem', color: C.text, mt: 0.3 }}>{ubicacionDe(modalDetalle)}</Typography>
                </Box>
                <Box>
                  <Etiqueta>ISM/MESA</Etiqueta>
                  <Typography sx={{ fontSize: '0.85rem', color: C.text, mt: 0.3 }}>{modalDetalle.ingeniero || 'Sin asignar'}</Typography>
                </Box>
                {modalDetalle.minutosAbierto != null && (
                  <Box>
                    <Etiqueta>Tiempo abierto</Etiqueta>
                    <Typography sx={{ fontSize: '0.85rem', color: C.text, mt: 0.3 }}>{minutosTexto(modalDetalle.minutosAbierto)}</Typography>
                  </Box>
                )}
                {modalDetalle.minutosAtencion != null && (
                  <Box>
                    <Etiqueta>En atención</Etiqueta>
                    <Typography sx={{ fontSize: '0.85rem', color: C.text, mt: 0.3 }}>{minutosTexto(modalDetalle.minutosAtencion)}</Typography>
                  </Box>
                )}
              </Box>
            </Stack>
          </DialogContent>
        )}
        <DialogActions sx={{ p: 2 }}>
          <Button onClick={() => setModalDetalle(null)} variant="contained" disableElevation
            sx={{ bgcolor: C.navy, borderRadius: 2, textTransform: 'none', fontWeight: 700, '&:hover': { bgcolor: '#002642' } }}>
            Cerrar
          </Button>
        </DialogActions>
      </Dialog>

      {/* Modal crear / editar */}
      <Dialog open={modalFormulario} onClose={() => setModalFormulario(false)} maxWidth="sm" fullWidth slotProps={{ paper: { sx: { borderRadius: 2.5, p: 1 } } }}>
        <form onSubmit={handleGuardarIncidente}>
          <DialogTitle sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontWeight: 800, fontSize: '1.05rem', color: C.text }}>
            {editandoId ? 'Editar incidente' : 'Nuevo incidente'}
            <IconButton size="small" onClick={() => setModalFormulario(false)}><CloseOutlined fontSize="small" /></IconButton>
          </DialogTitle>
          <DialogContent dividers sx={{ borderColor: C.border }}>
            <Stack spacing={2} sx={{ pt: 1 }}>
              <TextField
                fullWidth size="small" label="Folio de Ivanti *" value={formulario.folio}
                onChange={(e) => setFormulario({ ...formulario, folio: e.target.value })}
                slotProps={{ input: { sx: { fontFamily: MONO, borderRadius: 2 } } }}
              />
              <TextField
                fullWidth size="small" label="Resumen / asunto *" value={formulario.resumen}
                onChange={(e) => setFormulario({ ...formulario, resumen: e.target.value })}
                sx={{ '& .MuiOutlinedInput-root': { borderRadius: 2 } }}
              />
              <TextField
                fullWidth multiline rows={3} size="small" label="Descripción adicional" value={formulario.descripcion}
                onChange={(e) => setFormulario({ ...formulario, descripcion: e.target.value })}
                sx={{ '& .MuiOutlinedInput-root': { borderRadius: 2 } }}
              />
              <TextField
                fullWidth size="small" label="Ubicación" value={formulario.ubicacion}
                onChange={(e) => setFormulario({ ...formulario, ubicacion: e.target.value })}
                sx={{ '& .MuiOutlinedInput-root': { borderRadius: 2 } }}
              />
              <FormControl fullWidth size="small">
                <InputLabel id="tecnico-form-label">Técnico ISM/MESA</InputLabel>
                <Select
                  labelId="tecnico-form-label" label="Técnico ISM/MESA" value={formulario.tecnicoId}
                  onChange={(e) => setFormulario({ ...formulario, tecnicoId: e.target.value })} sx={{ borderRadius: 2 }}
                >
                  <MenuItem value=""><em>Sin asignar</em></MenuItem>
                  {tecnicos.map((t) => <MenuItem key={t.id} value={t.id}>{getNombreUsuario(t)}</MenuItem>)}
                </Select>
              </FormControl>
              <FormControl fullWidth size="small">
                <InputLabel id="estatus-form-label">Estatus</InputLabel>
                <Select
                  labelId="estatus-form-label" label="Estatus" value={formulario.estatus}
                  onChange={(e) => setFormulario({ ...formulario, estatus: e.target.value })} sx={{ borderRadius: 2 }}
                >
                  <MenuItem value="Pendiente">Pendiente</MenuItem>
                  <MenuItem value="En atención">En atención</MenuItem>
                  <MenuItem value="Finalizado">Finalizado</MenuItem>
                </Select>
              </FormControl>
            </Stack>
          </DialogContent>
          <DialogActions sx={{ p: 2 }}>
            <Button onClick={() => setModalFormulario(false)} sx={{ textTransform: 'none', color: C.muted, fontWeight: 700 }}>Cancelar</Button>
            <Button type="submit" variant="contained" disableElevation disabled={guardandoForm}
              sx={{ bgcolor: C.navy, borderRadius: 2, textTransform: 'none', fontWeight: 700, '&:hover': { bgcolor: '#002642' } }}>
              {guardandoForm ? <CircularProgress size={18} color="inherit" /> : 'Guardar'}
            </Button>
          </DialogActions>
        </form>
      </Dialog>
    </DashboardLayout>
  );
}
