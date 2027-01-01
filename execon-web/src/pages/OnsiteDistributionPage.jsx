import {
  CloseOutlined,
  DownloadOutlined,
  EditOutlined,
  ErrorOutlineOutlined,
  NavigateBefore,
  NavigateNext,
  SearchOutlined,
  VisibilityOutlined,
} from '@mui/icons-material';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  IconButton,
  InputBase,
  MenuItem,
  Select,
  Snackbar,
  Stack,
  Typography,
} from '@mui/material';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import api from '../api/client';
import {
  AccionesCard,
  ChipEstatusInc,
  DetalleIncidente,
  FormularioIncidente,
  Demora,
  IncidentesPorHora,
  LineaTiempo,
  MenuAsignar,
  MenuPendientes,
} from '../components/centro/incidentes';
import {
  ESTATUS_INC,
  ESTATUS_ISM,
  MIN_CRITICO_SIN_ASIGNAR,
  MIN_EN_ATENCION_LARGO,
  calcularAlertas,
  getNombreUsuario,
  horaCorta,
  normalizarEstatus,
  safeText,
  ubicacionDe,
  usuarioEsDistribuidor,
} from '../components/centro/incidentesUtil';
import { AVATAR_COLORES, C, MONO, cardSx, rotuloSx, minutosTexto } from '../components/centro/tokens';
import RepartoAutomatico from '../components/centro/RepartoAutomatico';
import ThTabla from '../components/centro/ThTabla';
import { Avatar, ChipPrioridad, Etiqueta, Kpi, PestanasDistribuidor, Titulo } from '../components/centro/ui';
import { usePreferences } from '../context/PreferencesContext';
import { consultarIncidentes } from '../services/incidentesEnVivo';
import useEncargo from '../hooks/useEncargo';
import useEnVivo from '../hooks/useEnVivo';
import useRelojLocal from '../hooks/useRelojLocal';
import useTabla from '../hooks/useTabla';
import useTx from '../hooks/useTx';
import DashboardLayout from '../layouts/DashboardLayout';

/* ===================== Constantes ===================== */
const HISTORIAL_POR_PAGINA = 15;

const SEGMENTOS = [
  { clave: 'abiertos', label: 'Abiertos', en: 'Open', filtro: (i) => i.estatus !== 'FINALIZADO' },
  { clave: 'pendientes', label: 'Pendientes', en: 'Pending', filtro: (i) => i.estatus === 'PENDIENTE' },
  { clave: 'atencion', label: 'En atención', en: 'In progress', filtro: (i) => i.estatus === 'EN ATENCION' },
  { clave: 'cerrados', label: 'Cerrados hoy', en: 'Closed today', filtro: (i) => i.estatus === 'FINALIZADO' },
  { clave: 'todos', label: 'Todos', en: 'All', filtro: () => true },
];

/* ===================== Utilidades ===================== */
const esIsmMesa = (u) => {
  const rol = safeText(u?.rol).toUpperCase();
  if (rol.includes('SUPERVISOR') || rol.includes('ADMIN') || rol.includes('DISTRIBUIDOR')) return false;
  return rol.includes('ISM') || rol.includes('MESA') || rol === 'ICM';
};

// 94 -> "1 h 34", 45 -> "45" (la unidad va aparte)
function duracionCorta(min) {
  const m = Math.max(0, Math.round(min));
  return m < 60 ? String(m) : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
}

// Color del tiempo abierto con las mismas reglas que las alertas
function colorTiempo(i) {
  if (i.estatus === 'FINALIZADO') return null;
  if (i.estatus === 'PENDIENTE' && ['P1', 'P2'].includes(i.prioridad) && i.minutosAbierto >= MIN_CRITICO_SIN_ASIGNAR) return C.red;
  if (i.minutosAbierto >= MIN_EN_ATENCION_LARGO) return C.orangeDark;
  return C.faint;
}

const thSx = { ...rotuloSx, color: C.muted, whiteSpace: 'nowrap', textAlign: 'left', px: { lg: 1, xl: 1.25 }, py: 0.75, borderBottom: `1px solid ${C.border}`, bgcolor: C.soft, position: 'sticky', top: 0, zIndex: 1 };
const tdSx = { px: { lg: 1, xl: 1.25 }, py: 0.7, borderBottom: `1px solid ${C.track}`, fontSize: '0.78rem', color: C.text, verticalAlign: 'middle', whiteSpace: 'nowrap' };
const segSx = (activo) => ({
  border: 0, cursor: 'pointer', font: 'inherit', px: { xs: 1.1, lg: 0.8, xl: 1.1 }, height: 26, borderRadius: 1.5, whiteSpace: 'nowrap',
  fontSize: '0.74rem', fontWeight: 600, bgcolor: activo ? '#FFFFFF' : 'transparent', color: activo ? C.navy : C.muted,
  boxShadow: activo ? '0 1px 2px rgba(15,23,42,.12)' : 'none',
});
const buscadorSx = { display: 'flex', alignItems: 'center', gap: 0.5, px: 1, height: 30, border: `1px solid ${C.border}`, borderRadius: 1.5, bgcolor: '#FFFFFF' };
const selectSx = { height: 30, fontSize: '0.76rem', bgcolor: '#FFFFFF', minWidth: 104, '& .MuiSelect-select': { py: 0.5 } };

// Grupos del supervisor, en el orden de trabajo
const GRUPOS = [
  { estatus: 'PENDIENTE', label: 'Pendientes', en: 'Pending' },
  { estatus: 'EN ATENCION', label: 'En atención', en: 'In progress' },
  { estatus: 'FINALIZADO', label: 'Cerrados hoy', en: 'Closed today' },
];

