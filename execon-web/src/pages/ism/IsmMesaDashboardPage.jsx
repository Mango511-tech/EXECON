import { CheckCircleOutlined, CloseOutlined, ErrorOutlineOutlined, PlaceOutlined, PlayArrowOutlined } from '@mui/icons-material';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  FormHelperText,
  IconButton,
  InputLabel,
  MenuItem,
  Select,
  Snackbar,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { memo, useCallback, useEffect, useRef, useState } from 'react';

import api from '../../api/client';
import { CAUSE_CODES } from '../../components/centro/causeCodes';
import { ChipEstatusInc, ChipEstatusIsm, LineaTiempo } from '../../components/centro/incidentes';
import { ESTATUS_ISM, ubicacionDe } from '../../components/centro/incidentesUtil';
import { C, MONO, PRIORIDAD, cardSx, minutosTexto } from '../../components/centro/tokens';
import { ChipPrioridad, Etiqueta, Kpi, Titulo } from '../../components/centro/ui';
import useEnVivo from '../../hooks/useEnVivo';
import useRelojLocal from '../../hooks/useRelojLocal';
import useTx from '../../hooks/useTx';
import IsmLayout from '../../layouts/IsmLayout';

const MARCA_NOTA = '[Retroalimentación]:';

// Opciones de estatus del ISM -> grupo con el que las guarda el backend (db/jornada.js).
// Proyecto y vacaciones los decide el supervisor; el backend se los rechaza al ISM.
const ACTIVIDADES = [
  ['Available', 'mesa'],
  ['Asistencia en campo', 'campo'],
  ['Lunch', 'comida'],
  ['Break', 'comida'],
  ['Atención Correo', 'mesa'],
  ['Atención Grupos de Whatsapp', 'mesa'],
  ['Atendiendo Backlog', 'mesa'],
  ['Outbound Calls', 'mesa'],
  ['Idle', 'mesa'],
  ['Offline', 'offline'],
];
// Ingeniero de campo (ICM). Proyecto y vacaciones también los pone el supervisor.
const ACTIVIDADES_ICM = [
  ['En campo', 'campo'],
  ['En traslado', 'campo'],
  ['Comida', 'comida'],
  ['Break', 'comida'],
  ['Offline', 'offline'],
];
const TODAS = [...ACTIVIDADES, ...ACTIVIDADES_ICM];
// El sistema también cambia el estatus (al asignar o concluir) y guarda otra etiqueta
const ACTIVIDAD_POR_ESTATUS = { mesa: 'Available', campo: 'Asistencia en campo', comida: 'Lunch' };
const ACTIVIDAD_POR_ESTATUS_ICM = { campo: 'En campo', comida: 'Comida' };
// Sin la columna actividad (antes de la migración 009) el historial solo trae el estatus de la BD

const panelSx = { ...cardSx, display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 0, overflow: 'hidden' };
const botonSx = { bgcolor: C.navy, fontWeight: 700, textTransform: 'none', '&:hover': { bgcolor: '#002642' } };
const concluirSx = { ...botonSx, bgcolor: C.greenText, '&:hover': { bgcolor: '#0A5F34' } };
const vacioSx = { textAlign: 'center', px: 2, py: 5, fontSize: '0.8rem', color: C.muted };

const horaDe = (ms) => new Date(ms).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
// Título corto de un incidente: su task de Ivanti; los anteriores sin task muestran su resumen.
const tituloTask = (i) => (i.task ? `Task ${i.task}` : i.resumen);