// Detalle debajo de la tabla al seleccionar un incidente (supervisor)
function PanelDetalle({ incidente: i, onVer, onEditar, onCerrar }) {
  const tx = useTx();
  const dato = (l, v) => (
    <Box sx={{ minWidth: 0 }}>
      <Etiqueta>{l}</Etiqueta>
      <Typography noWrap title={v} sx={{ fontSize: '0.8rem', fontWeight: 600, color: C.text }}>{v}</Typography>
    </Box>
  );
  const btn = { height: 28, fontSize: '0.74rem', fontWeight: 600, whiteSpace: 'nowrap', flexShrink: 0, borderColor: C.border, color: C.navy };
  return (
    <Box component="section" aria-label={tx('Detalle del incidente', 'Incident details')} sx={{ flexShrink: 0, borderTop: `2px solid ${C.navy}`, px: 2, py: 1.25 }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
        <Typography sx={{ fontFamily: MONO, fontWeight: 700, color: C.blue, fontSize: '0.84rem' }}>{i.folio}</Typography>
        <ChipPrioridad prioridad={i.prioridad} />
        <Typography noWrap title={i.resumen || ''} sx={{ flex: 1, minWidth: 0, fontWeight: 700, fontSize: '0.86rem', color: C.text }}>{i.resumen || (i.task ? `Task ${i.task}` : '')}</Typography>
        <Button size="small" variant="outlined" onClick={() => onVer(i)} sx={btn}>{tx('Ver completo', 'Full details')}</Button>
        <Button size="small" variant="outlined" onClick={() => onEditar(i)} sx={btn}>{tx('Editar', 'Edit')}</Button>
        <IconButton size="small" onClick={onCerrar} aria-label={tx('Cerrar detalle', 'Close details')}><CloseOutlined sx={{ fontSize: 17 }} /></IconButton>
      </Stack>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', lg: 'repeat(3, minmax(0, 1fr)) minmax(0, 2.6fr)' }, columnGap: 2, rowGap: 1, mt: 1 }}>
        <Stack spacing={0.75}>{dato(tx('Cliente', 'Customer'), i.cliente || '—')}{dato(tx('Ubicación', 'Location'), ubicacionDe(i, tx))}</Stack>
        <Stack spacing={0.75}>{dato(tx('Ingeniero', 'Engineer'), i.ingeniero || tx('Sin asignar', 'Unassigned'))}{dato(tx('Mesa de apoyo', 'Desk support'), i.mesaApoyo || '—')}</Stack>
        <Stack spacing={0.75}>{dato(tx('Tiempo abierto', 'Time open'), minutosTexto(i.minutosAbierto))}{dato(tx('En atención', 'In progress'), minutosTexto(i.minutosAtencion))}</Stack>
        <Box sx={{ gridColumn: { xs: '1 / -1', lg: 'auto' } }}><LineaTiempo incidente={i} /></Box>
      </Box>
    </Box>
  );
}

// agrupada (supervisor): por estatus, con detalle abajo. Sin ella (distribuidor): filtros por segmento
function TablaTrabajo({ incidentes, onAsignar, onVer, onEditar, asignandoId, agrupada, busquedaInicial = '', seleccionInicial = null }) {
  const tx = useTx();
  const { preferences } = usePreferences();
  const locale = preferences?.idioma === 'en-US' ? 'en-US' : 'es-MX';
  const [segmento, setSegmento] = useState(agrupada ? 'todos' : 'abiertos');
  const [cerrados, setCerrados] = useState(() => new Set(incidentes.some((i) => i.id === seleccionInicial && i.estatus === 'FINALIZADO') ? [] : ['FINALIZADO']));
  const [seleccionId, setSeleccionId] = useState(seleccionInicial);
  const seleccion = agrupada ? incidentes.find((i) => i.id === seleccionId) : null;
  const filaInicial = useRef(null);
  useEffect(() => { filaInicial.current?.scrollIntoView({ block: 'center' }); }, []);
  const alternarGrupo = (g) => setCerrados((prev) => {
    const next = new Set(prev);
    if (!next.delete(g)) next.add(g);
    return next;
  });
  const [busqueda, setBusqueda] = useState(busquedaInicial);

  const conteo = useMemo(() => Object.fromEntries(SEGMENTOS.map((s) => [s.clave, incidentes.filter(s.filtro).length])), [incidentes]);
  const visibles = useMemo(() => {
    const seg = SEGMENTOS.find((s) => s.clave === segmento);
    const q = busqueda.trim().toLowerCase();
    return incidentes.filter((i) => seg.filtro(i)
      && (!q || [i.folio, i.task, i.resumen, i.sitio, i.cliente, i.ingeniero].some((v) => safeText(v).toLowerCase().includes(q))));
  }, [incidentes, segmento, busqueda]);

  const columnas = useMemo(() => [
    { clave: 'folio', titulo: tx('Incidente', 'Incident'), valor: (i) => i.folio },
    { clave: 'prioridad', titulo: tx('Prior.', 'Prio.'), valor: (i) => i.prioridad, filtrable: true },
    { clave: 'task', titulo: 'Task', valor: (i) => i.task },
    { clave: 'cliente', titulo: tx('Cliente', 'Customer'), valor: (i) => i.cliente, filtrable: true },
    { clave: 'ism', titulo: 'ISM/MESA', valor: (i) => i.ingeniero, filtrable: true },
    ...(agrupada ? [] : [{ clave: 'estatus', titulo: tx('Estatus', 'Status'), valor: (i) => tx(ESTATUS_INC[i.estatus]?.label, ESTATUS_INC[i.estatus]?.en), filtrable: true }]),
    { clave: 'demora', titulo: tx('Demora', 'Delay'), valor: (i) => i.demoraMin },
    { clave: 'inicio', titulo: tx('Inicio / Fin', 'Start / End'), valor: (i) => i.atencion },
    { clave: 'abierto', titulo: tx('Abierto', 'Open'), valor: (i) => i.minutosAbierto },
    { clave: 'acciones', titulo: '' },
  ], [tx, agrupada]);
  const tabla = useTabla(visibles, columnas);
  // Al buscar o filtrar se abren todos los grupos para no esconder resultados
  const filtrando = Boolean(busqueda.trim()) || Object.values(tabla.filtros).some((v) => v != null);

  return (
    <Box sx={{ ...cardSx, display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: { xs: 420, lg: 0 } }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', px: 2, py: 1.25, flexWrap: 'wrap', rowGap: 1 }}>
        <Titulo sub={agrupada ? null : tx('Pendientes primero, por prioridad', 'Pending first, by priority')}>{tx('Incidentes y onsites', 'Incidents and onsites')}</Titulo>
        <Box sx={{ flex: 1 }} />
        {!agrupada && <Stack direction="row" sx={{ bgcolor: '#F1F4F8', borderRadius: 2, p: 0.4 }}>
          {SEGMENTOS.map((s) => (
            <Box key={s.clave} component="button" type="button" onClick={() => setSegmento(s.clave)} sx={segSx(segmento === s.clave)}>
              {tx(s.label, s.en)} {conteo[s.clave]}
            </Box>
          ))}
        </Stack>}
        <Box sx={{ ...buscadorSx, width: agrupada ? 250 : 160 }}>
          <SearchOutlined sx={{ fontSize: 16, color: C.faint }} />
          <InputBase type="search" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder={tx('Incidente, task o cliente', 'Incident, task or customer')} sx={{ fontSize: '0.76rem', flex: 1 }} />
        </Box>
      </Stack>

      <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
        <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              {columnas.map((c) => <ThTabla key={c.clave} col={c} tabla={tabla} sx={thSx}>{c.titulo}</ThTabla>)}
            </tr>
          </thead>
          <tbody>
            {(agrupada ? GRUPOS : [null]).map((g) => {
              const filas = g ? tabla.visibles.filter((i) => i.estatus === g.estatus) : tabla.visibles;
              const abierto = !g || filtrando || !cerrados.has(g.estatus);
              return (
              <Fragment key={g?.estatus || 'todos'}>
              {g && (
                <tr>
                  <Box component="td" colSpan={columnas.length} sx={{ p: 0, bgcolor: C.soft, borderBottom: `1px solid ${C.border}` }}>
                    <Box component="button" type="button" aria-expanded={abierto} onClick={() => alternarGrupo(g.estatus)}
                      sx={{ display: 'flex', alignItems: 'center', gap: 1, width: '100%', px: 1.25, py: 0.6, border: 0, bgcolor: 'transparent', cursor: 'pointer', font: 'inherit', fontSize: '0.8rem', fontWeight: 700, color: C.text, '&:focus-visible': { outline: `2px solid ${C.blue}`, outlineOffset: -2 } }}>
                      <NavigateNext sx={{ fontSize: 18, color: C.navy, transform: abierto ? 'rotate(90deg)' : 'none' }} />
                      <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: ESTATUS_INC[g.estatus].color }} />
                      {tx(g.label, g.en)}
                      <Box component="span" sx={{ fontWeight: 600, color: C.muted }}>{filas.length}</Box>
                    </Box>
                  </Box>
                </tr>
              )}
              {abierto && filas.map((i) => {
              const color = colorTiempo(i);
              return (
                <Box component="tr" key={i.id} ref={i.id === seleccionInicial ? filaInicial : undefined}
                  onClick={agrupada ? () => setSeleccionId((id) => (id === i.id ? null : i.id)) : undefined}
                  sx={{ '&:hover': { bgcolor: C.soft }, ...(agrupada && { cursor: 'pointer', '& > td': { py: 0.45 } }), ...(seleccion?.id === i.id && { '&, &:hover': { bgcolor: '#DCEBF2' } }) }}>
                  <Box component="td" sx={tdSx}>
                    <Box {...(agrupada ? { component: 'button', type: 'button', 'aria-pressed': seleccion?.id === i.id } : { component: 'span' })} sx={{ display: 'block', p: 0, border: 0, bgcolor: 'transparent', textAlign: 'left', cursor: 'inherit', fontFamily: MONO, fontWeight: 700, color: C.blue, fontSize: '0.74rem', maxWidth: { lg: 96, xl: 160 }, overflow: 'hidden', textOverflow: 'ellipsis' }} title={i.folio}>{i.folio}</Box>
                  </Box>
                  <Box component="td" sx={tdSx}><ChipPrioridad prioridad={i.prioridad} /></Box>
                  <Box component="td" sx={{ ...tdSx, width: { lg: '100%' }, minWidth: { lg: 74, xl: 110 }, maxWidth: { xs: 210, lg: 0 } }}>
                    <Typography noWrap sx={{ fontFamily: MONO, fontSize: '0.76rem', fontWeight: 600, color: i.task ? C.text : C.faint }}>{i.task || '—'}</Typography>
                    <Typography noWrap title={ubicacionDe(i, tx)} sx={{ fontSize: '0.68rem', color: C.muted }}>{ubicacionDe(i, tx)}</Typography>
                  </Box>
                  <Box component="td" sx={{ ...tdSx, color: C.secondary, maxWidth: { xs: 130, lg: agrupada ? 110 : 62, xl: 150 }, overflow: 'hidden', textOverflow: 'ellipsis' }} title={i.cliente || ''}>{i.cliente || '—'}</Box>
                  <Box component="td" sx={tdSx}>
                    {i.ingeniero ? (
                      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                        <Box sx={{ display: { lg: 'none', xl: 'block' } }}><Avatar nombre={i.ingeniero} color={AVATAR_COLORES[(i.idIsm || 0) % AVATAR_COLORES.length]} size={24} /></Box>
                        <Typography noWrap sx={{ fontSize: '0.78rem', maxWidth: { xs: 130, lg: agrupada ? 120 : 64, xl: 130 } }} title={i.ingeniero}>{i.ingeniero}</Typography>
                      </Stack>
                    ) : i.estatus === 'FINALIZADO' ? (
                      <Typography sx={{ fontSize: '0.76rem', color: C.faint }}>—</Typography>
                    ) : (
                      <Button
                        size="small" variant="contained" disableElevation
                        disabled={asignandoId === i.id}
                        onClick={(e) => { e.stopPropagation(); onAsignar(e.currentTarget, i); }}
                        sx={{ height: 24, px: 1.25, minWidth: 0, fontSize: '0.72rem', fontWeight: 700, bgcolor: C.navy, '&:hover': { bgcolor: C.navyDark } }}
                      >
                        {asignandoId === i.id ? <CircularProgress size={12} color="inherit" /> : `${tx('Asignar', 'Assign')} ▾`}
                      </Button>
                    )}
                  </Box>
                  {!agrupada && <Box component="td" sx={tdSx}><ChipEstatusInc estatus={i.estatus} /></Box>}
                  <Box component="td" sx={tdSx}><Demora incidente={i} /></Box>
                  <Box component="td" sx={tdSx} title={tx('Inicio y fin de la atención', 'Work start and end')}>
                    <Typography sx={{ fontSize: '0.74rem', lineHeight: 1.35, color: i.atencion ? C.text : C.faint }}>{horaCorta(i.atencion, locale)}</Typography>
                    <Typography sx={{ fontSize: '0.74rem', lineHeight: 1.35, color: i.finalizado ? C.text : C.faint }}>{horaCorta(i.finalizado, locale)}</Typography>
                  </Box>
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
                  <Box component="td" sx={{ ...tdSx, px: 0.5, textAlign: 'right' }}>
                    {!agrupada && <IconButton size="small" onClick={() => onVer(i)} title={tx('Ver detalle', 'View details')}><VisibilityOutlined sx={{ fontSize: 16 }} /></IconButton>}
                    <IconButton size="small" onClick={(e) => { e.stopPropagation(); onEditar(i); }} title={tx('Editar', 'Edit')}><EditOutlined sx={{ fontSize: 16 }} /></IconButton>
                  </Box>
                </Box>
              );
              })}
              </Fragment>
              );
            })}
          </tbody>
        </Box>
        {tabla.visibles.length === 0 && (
          <Typography sx={{ textAlign: 'center', py: 6, fontSize: '0.82rem', color: C.muted }}>
            {incidentes.length === 0
              ? tx('No hay incidentes abiertos ni cerrados hoy.', 'No incidents open or closed today.')
              : tx('Ningún incidente coincide con el filtro.', 'No incident matches the filter.')}
          </Typography>
        )}
      </Box>
      {seleccion && <PanelDetalle incidente={seleccion} onVer={onVer} onEditar={onEditar} onCerrar={() => setSeleccionId(null)} />}
    </Box>
  );
}

// ocupados solo se muestra al distribuidor
function LibresEnMesa({ libres, ocupados, onElegir }) {
  const tx = useTx();
  return (
    <Box sx={{ ...cardSx, px: 2, py: 1.5, display: 'flex', flexDirection: 'column', minHeight: 0, flex: { lg: 1 } }}>
      <Stack direction="row" sx={{ alignItems: 'flex-start', justifyContent: 'space-between' }}>
        <Titulo sub={tx('Más tiempo esperando primero · clic para asignar', 'Longest waiting first · click to assign')}>{tx('Disponibles en mesa', 'Available at desk')}</Titulo>
        <Box sx={{ px: 1, py: 0.25, borderRadius: 999, bgcolor: '#E8F1FB', color: C.blue, fontSize: '0.7rem', fontWeight: 700 }}>{libres.length}</Box>
      </Stack>
      <Box sx={{ mt: 1, flex: 1, minHeight: 0, overflow: 'auto' }}>
        {libres.length === 0 && (
          <Typography sx={{ py: 4, textAlign: 'center', fontSize: '0.8rem', color: C.muted }}>{tx('Nadie libre en mesa en este momento.', 'Nobody free at desk right now.')}</Typography>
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
                {tx('En mesa', 'At desk')} · {minutosTexto(l.minutosEnMesa)}{l.actividad ? ` · ${l.actividad}` : ''}
              </Typography>
            </Box>
            <Typography sx={{ fontSize: '0.68rem', color: C.muted, whiteSpace: 'nowrap' }}>{l.finalizadosHoy} {tx('hoy', 'today')}</Typography>
          </Stack>
        ))}
        {ocupados?.length > 0 && (
          <Box sx={{ mt: 1.5 }}>
            <Etiqueta>{tx('Ocupados', 'Busy')} · {ocupados.length}</Etiqueta>
            {ocupados.map((o) => {
              const s = ESTATUS_ISM[o.estatus];
              return (
                <Stack key={o.id} direction="row" spacing={1.1} sx={{ alignItems: 'center', py: 0.7, borderBottom: `1px solid ${C.track}` }}>
                  <Avatar nombre={o.nombre} color={[C.track, C.muted]} size={28} />
                  <Box sx={{ minWidth: 0, flex: 1 }}>
                    <Typography noWrap sx={{ fontSize: '0.8rem', fontWeight: 600, color: C.secondary }}>{o.nombre}</Typography>
                    <Typography noWrap sx={{ fontSize: '0.68rem', color: C.muted }}>
                      {s ? `${tx(s.label, s.en)} · ${minutosTexto(o.minutosEnEstatus)}` : tx('Sin reportar', 'Unreported')}
                    </Typography>
                  </Box>
                  {o.folio && <Typography noWrap sx={{ fontFamily: MONO, fontSize: '0.68rem', fontWeight: 700, color: C.blue, maxWidth: 100 }}>{o.folio}</Typography>}
                </Stack>
              );
            })}
          </Box>
        )}
      </Box>
    </Box>
  );
}