const fechaCorta = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)} ${iso.slice(11, 16)}` : '—');
const porIniciar = (i) => i.estatus === 'PENDIENTE' || (i.estatus === 'EN ATENCION' && !i.atencion);

// Mismo criterio que ven supervisor y distribuidor
function estatusVisible({ estatus, entradaMs, salidaMs }, plan) {
  if (plan === 'VACACIONES') return 'vacaciones';
  if (estatus !== 'sin_reportar') return estatus;
  if (entradaMs) return salidaMs ? 'terminada' : 'offline';
  return plan === 'PROYECTO' ? 'proyecto' : estatus;
}

function getUsuario() {
  try {
    return JSON.parse(sessionStorage.getItem('execon_usuario') || 'null') || {};
  } catch {
    return {};
  }
}
const getUsuarioId = () => getUsuario().id;
const esPerfilIcm = () => String(getUsuario().rol || '').trim().toLowerCase() === 'icm';

// Reloj aislado: solo este texto se redibuja cada segundo
const Reloj = memo(function Reloj({ desde, hasta, metaMin }) {
  const tx = useTx();
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    if (!desde || hasta) return undefined;
    const id = setInterval(() => { if (!document.hidden) setAhora(Date.now()); }, 1000);
    return () => clearInterval(id);
  }, [desde, hasta]);
  const s = desde ? Math.max(0, Math.floor(((hasta || ahora) - desde) / 1000)) : 0;
  const dos = (n) => String(n).padStart(2, '0');
  const pct = Math.min(100, Math.round((s / 60 / metaMin) * 100));
  const faltan = metaMin - Math.floor(s / 60);
  return (
    <Box>
      <Stack direction="row" sx={{ alignItems: 'baseline', justifyContent: 'space-between', mt: 1 }}>
        <Typography sx={{ fontFamily: MONO, fontSize: '1.55rem', fontWeight: 800, lineHeight: 1.1, color: desde ? C.text : C.faint }}>
          {dos(Math.floor(s / 3600))}:{dos(Math.floor(s / 60) % 60)}:{dos(s % 60)}
        </Typography>
        <Typography sx={{ fontSize: '0.74rem', fontWeight: 700, color: C.muted }}>{pct}%</Typography>
      </Stack>
      <Box sx={{ height: 6, borderRadius: 3, bgcolor: C.track, overflow: 'hidden', mt: 0.9 }}>
        <Box sx={{ width: `${pct}%`, height: '100%', bgcolor: C.green }} />
      </Box>
      <Typography sx={{ fontSize: '0.69rem', color: C.muted, mt: 0.6 }}>
        {hasta && `${tx('Salida', 'Out')} ${horaDe(hasta)} · `}
        {faltan > 0
          ? tx(`Faltan ${minutosTexto(faltan)} de ${metaMin / 60} h`, `${minutosTexto(faltan)} left of ${metaMin / 60} h`)
          : tx(`Jornada de ${metaMin / 60} h cumplida`, `${metaMin / 60} h shift completed`)}
      </Typography>
    </Box>
  );
});

// Tiempo que corre en vivo (cada segundo) desde un instante
const Transcurrido = memo(function Transcurrido({ desde, hasta, sx }) {
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    if (!desde || hasta) return undefined;
    const id = setInterval(() => { if (!document.hidden) setAhora(Date.now()); }, 1000);
    return () => clearInterval(id);
  }, [desde, hasta]);
  const s = desde ? Math.max(0, Math.floor(((hasta || ahora) - desde) / 1000)) : 0;
  const dos = (n) => String(n).padStart(2, '0');
  return <Typography sx={{ fontFamily: MONO, fontWeight: 700, ...sx }}>{dos(Math.floor(s / 3600))}:{dos(Math.floor(s / 60) % 60)}:{dos(s % 60)}</Typography>;
});

// Tramos del día (historial_estatus): cada cambio de estatus abre uno nuevo y cierra el anterior.
// Devuelve el tiempo de cada actividad por separado (no se juntan las que comparten estatus).
function tiempoPorActividad(tramos, finMs) {
  const total = new Map();
  tramos.forEach((t, k) => {
    const nombre = t.actividad || ESTATUS_ISM[t.estatus]?.label || t.estatus;
    if (t.estatus === 'sin_reportar' && t.actividad !== 'Offline') return; // jornada terminada
    const fin = tramos[k + 1]?.desdeMs ?? finMs;
    const ms = Math.max(0, fin - t.desdeMs);
    const grupo = TODAS.find(([n]) => n === nombre)?.[1] || t.estatus;
    total.set(nombre, { nombre, grupo, ms: (total.get(nombre)?.ms || 0) + ms });
  });
  return [...total.values()].sort((a, b) => b.ms - a.ms);
}

function MiEstatus({ jornada, plan, metaMin, activa, opciones, tramos, bloqueado, guardando, onCambiar }) {
  const tx = useTx();
  // Reloj de 30 s para el resumen por estatus (el tramo actual corre aparte, por segundo)
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => { if (!document.hidden) setAhora(Date.now()); }, 30000);
    return () => clearInterval(id);
  }, []);
  const { entradaMs, salidaMs, estatus } = jornada;
  const visible = estatusVisible(jornada, plan);
  const delSupervisor = ['proyecto', 'vacaciones'].includes(visible);
  const terminada = Boolean(entradaMs && salidaMs);
  const ultimo = tramos[tramos.length - 1];
  const desdeActual = ultimo && !terminada && estatus !== 'vacaciones' ? ultimo.desdeMs : null;
  const resumen = tiempoPorActividad(tramos, salidaMs || ahora);
  const max = Math.max(1, ...resumen.map((r) => r.ms));
  const horas = (ms) => minutosTexto(Math.round(ms / 60000));
  const terminar = () => {
    if (window.confirm(tx('¿Terminar tu jornada de hoy? Se registrará tu hora de salida.', 'End your shift for today? Your clock-out time will be recorded.'))) onCambiar('Terminar jornada');
  };
  return (
    <Box sx={panelSx}>
      <Box sx={{ px: 2, pt: 1.5, pb: 1.25, borderBottom: `1px solid ${C.track}` }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
          <Titulo sub={entradaMs ? `${tx('Entrada', 'In')} ${horaDe(entradaMs)}` : tx('Sin entrada hoy', 'No clock-in today')}>
            {tx('Mi jornada', 'My shift')}
          </Titulo>
          <ChipEstatusIsm estatus={visible} />
        </Stack>
        <Reloj desde={entradaMs} hasta={salidaMs} metaMin={metaMin} />
      </Box>
      <Box sx={{ px: 2, py: 1.25, flex: 1, minHeight: 0, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 1.25 }}>
        {delSupervisor && (
          <Box sx={{ px: 1, py: 0.75, borderRadius: 1.5, border: `1px solid ${ESTATUS_ISM[visible].color}`, bgcolor: ESTATUS_ISM[visible].bg }}>
            <Typography sx={{ fontSize: '0.78rem', fontWeight: 700, color: ESTATUS_ISM[visible].color }}>{tx(ESTATUS_ISM[visible].label, ESTATUS_ISM[visible].en)}</Typography>
            <Typography sx={{ fontSize: '0.68rem', color: C.muted }}>{tx('Lo asigna tu supervisor', 'Set by your supervisor')}</Typography>
          </Box>
        )}
        <Box>
          <Etiqueta>{tx('Mi estatus', 'My status')}</Etiqueta>
          <Select
            fullWidth size="small" displayEmpty value={activa || ''} disabled={bloqueado || Boolean(guardando)}
            onChange={(e) => onCambiar(e.target.value)}
            renderValue={(v) => {
              if (!v) return <Box component="span" sx={{ color: C.muted }}>{terminada ? tx('Elige un estatus para reanudar', 'Choose a status to resume') : tx('Elige un estatus para registrar tu entrada', 'Choose a status to clock in')}</Box>;
              const g = TODAS.find(([n]) => n === v)?.[1];
              return (
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                  <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: ESTATUS_ISM[g]?.color || C.muted, flexShrink: 0 }} />
                  <span>{v}</span>
                  {guardando && <CircularProgress size={12} />}
                </Stack>
              );
            }}
            sx={{ mt: 0.5, fontSize: '0.82rem', fontWeight: 600, bgcolor: '#FFFFFF', '& .MuiSelect-select': { py: 0.85 } }}
          >
            {opciones.map(([nombre, grupo]) => (
              <MenuItem key={nombre} value={nombre} sx={{ fontSize: '0.8rem', gap: 1 }}>
                <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: ESTATUS_ISM[grupo].color, flexShrink: 0 }} />
                {nombre}
              </MenuItem>
            ))}
          </Select>
          {bloqueado && <Typography sx={{ mt: 0.5, fontSize: '0.7rem', color: '#B45309' }}>{tx('Concluye tu onsite para cambiar de estatus.', 'Complete your onsite to change status.')}</Typography>}
        </Box>
        {desdeActual && activa && (
          <Stack direction="row" sx={{ alignItems: 'baseline', justifyContent: 'space-between' }}>
            <Typography sx={{ fontSize: '0.74rem', color: C.muted }}>{tx('En este estatus', 'In this status')}</Typography>
            <Transcurrido desde={desdeActual} sx={{ fontSize: '0.95rem', color: C.text }} />
          </Stack>
        )}
        <Box>
          <Etiqueta>{tx('Hoy por estatus', 'Today by status')}</Etiqueta>
          {resumen.length === 0 ? (
            <Typography sx={{ fontSize: '0.74rem', color: C.faint, mt: 0.5 }}>{tx('Aún sin registros hoy.', 'No records yet today.')}</Typography>
          ) : (
            <Stack spacing={0.75} sx={{ mt: 0.75 }}>
              {resumen.map((r) => (
                <Box key={r.nombre}>
                  <Stack direction="row" sx={{ justifyContent: 'space-between', fontSize: '0.73rem' }}>
                    <Typography noWrap sx={{ fontSize: '0.73rem', color: C.secondary, fontWeight: r.nombre === activa ? 700 : 500 }}>{r.nombre}</Typography>
                    <Typography sx={{ fontSize: '0.73rem', fontWeight: 700, color: C.text, flexShrink: 0, ml: 1 }}>{horas(r.ms)}</Typography>
                  </Stack>
                  <Box sx={{ height: 4, borderRadius: 2, bgcolor: C.track, overflow: 'hidden', mt: 0.3 }}>
                    <Box sx={{ width: `${(r.ms / max) * 100}%`, height: '100%', bgcolor: ESTATUS_ISM[r.grupo]?.color || C.muted }} />
                  </Box>
                </Box>
              ))}
            </Stack>
          )}
        </Box>
      </Box>
      <Box sx={{ px: 2, pb: 1.5 }}>
        <Button
          fullWidth size="small" variant="outlined" disabled={!entradaMs || terminada || bloqueado || Boolean(guardando)} onClick={terminar}
          sx={{ height: 32, textTransform: 'none', fontWeight: 700, fontSize: '0.76rem', color: C.redText, borderColor: '#F3C6C6', '&:hover': { borderColor: C.red, bgcolor: '#FEF2F2' } }}
        >
          {terminada ? tx(`Jornada terminada · ${horaDe(salidaMs)}`, `Shift ended · ${horaDe(salidaMs)}`) : tx('Terminar jornada', 'End shift')}
        </Button>
      </Box>
    </Box>
  );
}

// Persona con su estatus de hoy (quién apoya desde Mesa, o el ICM en sitio)
function Persona({ etiqueta, nombre, estatus }) {
  const ini = String(nombre || '?').split(/\s+/).slice(0, 2).map((p) => p[0]).join('').toUpperCase();
  return (
    <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mt: 1, px: 1, py: 0.6, bgcolor: C.soft, borderRadius: 1.5, width: 'fit-content', maxWidth: '100%' }}>
      <Box sx={{ width: 24, height: 24, borderRadius: '50%', bgcolor: C.purple, color: '#FFFFFF', fontSize: '0.62rem', fontWeight: 800, display: 'grid', placeItems: 'center', flexShrink: 0 }}>{ini}</Box>
      <Typography noWrap sx={{ fontSize: '0.76rem', color: C.secondary }}>
        <Box component="span" sx={{ fontWeight: 700, color: C.text }}>{etiqueta}</Box> {nombre}{estatus ? ` · ${estatus}` : ''}
      </Typography>
    </Stack>
  );
}

function OnsiteActual({ incidente, esIcm, guardando, onIniciar, onAbrir }) {
  const tx = useTx();
  if (!incidente) {
    return (
      <Stack direction="row" spacing={1.5} sx={{ ...cardSx, px: 2, py: 2, alignItems: 'center', flexShrink: 0 }}>
        <CheckCircleOutlined sx={{ color: C.green, fontSize: 26 }} />
        <Titulo sub={tx('Cuando te asignen una aparecerá aquí.', 'New assignments will appear here.')}>{tx('No tienes tareas en curso', 'You have no task in progress')}</Titulo>
      </Stack>
    );
  }
  const i = incidente;
  const apoyo = i.miRol === 'apoyo';
  const nuevo = !apoyo && porIniciar(i);
  return (
    <Box sx={{ ...cardSx, flexShrink: 0, px: 2, py: 1.5, borderLeft: `4px solid ${(PRIORIDAD[i.prioridad] || PRIORIDAD.P3).color}` }}>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: { sm: 'center' }, justifyContent: 'space-between' }}>
        <Box sx={{ minWidth: 0 }}>
          <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
            <Etiqueta color={nuevo ? C.orangeDark : C.purple}>{apoyo ? tx('Incidente que apoyas', 'Incident you support') : nuevo ? tx('Por aceptar', 'To accept') : tx('Tarea en curso', 'Task in progress')}</Etiqueta>
            <Typography sx={{ fontFamily: MONO, fontSize: '0.84rem', fontWeight: 800, color: C.blue }}>{i.folio}</Typography>
            <ChipPrioridad prioridad={i.prioridad} />
          </Stack>
          <Typography title={tituloTask(i)} sx={{ fontSize: '1rem', fontWeight: 700, color: C.text, mt: 0.5, lineHeight: 1.3, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{tituloTask(i)}</Typography>
          <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', mt: 0.5, color: C.muted }}>
            <PlaceOutlined sx={{ fontSize: 15 }} />
            <Typography noWrap sx={{ fontSize: '0.76rem', color: C.secondary }}>{[ubicacionDe(i, tx), i.cliente].filter(Boolean).join(' · ')}</Typography>
          </Stack>
          {apoyo && <Persona etiqueta={tx('ICM en sitio:', 'Field engineer:')} nombre={i.ingeniero || tx('Sin asignar', 'Unassigned')} estatus={i.ingenieroEstatus} />}
          {!apoyo && esIcm && i.mesaApoyo && <Persona etiqueta={tx('Te apoya en mesa:', 'Desk support:')} nombre={i.mesaApoyo} estatus={i.mesaApoyoEstatus} />}
        </Box>
        <Stack direction="row" spacing={2} sx={{ alignItems: 'center', justifyContent: 'space-between', flexShrink: 0 }}>
          <Box sx={{ textAlign: { sm: 'right' } }}>
            <Etiqueta>{nuevo ? tx('Abierto', 'Open') : esIcm ? tx('En sitio', 'On site') : tx('En atención', 'In progress')}</Etiqueta>
            <Typography sx={{ fontSize: '1.05rem', fontWeight: 800, color: C.text, whiteSpace: 'nowrap' }}>{minutosTexto(nuevo || (apoyo && porIniciar(i)) ? i.minutosAbierto : i.minutosAtencion)}</Typography>
          </Box>
          {apoyo ? (
            <Button variant="outlined" onClick={() => onAbrir(i)} sx={{ textTransform: 'none', fontWeight: 700, color: C.navy, borderColor: C.border }}>{tx('Ver detalle', 'View details')}</Button>
          ) : nuevo ? (
            <Button variant="contained" disableElevation disabled={guardando} startIcon={<PlayArrowOutlined />} onClick={() => onIniciar(i)} sx={botonSx}>{tx('Aceptar', 'Accept')}</Button>
          ) : (
            <Button variant="contained" disableElevation startIcon={<CheckCircleOutlined />} onClick={() => onAbrir(i)} sx={concluirSx}>{tx('Concluir', 'Complete')}</Button>
          )}
        </Stack>
      </Stack>
    </Box>
  );
}

function Tabla({ abiertos, apoyo, cola, esIcm, onVer }) {
  const tx = useTx();
  // Mesa: lo asignado (mientras no haya ICM), lo que apoya y la cola general. ICM: solo lo suyo.
  const vistas = [
    ['abiertos', tx('Abiertas', 'Open'), abiertos, tx('No tienes incidentes asignados.', 'You have no assigned incidents.')],
    ...(esIcm ? [] : [
      ['apoyo', tx('Que apoyo', 'Supporting'), apoyo, tx('No estás apoyando incidentes.', 'You are not supporting incidents.')],
      ['cola', tx('Cola general', 'All open'), cola, tx('No hay más incidentes abiertos.', 'No other open incidents.')],
    ]),
  ];
  const [elegida, setVista] = useState(null);
  const vista = elegida || (!abiertos.length && apoyo.length ? 'apoyo' : 'abiertos');
  const [, , filas, vacio] = vistas.find(([k]) => k === vista);
  const persona = (nombre, estatus) => (
    <>
      <Typography noWrap sx={{ fontSize: '0.77rem', color: nombre ? C.secondary : C.faint }}>{nombre || '—'}</Typography>
      {nombre && estatus && <Typography noWrap sx={{ fontSize: '0.67rem', color: C.muted }}>{estatus}</Typography>}
    </>
  );
  const historial = false; // el histórico está en Mis tareas (menú)
  const ancho = { display: { xs: 'none', md: 'table-cell' } };
  const th = { fontSize: '0.62rem', fontWeight: 700, letterSpacing: '0.05em', color: C.muted, textTransform: 'uppercase', bgcolor: C.soft, textAlign: 'left', whiteSpace: 'nowrap', px: 1.25, py: 0.8, borderBottom: `1px solid ${C.border}`, position: 'sticky', top: 0, zIndex: 1 };
  const td = { px: 1.25, py: 0.95, borderBottom: `1px solid ${C.track}`, whiteSpace: 'nowrap', fontSize: '0.77rem', color: C.secondary };
  return (
    <Box sx={{ ...panelSx, flex: 1 }}>
      <Stack direction="row" useFlexGap sx={{ alignItems: 'center', px: 2, py: 1.25, flexWrap: 'wrap', gap: 1 }}>
        <Titulo sub={vista === 'cola' ? tx('Solo consulta', 'Read only') : esIcm ? tx('Solo las que te asignaron', 'Only the ones assigned to you') : tx('Clic para ver el detalle', 'Click for details')}>{vista === 'apoyo' ? tx('Incidentes que apoyo', 'Incidents I support') : tx('Mis tareas', 'My tasks')}</Titulo>
        <Box sx={{ flex: 1 }} />
        <Stack direction="row" sx={{ bgcolor: '#F1F4F8', borderRadius: 2, p: 0.4 }}>
          {vistas.map(([k, l, lista]) => (
            <Box key={k} component="button" type="button" aria-pressed={vista === k} onClick={() => setVista(k)}
              sx={{ border: 0, cursor: 'pointer', font: 'inherit', px: 1.1, minHeight: 26, borderRadius: 1.5, fontSize: '0.74rem', fontWeight: 600, bgcolor: vista === k ? '#FFFFFF' : 'transparent', color: vista === k ? C.navy : C.muted, boxShadow: vista === k ? '0 1px 2px rgba(15,23,42,.12)' : 'none' }}>
              {l} {lista.length}
            </Box>
          ))}
        </Stack>
      </Stack>
      <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto', maxHeight: { xs: 420, lg: 'none' } }}>
        <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              <Box component="th" sx={th}>{tx('Incidente', 'Incident')}</Box>
              <Box component="th" sx={th}>{tx('Tarea', 'Task')}</Box>
              {vista === 'cola' && <Box component="th" sx={{ ...th, ...ancho }}>{tx('Ingeniero', 'Engineer')}</Box>}
              {vista === 'apoyo' && <Box component="th" sx={{ ...th, ...ancho }}>{tx('ICM en sitio', 'Field engineer')}</Box>}
              {esIcm && <Box component="th" sx={{ ...th, ...ancho }}>{tx('Te apoya (Mesa)', 'Desk support')}</Box>}
              {historial && <Box component="th" sx={{ ...th, ...ancho }}>{tx('Inicio', 'Start')}</Box>}
              {historial && <Box component="th" sx={{ ...th, ...ancho }}>{tx('Fin', 'End')}</Box>}
              {vista !== 'cola' && <Box component="th" sx={{ ...th, ...ancho }}>{tx('Estatus', 'Status')}</Box>}
              <Box component="th" sx={th}>{historial ? tx('Duración', 'Duration') : tx('Abierto', 'Open')}</Box>
            </tr>
          </thead>
          <tbody>
            {filas.map((i) => (
              <Box component="tr" key={i.id} onClick={() => onVer(i)} sx={{ cursor: 'pointer', '&:hover td': { bgcolor: C.soft } }}>
                <Box component="td" sx={td}>
                  <Stack direction={{ xs: 'column', sm: 'row' }} spacing={0.75} sx={{ alignItems: { xs: 'flex-start', sm: 'center' } }}>
                    <Box component="button" type="button" title={tx('Ver detalle', 'View details')} sx={{ border: 0, p: 0, bgcolor: 'transparent', cursor: 'pointer', fontFamily: MONO, fontSize: '0.74rem', fontWeight: 700, color: C.blue }}>{i.folio}</Box>
                    <ChipPrioridad prioridad={i.prioridad} />
                  </Stack>
                </Box>
                <Box component="td" sx={{ ...td, width: '100%', maxWidth: 0 }}>
                  <Typography noWrap sx={{ fontFamily: MONO, fontSize: '0.78rem', fontWeight: 600, color: i.task ? C.text : C.faint }}>{i.task || '—'}</Typography>
                  <Typography noWrap sx={{ fontSize: '0.69rem', color: C.muted }}>{[ubicacionDe(i, tx), i.cliente].filter(Boolean).join(' · ')}</Typography>
                </Box>
                {vista === 'cola' && <Box component="td" sx={{ ...td, ...ancho, maxWidth: 150, overflow: 'hidden', textOverflow: 'ellipsis' }}>{i.ingeniero || tx('Sin asignar', 'Unassigned')}</Box>}
                {vista === 'apoyo' && <Box component="td" sx={{ ...td, ...ancho, maxWidth: 170 }}>{persona(i.ingeniero, i.ingenieroEstatus)}</Box>}
                {esIcm && <Box component="td" sx={{ ...td, ...ancho, maxWidth: 170 }}>{persona(i.mesaApoyo, i.mesaApoyoEstatus)}</Box>}
                {historial && <Box component="td" sx={{ ...td, ...ancho }}>{fechaCorta(i.atencion)}</Box>}
                {historial && <Box component="td" sx={{ ...td, ...ancho }}>{fechaCorta(i.finalizado)}</Box>}
                {vista !== 'cola' && (
                  <Box component="td" sx={{ ...td, ...ancho }}>
                    {porIniciar(i) ? <Box component="span" sx={{ px: 1, py: 0.4, borderRadius: 999, bgcolor: '#FDF3E3', color: C.orangeDark, fontSize: '0.7rem', fontWeight: 600 }}>{tx('Por aceptar', 'To accept')}</Box> : <ChipEstatusInc estatus={i.estatus} />}
                  </Box>
                )}
                <Box component="td" sx={{ ...td, fontWeight: 700, color: C.text }}>{minutosTexto(historial ? i.duracionMin : i.minutosAbierto)}</Box>
              </Box>
            ))}
          </tbody>
        </Box>
        {filas.length === 0 && <Typography sx={vacioSx}>{vacio}</Typography>}
      </Box>
    </Box>
  );
}

// Pop-up con el mismo formato del supervisor. Montar solo mientras está abierto.
export function Detalle({ incidente: i, mio, guardando, onClose, onGuardar }) {
  const tx = useTx();
  const [nota, setNota] = useState('');
  const [causeCode, setCauseCode] = useState('');
  const [texto, ...notas] = String(i.descripcion || '').split(MARCA_NOTA).map((p) => p.trim());
  const editable = mio && i.estatus !== 'FINALIZADO';
  const concluir = editable && !porIniciar(i);
  const faltaRetro = concluir && !nota.trim();
  const dato = (l, v) => (
    <Box sx={{ minWidth: 0 }}>
      <Etiqueta>{l}</Etiqueta>
      <Typography sx={{ fontSize: '0.85rem', color: C.text, mt: 0.3 }}>{v || '—'}</Typography>
    </Box>
  );
  return (
    <Dialog open onClose={guardando ? undefined : onClose} maxWidth="sm" fullWidth slotProps={{ paper: { sx: { borderRadius: 2.5, p: { xs: 0, sm: 1 } } } }}>
      <DialogTitle sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontWeight: 800, fontSize: '1.05rem', color: C.text }}>
        {tx('Detalle del incidente', 'Incident details')}
        <IconButton size="small" disabled={guardando} onClick={onClose} aria-label={tx('Cerrar', 'Close')}><CloseOutlined fontSize="small" /></IconButton>
      </DialogTitle>
      <DialogContent dividers sx={{ borderColor: C.border }}>
        <Stack spacing={2}>
          <Stack direction="row" spacing={1.5} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
            <Typography sx={{ fontFamily: MONO, fontSize: '1.1rem', fontWeight: 800, color: C.blue }}>{i.folio}</Typography>
            <ChipPrioridad prioridad={i.prioridad} />
            <ChipEstatusInc estatus={i.estatus} />
          </Stack>
          {dato('Task', i.task ? <Box component="span" sx={{ fontFamily: MONO }}>{i.task}</Box> : null)}
          <Box>
            <Typography sx={{ fontSize: '0.95rem', fontWeight: 700, color: C.text }}>{i.resumen}</Typography>
            {texto && texto !== i.resumen && <Typography sx={{ fontSize: '0.83rem', color: C.secondary, mt: 0.5, whiteSpace: 'pre-line' }}>{texto}</Typography>}
          </Box>
          <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 2 }}>
            {dato(tx('Ubicación', 'Location'), ubicacionDe(i, tx))}
            {dato(tx('Cliente', 'Customer'), i.cliente)}
            {dato(tx('Ingeniero asignado', 'Assigned engineer'), i.ingeniero || tx('Sin asignar', 'Unassigned'))}
            {dato(tx('Mesa de apoyo', 'Desk support'), i.mesaApoyo ? `${i.mesaApoyo}${i.mesaApoyoEstatus ? ` · ${i.mesaApoyoEstatus}` : ''}` : null)}
            {dato(tx('Distribuidor de apoyo', 'Support distributor'), i.distribuidorApoyo)}
            {dato(tx('Creado por', 'Created by'), i.creadoPor)}
          </Box>
          <LineaTiempo incidente={i} />
          {notas.length > 0 && (
            <Box>
              <Etiqueta>{tx('Solución / retroalimentación', 'Resolution / feedback')}</Etiqueta>
              {notas.map((n, k) => <Typography key={k} sx={{ fontSize: '0.83rem', color: C.secondary, mt: 0.4, whiteSpace: 'pre-line' }}>{n}</Typography>)}
            </Box>
          )}
          {i.causeCode && dato('Cause code', i.causeCode)}
          {editable && (
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: concluir ? 'minmax(0, 1.6fr) minmax(0, 1fr)' : '1fr' }, gap: 1.5, alignItems: 'start' }}>
            <TextField
              label={concluir ? tx('Retroalimentación *', 'Feedback *') : tx('Solución aplicada / retroalimentación', 'Resolution / feedback')}
              placeholder={tx('Acciones realizadas, equipo reemplazado…', 'Actions taken, replaced equipment…')}
              helperText={concluir ? tx('Obligatoria para concluir el incidente.', 'Required to complete the incident.') : undefined}
              value={nota} onChange={(e) => setNota(e.target.value)} multiline minRows={2} fullWidth size="small"
              sx={{ '& .MuiOutlinedInput-root': { borderRadius: 2 } }}
            />
            {concluir && (
              <FormControl size="small" fullWidth disabled={!CAUSE_CODES.length}>
                <InputLabel id="cause-code">Cause code</InputLabel>
                <Select labelId="cause-code" label="Cause code" value={causeCode} onChange={(e) => setCauseCode(e.target.value)} sx={{ borderRadius: 2 }}>
                  <MenuItem value=""><em>{tx('Sin cause code', 'No cause code')}</em></MenuItem>
                  {CAUSE_CODES.map((c) => <MenuItem key={c} value={c}>{c}</MenuItem>)}
                </Select>
                <FormHelperText>{CAUSE_CODES.length ? tx('Causa del incidente', 'Incident cause') : tx('Lista pendiente de cargar', 'List not loaded yet')}</FormHelperText>
              </FormControl>
            )}
            </Box>
          )}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ p: 2 }}>
        <Button onClick={onClose} disabled={guardando} sx={{ textTransform: 'none', color: C.muted, fontWeight: 700 }}>{tx('Cerrar', 'Close')}</Button>
        {editable && porIniciar(i) && (
          <Button variant="contained" disableElevation disabled={guardando} onClick={() => onGuardar(i, 'EN ATENCION', nota)} sx={{ ...botonSx, borderRadius: 2 }}>{tx('Aceptar', 'Accept')}</Button>
        )}
        {editable && !porIniciar(i) && (
          <Button variant="contained" disableElevation disabled={guardando || faltaRetro} title={faltaRetro ? tx('Escribe la retroalimentación para concluir', 'Write the feedback to complete') : undefined} onClick={() => onGuardar(i, 'FINALIZADO', nota, causeCode)} sx={{ ...concluirSx, borderRadius: 2 }}>
            {guardando ? <CircularProgress size={18} color="inherit" /> : tx('Concluir servicio', 'Complete service')}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}

// Pop-up al recibir un incidente nuevo (asignado por supervisor o distribuidor).
function AvisoAsignados({ lista, onClose, onVer }) {
  const tx = useTx();
  return (
    <Dialog open={lista.length > 0} onClose={onClose} maxWidth="xs" fullWidth slotProps={{ paper: { sx: { borderRadius: 2.5 } } }}>
      <DialogTitle sx={{ fontWeight: 800, fontSize: '1rem', color: C.text, pb: 1 }}>
        {lista.length > 1 ? tx(`${lista.length} incidentes nuevos asignados`, `${lista.length} new incidents assigned`) : tx('Nuevo incidente asignado', 'New incident assigned')}
      </DialogTitle>
      <DialogContent sx={{ pb: 1 }}>
        <Stack spacing={1}>
          {lista.map((i) => (
            <Stack key={i.id} direction="row" spacing={1.25} sx={{ alignItems: 'center', p: 1.25, borderRadius: 2, bgcolor: C.soft, borderLeft: `3px solid ${(PRIORIDAD[i.prioridad] || PRIORIDAD.P3).color}` }}>
              <Box sx={{ minWidth: 0, flex: 1 }}>
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                  <Typography sx={{ fontFamily: MONO, fontWeight: 800, color: C.blue, fontSize: '0.9rem' }}>{i.folio}</Typography>
                  <ChipPrioridad prioridad={i.prioridad} />
                </Stack>
                <Typography noWrap sx={{ fontSize: '0.8rem', fontWeight: 600, color: C.text, mt: 0.3 }}>{tituloTask(i)}</Typography>
                <Typography noWrap sx={{ fontSize: '0.7rem', color: C.muted }}>{ubicacionDe(i, tx)}</Typography>
              </Box>
              <Button size="small" variant="contained" disableElevation onClick={() => onVer(i)} sx={{ ...botonSx, height: 30, px: 2 }}>{tx('Ver', 'View')}</Button>
            </Stack>
          ))}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} sx={{ textTransform: 'none', color: C.muted, fontWeight: 700 }}>{tx('Cerrar', 'Close')}</Button>
      </DialogActions>
    </Dialog>
  );
}

const consultar = () => api.get('/jornada/mi-dia').then((res) => res.data.data);

export default function IsmMesaDashboardPage() {
  const tx = useTx();
  const [datosServidor, setDatos] = useState(null);
  const [actualizado, setActualizado] = useState(null);
  // Los contadores de minutos avanzan con un reloj local, sin consultar al servidor
  const datos = useRelojLocal(datosServidor, actualizado);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState(null);
  const [cambiando, setCambiando] = useState(null); // estatus que se está guardando
  const [guardando, setGuardando] = useState(false);
  const [detalle, setDetalle] = useState(null);
  const [asignados, setAsignados] = useState([]); // pop-up de incidentes recién asignados
  const misAbiertos = useRef(null);

  const aplicar = useCallback((data) => {
    const abiertosAhora = (data.incidentes || []).filter((i) => i.estatus !== 'FINALIZADO');
    if (misAbiertos.current) {
      const nuevos = abiertosAhora.filter((i) => !misAbiertos.current.has(i.id));
      if (nuevos.length) setAsignados((prev) => [...prev.filter((p) => !nuevos.some((n) => n.id === p.id)), ...nuevos]);
    }
    misAbiertos.current = new Set(abiertosAhora.map((i) => i.id));
    setDatos(data);
    setActualizado(Date.now());
    setError('');
  }, []);
  const fallo = useCallback((err) => setError(err.response?.data?.message || tx('No fue posible cargar tu día.', 'Could not load your day.')), [tx]);
  const cargar = useCallback((silencioso = false) => consultar().then(aplicar, (err) => { if (!silencioso) fallo(err); }), [aplicar, fallo]);

  useEffect(() => {
    let vigente = true;
    consultar().then((data) => { if (vigente) aplicar(data); }, (err) => { if (vigente) fallo(err); });
    return () => { vigente = false; };
  }, [aplicar, fallo]);
  // Se actualiza al instante por detrás (sin indicador ni botón Actualizar)
  useEnVivo(useCallback(() => cargar(true), [cargar]));

  const cambiarEstatus = async (estatus) => {
    setCambiando(estatus);
    try {
      await api.patch(`/usuarios/${getUsuarioId()}/estatus-actividad`, { estatus });
      await cargar(true);
      setMensaje({ tipo: 'success', texto: estatus === 'Terminar jornada' ? tx('Jornada terminada. Se registró tu hora de salida.', 'Shift ended. Your clock-out time was recorded.') : tx(`Estatus actualizado: ${estatus}`, `Status updated: ${estatus}`) });
    } catch (err) {
      setMensaje({ tipo: 'error', texto: err.response?.data?.message || tx('No fue posible cambiar tu estatus.', 'Could not change your status.') });
    } finally {
      setCambiando(null);
    }
  };

  const guardarIncidente = async (i, estatus, nota = '', causeCode = '') => {
    setGuardando(true);
    try {
      await api.put(`/incidentes/${i.id}`, {
        estatus,
        ...(nota.trim() && { descripcion: `${i.descripcion || i.resumen}\n${MARCA_NOTA} ${nota.trim()}` }),
        ...(causeCode && { causeCode }),
      });
      setDetalle(null);
      await cargar(true);
      setMensaje({
        tipo: 'success',
        texto: estatus === 'FINALIZADO' ? tx(`${i.folio} concluido.`, `${i.folio} completed.`) : tx(`${i.folio} en atención.`, `${i.folio} in progress.`),
      });
    } catch (err) {
      setMensaje({ tipo: 'error', texto: err.response?.data?.message || tx('No se pudo actualizar el incidente.', 'Could not update the incident.') });
    } finally {
      setGuardando(false);
    }
  };

  const [esIcm] = useState(esPerfilIcm);
  const opciones = esIcm ? ACTIVIDADES_ICM : ACTIVIDADES;
  const abiertosTodos = (datos?.incidentes || []).filter((i) => i.estatus !== 'FINALIZADO');
  const abiertos = abiertosTodos.filter((i) => i.miRol !== 'apoyo');
  const apoyo = abiertosTodos.filter((i) => i.miRol === 'apoyo');
  const enCurso = abiertos.filter((i) => !porIniciar(i));
  const actual = enCurso[0] || abiertos[0] || apoyo.find((i) => !porIniciar(i)) || apoyo[0] || null;
  const jornada = datos?.jornada;
  const activa = jornada && (opciones.some(([n]) => n === jornada.etiqueta) ? jornada.etiqueta : (esIcm ? ACTIVIDAD_POR_ESTATUS_ICM : ACTIVIDAD_POR_ESTATUS)[jornada.estatus]);
  const semana = datos?.semana || [];
  const hoy = semana[semana.length - 1] || {};
  const nuevos = abiertos.length - enCurso.length;

  return (
    <IsmLayout>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, height: { lg: 'calc(100vh - 32px)' }, minHeight: { lg: 640 } }}>
        {error && (
          <Alert severity="error" icon={<ErrorOutlineOutlined />} sx={{ borderRadius: 2, flexShrink: 0 }}
            action={<Button color="inherit" size="small" onClick={() => cargar()}>{tx('Reintentar', 'Retry')}</Button>}>
            {error}
          </Alert>
        )}
        {!datos ? (
          !error && <Box sx={{ display: 'grid', placeItems: 'center', py: 10 }}><CircularProgress size={28} /></Box>
        ) : (
          <>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', lg: 'repeat(4, minmax(0, 1fr))' }, gap: 1.25, flexShrink: 0 }}>
              <Kpi label={tx('Asignadas a mí', 'Assigned to me')} value={abiertos.length} color={C.purple} />
              {esIcm
                ? <Kpi label={tx('En curso', 'In progress')} value={enCurso.length} color={C.blue} />
                : <Kpi label={tx('Que apoyo', 'Supporting')} value={apoyo.length} color={C.blue} />}
              <Kpi label={tx('Por aceptar', 'To accept')} value={nuevos} color={C.orangeDark} activo={nuevos > 0} />
              <Kpi
                label={tx('Concluidas hoy', 'Completed today')} value={hoy.cerrados ?? 0} color={C.green}
                serie={semana.map((d) => d.cerrados)} serieTitulo={tx('Mis concluidas por día · últimos 7 días', 'My completed per day · last 7 days')}
              />
            </Box>

            {/* Incidentes a la izquierda; Mi jornada (estatus, horas y Terminar jornada) a la derecha */}
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 1fr) 270px', xl: 'minmax(0, 1fr) 300px' }, gridTemplateRows: { lg: 'minmax(0, 1fr)' }, gap: 1.5, flex: { lg: 1 }, minHeight: { lg: 0 } }}>
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, minWidth: 0, minHeight: 0 }}>
                <OnsiteActual incidente={actual} esIcm={esIcm} guardando={guardando} onIniciar={(i) => guardarIncidente(i, 'EN ATENCION')} onAbrir={setDetalle} />
                <Tabla abiertos={abiertos} apoyo={apoyo} cola={datos.cola} esIcm={esIcm} onVer={setDetalle} />
              </Box>
              <MiEstatus
                jornada={jornada} plan={datos.plan} metaMin={datos.jornadaMinutos} activa={activa} opciones={opciones} tramos={datos.tramos || []}
                guardando={cambiando} onCambiar={cambiarEstatus} bloqueado={!esIcm && enCurso.length > 0 && jornada.estatus === 'campo'}
              />
            </Box>
          </>
        )}
      </Box>

      {detalle && (
        <Detalle
          key={detalle.id} incidente={detalle} mio={Boolean(datos?.incidentes.some((i) => i.id === detalle.id && i.miRol !== 'apoyo'))}
          guardando={guardando} onClose={() => setDetalle(null)} onGuardar={guardarIncidente}
        />
      )}
      <AvisoAsignados
        lista={asignados} onClose={() => setAsignados([])}
        onVer={(i) => { setAsignados([]); setDetalle(i); }}
      />
      <Snackbar open={Boolean(mensaje)} autoHideDuration={3500} onClose={() => setMensaje(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}>
        {mensaje ? <Alert severity={mensaje.tipo} onClose={() => setMensaje(null)} sx={{ fontSize: '0.8rem' }}>{mensaje.texto}</Alert> : <span />}
      </Snackbar>
    </IsmLayout>
  );
}