/* ===================== Historial (todos los incidentes) ===================== */
function VistaHistorial({ onVer, onEditar, revision, puedeExportar, busquedaInicial = '' }) {
  const tx = useTx();
  const { preferences } = usePreferences();
  const locale = preferences?.idioma === 'en-US' ? 'en-US' : 'es-MX';
  const [lista, setLista] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [busqueda, setBusqueda] = useState(busquedaInicial);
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
        setError(err.response?.data?.message || tx('No fue posible cargar el historial.', 'Could not load the history.'));
        setCargando(false);
      },
    );
    return () => { vigente = false; };
  }, [revision, tx]);

  const formatoFecha = useMemo(() => new Intl.DateTimeFormat(locale, { day: '2-digit', month: 'short', year: 'numeric' }), [locale]);
  const fecha = (f) => {
    if (!f) return '—';
    const d = new Date(`${f}T12:00:00`);
    return Number.isNaN(d.getTime()) ? f : formatoFecha.format(d);
  };

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return lista.filter((i) => (!estatus || normalizarEstatus(i.estatus) === estatus)
      && (!q || [i.folio, i.task, i.resumen, i.cliente, i.ismMesa].some((v) => safeText(v).toLowerCase().includes(q))));
  }, [lista, busqueda, estatus]);

  const columnas = useMemo(() => [
    { clave: 'fecha', titulo: tx('Fecha', 'Date'), valor: (i) => i.fechaCreado || i.fecha },
    { clave: 'folio', titulo: tx('Incidente', 'Incident'), valor: (i) => i.folio },
    { clave: 'prioridad', titulo: tx('Prior.', 'Prio.'), valor: (i) => safeText(i.prioridad).toUpperCase(), filtrable: true },
    { clave: 'task', titulo: 'Task', valor: (i) => i.task },
    { clave: 'cliente', titulo: tx('Cliente', 'Customer'), valor: (i) => i.cliente, filtrable: true },
    { clave: 'ism', titulo: 'ISM/MESA', valor: (i) => i.ismMesa, filtrable: true },
    { clave: 'estatus', titulo: tx('Estatus', 'Status'), valor: (i) => tx(ESTATUS_INC[normalizarEstatus(i.estatus)].label, ESTATUS_INC[normalizarEstatus(i.estatus)].en), filtrable: true },
    { clave: 'demora', titulo: tx('Demora', 'Delay'), valor: (i) => i.demoraMin },
    { clave: 'inicio', titulo: tx('Inicio', 'Start'), valor: (i) => i.fechaAtencion },
    { clave: 'fin', titulo: tx('Fin', 'End'), valor: (i) => i.fechaFinalizado },
    { clave: 'duracion', titulo: tx('Duración', 'Duration'), valor: (i) => i.duracionMinutos || null },
    { clave: 'acciones', titulo: '' },
  ], [tx]);
  const tabla = useTabla(filtrados, columnas);

  const totalPaginas = Math.max(1, Math.ceil(tabla.visibles.length / HISTORIAL_POR_PAGINA));
  const paginaActual = Math.min(pagina, totalPaginas);
  const visibles = tabla.visibles.slice((paginaActual - 1) * HISTORIAL_POR_PAGINA, paginaActual * HISTORIAL_POR_PAGINA);

  const exportar = async () => {
    const { descargarExcel } = await import('../utils/excel');
    descargarExcel(
      `incidentes_historial_${new Date().toISOString().slice(0, 10)}.xlsx`,
      'Historial',
      ['Fecha', 'Incidente', 'Prioridad', 'Task', 'Resumen', 'Cliente', 'ISM/MESA', 'Estatus', 'Demora en atención (min)', 'Inicio de atención', 'Fin', 'Duración (min)', 'Cause code'],
      tabla.visibles.map((i) => [i.fecha, i.folio, i.prioridad, i.task || '', i.resumen, i.cliente || '', i.ismMesa || 'Sin asignar', ESTATUS_INC[normalizarEstatus(i.estatus)].label, i.demoraMin ?? '', (i.fechaAtencion || '').replace('T', ' '), (i.fechaFinalizado || '').replace('T', ' '), i.duracionMinutos || '', i.causeCode || '']),
    );
  };

  const aDetalle = (i) => ({
    id: i.id, folio: i.folio, task: i.task, causeCode: i.causeCode, resumen: i.resumen, descripcion: i.descripcion, prioridad: i.prioridad,
    sitio: i.nombreSitio, cliente: i.cliente, ingeniero: i.ismMesa, idIsm: i.idIsmMesa, estatus: normalizarEstatus(i.estatus),
    idDistribuidorApoyo: i.idDistribuidorApoyo, distribuidorApoyo: i.distribuidorApoyo,
    idMesaApoyo: i.idMesaApoyo, mesaApoyo: i.mesaApoyo, mesaApoyoEstatus: i.mesaApoyoEstatus,
    creado: i.fechaCreado, atencion: i.fechaAtencion, finalizado: i.fechaFinalizado,
  });

  return (
    <Box sx={{ ...cardSx, display: 'flex', flexDirection: 'column', flex: { lg: 1 }, minHeight: { xs: 420, lg: 0 } }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', px: 2, py: 1.25, flexWrap: 'wrap', rowGap: 1 }}>
        <Titulo sub={tx(`${tabla.visibles.length} de ${lista.length} incidentes registrados`, `${tabla.visibles.length} of ${lista.length} logged incidents`)}>{tx('Historial de incidentes', 'Incident history')}</Titulo>
        <Box sx={{ flex: 1 }} />
        <Select size="small" value={estatus} displayEmpty onChange={(e) => { setEstatus(e.target.value); setPagina(1); }} sx={selectSx}>
          <MenuItem value="">{tx('Estatus: todos', 'Status: all')}</MenuItem>
          {Object.entries(ESTATUS_INC).map(([k, v]) => <MenuItem key={k} value={k}>{tx(v.label, v.en)}</MenuItem>)}
        </Select>
        <Box sx={{ ...buscadorSx, width: 220 }}>
          <SearchOutlined sx={{ fontSize: 16, color: C.faint }} />
          <InputBase value={busqueda} onChange={(e) => { setBusqueda(e.target.value); setPagina(1); }} placeholder={tx('Incidente, task, cliente o ISM', 'Incident, task, customer or ISM')} sx={{ fontSize: '0.76rem', flex: 1 }} />
        </Box>
        {puedeExportar && (
          <Button size="small" variant="outlined" onClick={exportar} startIcon={<DownloadOutlined sx={{ fontSize: 15 }} />}
            sx={{ height: 30, fontSize: '0.74rem', fontWeight: 600, borderColor: C.border, color: C.navy }}>
            {tx('Exportar Excel', 'Export to Excel')}
          </Button>
        )}
      </Stack>
      {error && <Alert severity="error" sx={{ mx: 2, mb: 1 }}>{error}</Alert>}
      <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
        {cargando ? (
          <Box sx={{ display: 'grid', placeItems: 'center', py: 8 }}><CircularProgress size={26} /></Box>
        ) : (
          <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                {columnas.map((c) => <ThTabla key={c.clave} col={c} tabla={tabla} sx={thSx}>{c.titulo}</ThTabla>)}
              </tr>
            </thead>
            <tbody>
              {visibles.map((i) => (
                <Box component="tr" key={i.id} sx={{ '&:hover': { bgcolor: C.soft } }}>
                  <Box component="td" sx={{ ...tdSx, color: C.muted }}>{fecha(i.fecha)}</Box>
                  <Box component="td" sx={{ ...tdSx, fontFamily: MONO, fontWeight: 700, color: C.blue, fontSize: '0.74rem' }}>{i.folio}</Box>
                  <Box component="td" sx={tdSx}><ChipPrioridad prioridad={safeText(i.prioridad).toUpperCase()} /></Box>
                  <Box component="td" sx={{ ...tdSx, fontFamily: MONO, fontWeight: 600, fontSize: '0.76rem', color: i.task ? C.text : C.faint }}>{i.task || '—'}</Box>
                  <Box component="td" sx={{ ...tdSx, color: C.secondary, maxWidth: { lg: 130, xl: 200 }, overflow: 'hidden', textOverflow: 'ellipsis' }} title={i.cliente || ''}>{i.cliente || '—'}</Box>
                  <Box component="td" sx={tdSx}>{i.ismMesa || <Box component="span" sx={{ color: C.faint }}>{tx('Sin asignar', 'Unassigned')}</Box>}</Box>
                  <Box component="td" sx={tdSx}><ChipEstatusInc estatus={normalizarEstatus(i.estatus)} /></Box>
                  <Box component="td" sx={tdSx}><Demora incidente={{ ...i, estatus: normalizarEstatus(i.estatus), prioridad: safeText(i.prioridad).toUpperCase(), atencion: i.fechaAtencion }} /></Box>
                  <Box component="td" sx={{ ...tdSx, color: i.fechaAtencion ? C.text : C.faint }}>{horaCorta(i.fechaAtencion, locale)}</Box>
                  <Box component="td" sx={{ ...tdSx, color: i.fechaFinalizado ? C.text : C.faint }}>{horaCorta(i.fechaFinalizado, locale)}</Box>
                  <Box component="td" sx={tdSx}>{i.duracionMinutos ? minutosTexto(i.duracionMinutos) : '—'}</Box>
                  <Box component="td" sx={{ ...tdSx, textAlign: 'right' }}>
                    <IconButton size="small" onClick={() => onVer(aDetalle(i))} title={tx('Ver detalle', 'View details')}><VisibilityOutlined sx={{ fontSize: 16 }} /></IconButton>
                    <IconButton size="small" onClick={() => onEditar(aDetalle(i))} title={tx('Editar', 'Edit')}><EditOutlined sx={{ fontSize: 16 }} /></IconButton>
                  </Box>
                </Box>
              ))}
            </tbody>
          </Box>
        )}
        {!cargando && visibles.length === 0 && (
          <Typography sx={{ textAlign: 'center', py: 6, fontSize: '0.82rem', color: C.muted }}>{tx('Sin incidentes que mostrar.', 'No incidents to show.')}</Typography>
        )}
      </Box>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'flex-end', px: 2, py: 0.75, borderTop: `1px solid ${C.border}` }}>
        <Typography sx={{ fontSize: '0.72rem', color: C.muted }}>{tx(`Página ${paginaActual} de ${totalPaginas}`, `Page ${paginaActual} of ${totalPaginas}`)}</Typography>
        <IconButton size="small" disabled={paginaActual <= 1} onClick={() => setPagina(paginaActual - 1)}><NavigateBefore fontSize="small" /></IconButton>
        <IconButton size="small" disabled={paginaActual >= totalPaginas} onClick={() => setPagina(paginaActual + 1)}><NavigateNext fontSize="small" /></IconButton>
      </Stack>
    </Box>
  );
}

/* ===================== Página ===================== */
export default function OnsiteDistributionPage() {
  const tx = useTx();
  const esDistribuidor = usuarioEsDistribuidor();
  const [searchParams, setSearchParams] = useSearchParams();
  // El distribuidor solo ve lo que está en curso
  const vista = !esDistribuidor && searchParams.get('vista') === 'historial' ? 'historial' : 'curso';
  // Encargos de otras vistas: { cliente } desde Clientes; { incidente }, { historial } o { crear } desde la barra superior
  const [encargo, setEncargo] = useState({ n: 0 });

  const [datosServidor, setDatos] = useState(null);
  const [tecnicos, setTecnicos] = useState([]);
  const [alertas, setAlertas] = useState([]);
  const [aviso, setAviso] = useState(null);
  const [error, setError] = useState('');
  const [actualizado, setActualizado] = useState(null);
  // Los contadores de minutos avanzan con un reloj local, sin consultar al servidor
  const datos = useRelojLocal(datosServidor, actualizado);
  const vistas = useRef(null);

  // Asignación
  const [menuAsignar, setMenuAsignar] = useState(null); // { anchor, incidente }
  const [menuPendientes, setMenuPendientes] = useState(null); // { anchor, ingeniero }
  const [asignandoId, setAsignandoId] = useState(null);

  // Modales
  const [modalDetalle, setModalDetalle] = useState(null);
  const [formulario, setFormulario] = useState(null); // { incidente } · null = cerrado
  const [revision, setRevision] = useState(0); // recarga el historial después de guardar
  const [mensaje, setMensaje] = useState(null);

  useEncargo(useCallback((e) => {
    if (e.crear) setFormulario({ incidente: null });
    else setEncargo((prev) => ({ ...e, n: prev.n + 1 }));
  }, []));

  const aplicar = useCallback((data) => {
    const lista = calcularAlertas(data.incidentes, tx);
    if (vistas.current) {
      const nueva = lista.find((a) => !vistas.current.has(a.key));
      if (nueva && esDistribuidor) setAviso(nueva); // el supervisor no recibe avisos emergentes
    }
    vistas.current = new Set(lista.map((a) => a.key));
    setDatos(data);
    setAlertas(lista);
    setActualizado(Date.now());
    setError('');
  }, [tx, esDistribuidor]);

  const fallo = useCallback((err, silencioso) => {
    if (!silencioso) setError(err.response?.data?.message || tx('No fue posible cargar los incidentes.', 'Could not load the incidents.'));
  }, [tx]);

  const cargar = useCallback((silencioso = false) => (
    consultarIncidentes().then(aplicar, (err) => fallo(err, silencioso))
  ), [aplicar, fallo]);

  useEffect(() => {
    let vigente = true;
    consultarIncidentes().then(
      (data) => { if (vigente) aplicar(data); },
      (err) => { if (vigente) fallo(err, false); },
    );
    // El distribuidor no consulta Gestión de Usuarios: usa la lista de ISM/MESA
    api.get(esDistribuidor ? '/ingenieros' : '/usuarios?rol=ISM/MESA').then(
      (res) => {
        if (!vigente) return;
        const lista = res.data?.data || res.data || [];
        setTecnicos((Array.isArray(lista) ? lista : []).filter((t) => t && t.activo !== false && esIsmMesa(t) && getNombreUsuario(t)));
      },
      () => {},
    );
    return () => { vigente = false; };
  }, [aplicar, fallo, esDistribuidor]);

  useEnVivo(useCallback(() => { if (vista === 'curso') cargar(true); else setRevision((n) => n + 1); }, [cargar, vista]));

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
      await api.put(`/incidentes/${incidenteId}`, { idIsmAsignado: ingenieroId });
      const inc = datos?.incidentes.find((i) => i.id === incidenteId);
      const nombre = getNombreUsuario(tecnicos.find((t) => t.id === ingenieroId)) || datos?.libres.find((l) => l.id === ingenieroId)?.nombre || '';
      setMensaje({ tipo: 'success', texto: tx(`${inc?.folio || 'Incidente'} asignado${nombre ? ` a ${nombre}` : ''}.`, `${inc?.folio || 'Incident'} assigned${nombre ? ` to ${nombre}` : ''}.`) });
      await cargar(true);
    } catch (err) {
      setMensaje({ tipo: 'error', texto: err.response?.data?.message || tx('No fue posible asignar el incidente.', 'Could not assign the incident.') });
    } finally {
      setAsignandoId(null);
    }
  };

  const abrirEdicion = (incidente) => {
    setModalDetalle(null);
    setFormulario({ incidente });
  };

  const tabSx = (activa) => ({
    px: 0.25, pb: 0.75, mr: 3, border: 0, bgcolor: 'transparent', cursor: 'pointer', font: 'inherit',
    fontSize: '0.84rem', fontWeight: activa ? 700 : 500, color: activa ? C.navy : C.muted,
    borderBottom: `2px solid ${activa ? C.navy : 'transparent'}`,
  });

  const r = datos?.resumen;
  const semana = datos?.semana || [];
  const hoy = semana[semana.length - 1] || {};
  const pendientes = useMemo(() => (datos?.incidentes || []).filter((i) => i.estatus === 'PENDIENTE' && !i.ingeniero), [datos]);
  const difFinalizados = r ? r.finalizadosHoy - r.finalizadosAyer : 0;
  const sinPie = esDistribuidor; // las tarjetas del distribuidor van sin subtexto

  return (
    <DashboardLayout variant={esDistribuidor ? 'distributor' : 'supervisor'}>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, height: { lg: 'calc(100vh - 32px - var(--x-barra, 0px))' }, minHeight: { lg: 620 } }}>
        {esDistribuidor ? <PestanasDistribuidor actual="incidentes" /> : (
          <Box sx={{ display: 'flex', borderBottom: `1px solid ${C.border}`, flexShrink: 0 }}>
            <Box component="button" type="button" onClick={() => setVista('curso')} sx={tabSx(vista === 'curso')}>{tx('En curso', 'In progress')}</Box>
            <Box component="button" type="button" onClick={() => setVista('historial')} sx={tabSx(vista === 'historial')}>{tx('Historial', 'History')}</Box>
            <RepartoAutomatico onMensaje={setMensaje} />
          </Box>
        )}

        {error && (
          <Alert severity="error" icon={<ErrorOutlineOutlined />} sx={{ borderRadius: 2, flexShrink: 0 }}
            action={<Button color="inherit" size="small" onClick={() => cargar()}>{tx('Reintentar', 'Retry')}</Button>}>
            {error}
          </Alert>
        )}

        {vista === 'historial' ? (
          <VistaHistorial key={encargo.n} busquedaInicial={encargo.historial} onVer={setModalDetalle} onEditar={abrirEdicion} revision={revision} puedeExportar={!esDistribuidor} />
        ) : !datos ? (
          !error && <Box sx={{ display: 'grid', placeItems: 'center', py: 10 }}><CircularProgress size={28} /></Box>
        ) : (
          <>
            <Box className="tira-kpi" sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', md: 'repeat(4, minmax(0, 1fr))', lg: esDistribuidor ? 'repeat(6, minmax(0, 1fr)) minmax(0, 1.4fr)' : 'repeat(6, minmax(0, 1fr))' }, gap: 1.25, flexShrink: 0 }}>
              <Kpi
                label={tx('En mesa', 'At desk')} value={datos.libres.length} color={C.blue}
                serie={datos.mesaPorHora} serieTitulo={tx('Ingenieros en mesa por hora · hoy', 'Engineers at desk per hour · today')}
                foot={sinPie ? null : datos.libres.length ? tx('Listos para asignar', 'Ready to assign') : tx('Nadie libre ahora', 'Nobody free now')}
              />
              <Kpi
                label={tx('Pendientes', 'Pending')} value={r.pendientes} color={C.red}
                serie={semana.map((d) => d.creados)} serieTitulo={tx('Incidentes creados por día · últimos 7 días', 'Incidents created per day · last 7 days')}
                foot={sinPie ? null : r.criticosPendientes ? `${r.criticosPendientes} P1/P2 ${tx('sin asignar', 'unassigned')}` : `${r.creadosHoy} ${tx('creados hoy', 'created today')}`}
                footColor={r.criticosPendientes ? C.redText : C.muted}
              />
              <Kpi
                label={tx('En atención', 'In progress')} value={r.enAtencion} color={C.purple}
                serie={semana.map((d) => d.abiertos)} serieTitulo={tx('Abiertos al cierre de cada día · últimos 7 días', 'Open at end of day · last 7 days')}
                foot={sinPie ? null : r.masLargoMin != null ? `${tx('Máx.', 'Max.')} ${minutosTexto(r.masLargoMin)}` : tx('Nadie atendiendo', 'None in progress')}
              />
              <Kpi
                label={tx('Cerrados hoy', 'Closed today')} value={r.finalizadosHoy} color={C.green}
                serie={semana.map((d) => d.finalizados)} serieTitulo={tx('Finalizados por día · últimos 7 días', 'Completed per day · last 7 days')}
                foot={sinPie ? null : `${difFinalizados >= 0 ? '+' : '−'}${Math.abs(difFinalizados)} ${tx('vs ayer', 'vs yesterday')}`}
                footColor={difFinalizados >= 0 ? C.greenText : C.redText}
              />
              <Kpi
                label={tx('Respuesta', 'Response')} value={hoy.respuesta != null ? hoy.respuesta : '—'} extra={hoy.respuesta != null ? 'min' : null} color={C.orangeDark}
                serie={semana.map((d) => d.respuesta)} serieTitulo={tx('Respuesta promedio (min) por día · últimos 7 días', 'Average response (min) per day · last 7 days')}
                foot={sinPie ? null : tx('Hoy, hasta atención', 'Today, until started')}
              />
              <Kpi
                label={tx('Duración', 'Duration')} value={hoy.duracion != null ? duracionCorta(hoy.duracion) : '—'} extra={hoy.duracion != null && hoy.duracion < 60 ? 'min' : null} color="#0F7C8C"
                serie={semana.map((d) => d.duracion)} serieTitulo={tx('Duración promedio (min) por día · últimos 7 días', 'Average duration (min) per day · last 7 days')}
                foot={sinPie ? null : tx('Hoy, hasta cierre', 'Today, until closed')}
              />
              {esDistribuidor && <AccionesCard alertas={alertas} onCrear={() => setFormulario({ incidente: null })} />}
            </Box>

            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1fr) 270px', xl: 'minmax(0, 1fr) 330px' }, gap: 1.5, flex: { lg: 1 }, minHeight: { lg: 0 } }}>
              <TablaTrabajo
                incidentes={datos.incidentes}
                asignandoId={asignandoId}
                key={encargo.n}
                agrupada={!esDistribuidor}
                busquedaInicial={encargo.cliente}
                seleccionInicial={encargo.incidente}
                onAsignar={(anchor, incidente) => setMenuAsignar({ anchor, incidente })}
                onVer={setModalDetalle}
                onEditar={abrirEdicion}
              />
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, minHeight: 0 }}>
                <LibresEnMesa libres={datos.libres} ocupados={esDistribuidor ? datos.ocupados : null} onElegir={(anchor, ingeniero) => setMenuPendientes({ anchor, ingeniero })} />
                <IncidentesPorHora porHora={datos.porHora} titulo={esDistribuidor ? tx('Por hora', 'Per hour') : tx('Atenciones por hora', 'Work per hour')} escala={esDistribuidor} />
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

      <DetalleIncidente incidente={modalDetalle} onClose={() => setModalDetalle(null)} onEditar={abrirEdicion} />
      {formulario && (
        <FormularioIncidente
          incidente={formulario.incidente} tecnicos={tecnicos}
          onClose={() => setFormulario(null)} onMensaje={setMensaje}
          onGuardado={() => { cargar(true); setRevision((n) => n + 1); }}
        />
      )}
    </DashboardLayout>
  );
}
