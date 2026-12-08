import { CheckCircleOutlined, CloseOutlined, ErrorOutlineOutlined, PlaceOutlined, PlayArrowOutlined, RefreshOutlined } from '@mui/icons-material';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  Snackbar,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import { memo, useCallback, useEffect, useState } from 'react';

import api from '../../api/client';
import { ChipEstatusInc, ChipEstatusIsm, LineaTiempo } from '../../components/centro/incidentes';
import { ESTATUS_ISM, ubicacionDe } from '../../components/centro/incidentesUtil';
import { C, MONO, PRIORIDAD, cardSx, minutosTexto } from '../../components/centro/tokens';
import { ChipPrioridad, Etiqueta, HaceCuanto, Kpi, Titulo } from '../../components/centro/ui';
import usePolling from '../../hooks/usePolling';
import useTx from '../../hooks/useTx';
import IsmLayout from '../../layouts/IsmLayout';

const REFRESCO_MS = 10000;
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
];
// El sistema también cambia el estatus (al asignar o concluir) y guarda otra etiqueta
const ACTIVIDAD_POR_ESTATUS = { mesa: 'Available', campo: 'Asistencia en campo', comida: 'Lunch' };

const panelSx = { ...cardSx, display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 0, overflow: 'hidden' };
const botonSx = { bgcolor: C.navy, fontWeight: 700, textTransform: 'none', '&:hover': { bgcolor: '#002642' } };
const concluirSx = { ...botonSx, bgcolor: C.greenText, '&:hover': { bgcolor: '#0A5F34' } };
const vacioSx = { textAlign: 'center', px: 2, py: 5, fontSize: '0.8rem', color: C.muted };

const horaDe = (ms) => new Date(ms).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const fechaCorta = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)} ${iso.slice(11, 16)}` : '—');
const porIniciar = (i) => i.estatus === 'PENDIENTE' || (i.estatus === 'EN ATENCION' && !i.atencion);

// Mismo criterio que ven supervisor y distribuidor
function estatusVisible({ estatus, entradaMs }, plan) {
  if (plan === 'VACACIONES') return 'vacaciones';
  if (estatus !== 'sin_reportar') return estatus;
  if (entradaMs) return 'terminada';
  return plan === 'PROYECTO' ? 'proyecto' : estatus;
}

function getUsuarioId() {
  try {
    return JSON.parse(localStorage.getItem('execon_usuario') || 'null')?.id;
  } catch {
    return null;
  }
}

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

function MiEstatus({ jornada, plan, metaMin, activa, bloqueado, guardando, onCambiar }) {
  const tx = useTx();
  const { entradaMs, salidaMs, estatus } = jornada;
  const enTurno = !['sin_reportar', 'vacaciones'].includes(estatus);
  const visible = estatusVisible(jornada, plan);
  const delSupervisor = ['proyecto', 'vacaciones'].includes(visible);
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
      <Box sx={{ px: 1.25, py: 1.25, flex: 1, minHeight: 0, overflow: 'auto' }}>
        <Typography sx={{ px: 0.75, pb: 0.75, fontSize: '0.7rem', color: bloqueado ? '#B45309' : C.muted }}>
          {bloqueado
            ? tx('Concluye tu onsite para cambiar de estatus.', 'Complete your onsite to change status.')
            : enTurno ? tx('Elige qué estás haciendo', 'Choose what you are doing') : entradaMs ? tx('Elige un estatus para reanudar', 'Choose a status to resume') : tx('Elige un estatus para registrar tu entrada', 'Choose a status to clock in')}
        </Typography>
        {delSupervisor && (
          <Box sx={{ px: 1, py: 0.75, mb: 0.75, borderRadius: 1.5, border: `1px solid ${ESTATUS_ISM[visible].color}`, bgcolor: ESTATUS_ISM[visible].bg }}>
            <Typography sx={{ fontSize: '0.78rem', fontWeight: 700, color: ESTATUS_ISM[visible].color }}>{tx(ESTATUS_ISM[visible].label, ESTATUS_ISM[visible].en)}</Typography>
            <Typography sx={{ fontSize: '0.68rem', color: C.muted }}>{tx('Lo asigna tu supervisor', 'Set by your supervisor')}</Typography>
          </Box>
        )}
        <Stack spacing={0.4}>
          {ACTIVIDADES.map(([nombre, grupo]) => {
            const s = ESTATUS_ISM[grupo];
            const elegida = activa === nombre;
            return (
              <Box
                key={nombre} component="button" type="button" aria-pressed={elegida}
                disabled={bloqueado || Boolean(guardando) || elegida} onClick={() => onCambiar(nombre)}
                sx={{
                  display: 'flex', alignItems: 'center', gap: 1, width: '100%', minHeight: { xs: 40, lg: 30 }, px: 1, borderRadius: 1.5, font: 'inherit', textAlign: 'left', cursor: 'pointer',
                  border: `1px solid ${elegida ? s.color : 'transparent'}`, bgcolor: elegida ? s.bg : 'transparent', color: elegida ? s.color : C.secondary,
                  fontSize: '0.78rem', fontWeight: elegida ? 700 : 500,
                  '&:hover:not(:disabled)': { bgcolor: C.soft, borderColor: C.border },
                  '&:disabled': { cursor: 'default', opacity: elegida ? 1 : 0.5 },
                }}
              >
                <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: s.color, flexShrink: 0 }} />
                <Box component="span" sx={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{nombre}</Box>
                {guardando === nombre && <CircularProgress size={12} color="inherit" />}
                {elegida && <CheckCircleOutlined sx={{ fontSize: 15 }} />}
              </Box>
            );
          })}
        </Stack>
      </Box>
      <Box sx={{ px: 1.5, pb: 1.5 }}>
        <Button
          fullWidth size="small" variant="outlined" disabled={!enTurno || bloqueado || Boolean(guardando)} onClick={() => onCambiar('Offline')}
          sx={{ height: 32, textTransform: 'none', fontWeight: 700, fontSize: '0.76rem', color: C.redText, borderColor: '#F3C6C6', '&:hover': { borderColor: C.red, bgcolor: '#FEF2F2' } }}
        >
          {tx('Offline · terminar jornada', 'Offline · end shift')}
        </Button>
      </Box>
    </Box>
  );
}

function OnsiteActual({ incidente, guardando, onIniciar, onAbrir }) {
  const tx = useTx();
  if (!incidente) {
    return (
      <Stack direction="row" spacing={1.5} sx={{ ...cardSx, px: 2, py: 2, alignItems: 'center', flexShrink: 0 }}>
        <CheckCircleOutlined sx={{ color: C.green, fontSize: 26 }} />
        <Titulo sub={tx('Cuando te asignen uno aparecerá aquí.', 'New assignments will appear here.')}>{tx('No tienes onsites en curso', 'You have no active onsite')}</Titulo>
      </Stack>
    );
  }
  const i = incidente;
  const nuevo = porIniciar(i);
  return (
    <Box sx={{ ...cardSx, flexShrink: 0, px: 2, py: 1.5, borderLeft: `4px solid ${(PRIORIDAD[i.prioridad] || PRIORIDAD.P3).color}` }}>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: { sm: 'center' }, justifyContent: 'space-between' }}>
        <Box sx={{ minWidth: 0 }}>
          <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
            <Etiqueta color={nuevo ? C.orangeDark : C.purple}>{nuevo ? tx('Por iniciar', 'Not started') : tx('Onsite en curso', 'Onsite in progress')}</Etiqueta>
            <Typography sx={{ fontFamily: MONO, fontSize: '0.84rem', fontWeight: 800, color: C.blue }}>{i.folio}</Typography>
            <ChipPrioridad prioridad={i.prioridad} />
          </Stack>
          <Typography title={i.resumen} sx={{ fontSize: '1rem', fontWeight: 700, color: C.text, mt: 0.5, lineHeight: 1.3, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{i.resumen}</Typography>
          <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', mt: 0.5, color: C.muted }}>
            <PlaceOutlined sx={{ fontSize: 15 }} />
            <Typography noWrap sx={{ fontSize: '0.76rem', color: C.secondary }}>{[ubicacionDe(i, tx), i.cliente].filter(Boolean).join(' · ')}</Typography>
          </Stack>
        </Box>
        <Stack direction="row" spacing={2} sx={{ alignItems: 'center', justifyContent: 'space-between', flexShrink: 0 }}>
          <Box sx={{ textAlign: { sm: 'right' } }}>
            <Etiqueta>{nuevo ? tx('Abierto', 'Open') : tx('En atención', 'In progress')}</Etiqueta>
            <Typography sx={{ fontSize: '1.05rem', fontWeight: 800, color: C.text, whiteSpace: 'nowrap' }}>{minutosTexto(nuevo ? i.minutosAbierto : i.minutosAtencion)}</Typography>
          </Box>
          {nuevo ? (
            <Button variant="contained" disableElevation disabled={guardando} startIcon={<PlayArrowOutlined />} onClick={() => onIniciar(i)} sx={botonSx}>{tx('Iniciar atención', 'Start work')}</Button>
          ) : (
            <Button variant="contained" disableElevation startIcon={<CheckCircleOutlined />} onClick={() => onAbrir(i)} sx={concluirSx}>{tx('Concluir', 'Complete')}</Button>
          )}
        </Stack>
      </Stack>
    </Box>
  );
}

function Tabla({ abiertos, cerrados, cola, onVer }) {
  const tx = useTx();
  const [vista, setVista] = useState('abiertos');
  const vistas = [
    ['abiertos', tx('Asignados a mí', 'Assigned to me'), abiertos, tx('No tienes incidentes asignados.', 'You have no assigned incidents.')],
    ['cerrados', tx('Mi historial', 'My history'), cerrados, tx('No has concluido incidentes en los últimos 30 días.', 'No incidents completed in the last 30 days.')],
    ['cola', tx('Cola general', 'All open'), cola, tx('No hay más incidentes abiertos.', 'No other open incidents.')],
  ];
  const [, , filas, vacio] = vistas.find(([k]) => k === vista);
  const historial = vista === 'cerrados';
  const ancho = { display: { xs: 'none', md: 'table-cell' } };
  const th = { fontSize: '0.62rem', fontWeight: 700, letterSpacing: '0.05em', color: C.muted, textTransform: 'uppercase', bgcolor: C.soft, textAlign: 'left', whiteSpace: 'nowrap', px: 1.25, py: 0.8, borderBottom: `1px solid ${C.border}`, position: 'sticky', top: 0, zIndex: 1 };
  const td = { px: 1.25, py: 0.95, borderBottom: `1px solid ${C.track}`, whiteSpace: 'nowrap', fontSize: '0.77rem', color: C.secondary };
  return (
    <Box sx={{ ...panelSx, flex: 1 }}>
      <Stack direction="row" useFlexGap sx={{ alignItems: 'center', px: 2, py: 1.25, flexWrap: 'wrap', gap: 1 }}>
        <Titulo sub={historial ? tx('Últimos 30 días', 'Last 30 days') : vista === 'cola' ? tx('Solo consulta', 'Read only') : tx('Clic para ver el detalle', 'Click for details')}>{tx('Incidentes', 'Incidents')}</Titulo>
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
              <Box component="th" sx={th}>{tx('Folio', 'Ticket')}</Box>
              <Box component="th" sx={th}>{tx('Incidente', 'Incident')}</Box>
              {vista === 'cola' && <Box component="th" sx={{ ...th, ...ancho }}>ISM/MESA</Box>}
              {historial && <Box component="th" sx={{ ...th, ...ancho }}>{tx('Inicio', 'Start')}</Box>}
              {historial && <Box component="th" sx={{ ...th, ...ancho }}>{tx('Fin', 'End')}</Box>}
              {vista === 'abiertos' && <Box component="th" sx={{ ...th, ...ancho }}>{tx('Estatus', 'Status')}</Box>}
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
                  <Typography noWrap title={i.resumen} sx={{ fontSize: '0.79rem', fontWeight: 600, color: C.text }}>{i.resumen}</Typography>
                  <Typography noWrap sx={{ fontSize: '0.69rem', color: C.muted }}>{[ubicacionDe(i, tx), i.cliente].filter(Boolean).join(' · ')}</Typography>
                </Box>
                {vista === 'cola' && <Box component="td" sx={{ ...td, ...ancho, maxWidth: 150, overflow: 'hidden', textOverflow: 'ellipsis' }}>{i.ingeniero || tx('Sin asignar', 'Unassigned')}</Box>}
                {historial && <Box component="td" sx={{ ...td, ...ancho }}>{fechaCorta(i.atencion)}</Box>}
                {historial && <Box component="td" sx={{ ...td, ...ancho }}>{fechaCorta(i.finalizado)}</Box>}
                {vista === 'abiertos' && (
                  <Box component="td" sx={{ ...td, ...ancho }}>
                    {porIniciar(i) ? <Box component="span" sx={{ px: 1, py: 0.4, borderRadius: 999, bgcolor: '#FDF3E3', color: C.orangeDark, fontSize: '0.7rem', fontWeight: 600 }}>{tx('Por iniciar', 'Not started')}</Box> : <ChipEstatusInc estatus={i.estatus} />}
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

function MiTurno({ turno }) {
  const tx = useTx();
  return (
    <Box sx={{ ...cardSx, px: 2, py: 1.5, flexShrink: 0 }}>
      <Titulo sub={turno ? [turno.nombre, turno.posicion && `${tx('Posición', 'Position')} ${turno.posicion}`].filter(Boolean).join(' · ') : tx('Sin turno asignado', 'No shift assigned')}>
        {tx('Mi turno de hoy', "Today's shift")}
      </Titulo>
      {turno && (
        <Typography sx={{ fontSize: turno.inicio ? '1.25rem' : '0.9rem', fontWeight: 800, color: C.text, mt: 0.75 }}>
          {turno.inicio ? `${turno.inicio} – ${turno.fin}` : tx('Hoy descansas', 'Day off')}
        </Typography>
      )}
      {turno?.inicio && turno.comidaInicio && (
        <Typography sx={{ fontSize: '0.73rem', color: C.orangeDark, fontWeight: 600 }}>{tx('Comida', 'Lunch')} {turno.comidaInicio} – {turno.comidaFin}</Typography>
      )}
      {turno?.actividades.length > 0 && (
        <Stack spacing={0.6} sx={{ mt: 1, pt: 1, borderTop: `1px solid ${C.track}` }}>
          {turno.actividades.map((a) => (
            <Stack key={`${a.canal}${a.inicio}`} direction="row" spacing={1} sx={{ justifyContent: 'space-between' }}>
              <Typography noWrap title={a.canal} sx={{ fontSize: '0.74rem', color: C.secondary }}>{a.canal}</Typography>
              <Typography noWrap sx={{ fontSize: '0.72rem', color: C.muted, flexShrink: 0 }}>{a.inicio}–{a.fin}</Typography>
            </Stack>
          ))}
        </Stack>
      )}
    </Box>
  );
}

// Tiempo en cada estatus de hoy, con los cambios guardados en la BD
function MiDia({ tramos, ahoraMs }) {
  const tx = useTx();
  const partes = tramos
    .map((t, n) => ({ ...t, hastaMs: tramos[n + 1]?.desdeMs ?? ahoraMs }))
    .filter((t) => ESTATUS_ISM[t.estatus] && t.estatus !== 'sin_reportar' && t.hastaMs > t.desdeMs);
  const total = partes.reduce((a, t) => a + t.hastaMs - t.desdeMs, 0);
  const suma = {};
  partes.forEach((t) => { suma[t.estatus] = (suma[t.estatus] || 0) + t.hastaMs - t.desdeMs; });
  return (
    <Box sx={{ ...cardSx, px: 2, py: 1.5, flexShrink: 0 }}>
      <Titulo sub={tx('Tiempo en cada estatus', 'Time in each status')}>{tx('Mi día', 'My day')}</Titulo>
      {total === 0 ? (
        <Typography sx={{ fontSize: '0.76rem', color: C.muted, mt: 1 }}>{tx('Aún sin actividad hoy.', 'No activity yet today.')}</Typography>
      ) : (
        <>
          <Box sx={{ display: 'flex', height: 12, borderRadius: 1, overflow: 'hidden', mt: 1.25, bgcolor: C.track }}>
            {partes.map((t) => (
              <Tooltip key={t.desdeMs} title={`${tx(ESTATUS_ISM[t.estatus].label, ESTATUS_ISM[t.estatus].en)} · ${horaDe(t.desdeMs)}–${horaDe(t.hastaMs)}`}>
                <Box sx={{ width: `${((t.hastaMs - t.desdeMs) / total) * 100}%`, bgcolor: ESTATUS_ISM[t.estatus].color }} />
              </Tooltip>
            ))}
          </Box>
          <Stack spacing={0.6} sx={{ mt: 1.1 }}>
            {Object.entries(suma).sort((a, b) => b[1] - a[1]).map(([k, ms]) => (
              <Stack key={k} direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                <Box sx={{ width: 8, height: 8, borderRadius: 0.5, bgcolor: ESTATUS_ISM[k].color }} />
                <Typography sx={{ fontSize: '0.74rem', color: C.secondary, flex: 1 }}>{tx(ESTATUS_ISM[k].label, ESTATUS_ISM[k].en)}</Typography>
                <Typography sx={{ fontSize: '0.76rem', fontWeight: 700, color: C.text }}>{minutosTexto(Math.floor(ms / 60000))}</Typography>
              </Stack>
            ))}
          </Stack>
        </>
      )}
    </Box>
  );
}

// Pop-up con el mismo formato del supervisor. Montar solo mientras está abierto.
function Detalle({ incidente: i, mio, guardando, onClose, onGuardar }) {
  const tx = useTx();
  const [nota, setNota] = useState('');
  const [texto, ...notas] = String(i.descripcion || '').split(MARCA_NOTA).map((p) => p.trim());
  const editable = mio && i.estatus !== 'FINALIZADO';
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
          <Box>
            <Typography sx={{ fontSize: '0.95rem', fontWeight: 700, color: C.text }}>{i.resumen}</Typography>
            {texto && texto !== i.resumen && <Typography sx={{ fontSize: '0.83rem', color: C.secondary, mt: 0.5, whiteSpace: 'pre-line' }}>{texto}</Typography>}
          </Box>
          <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 2 }}>
            {dato(tx('Ubicación', 'Location'), ubicacionDe(i, tx))}
            {dato(tx('Cliente', 'Customer'), i.cliente)}
            {mio ? dato(tx('Distribuidor de apoyo', 'Support distributor'), i.distribuidorApoyo) : dato('ISM/MESA', i.ingeniero || tx('Sin asignar', 'Unassigned'))}
            {dato(tx('Creado por', 'Created by'), i.creadoPor)}
          </Box>
          <LineaTiempo incidente={i} />
          {notas.length > 0 && (
            <Box>
              <Etiqueta>{tx('Solución / retroalimentación', 'Resolution / feedback')}</Etiqueta>
              {notas.map((n, k) => <Typography key={k} sx={{ fontSize: '0.83rem', color: C.secondary, mt: 0.4, whiteSpace: 'pre-line' }}>{n}</Typography>)}
            </Box>
          )}
          {editable && (
            <TextField
              label={tx('Solución aplicada / retroalimentación', 'Resolution / feedback')}
              placeholder={tx('Acciones realizadas, equipo reemplazado…', 'Actions taken, replaced equipment…')}
              value={nota} onChange={(e) => setNota(e.target.value)} multiline minRows={2} fullWidth size="small"
              sx={{ '& .MuiOutlinedInput-root': { borderRadius: 2 } }}
            />
          )}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ p: 2 }}>
        <Button onClick={onClose} disabled={guardando} sx={{ textTransform: 'none', color: C.muted, fontWeight: 700 }}>{tx('Cerrar', 'Close')}</Button>
        {editable && porIniciar(i) && (
          <Button variant="contained" disableElevation disabled={guardando} onClick={() => onGuardar(i, 'EN ATENCION', nota)} sx={{ ...botonSx, borderRadius: 2 }}>{tx('Iniciar atención', 'Start work')}</Button>
        )}
        {editable && !porIniciar(i) && (
          <Button variant="contained" disableElevation disabled={guardando} onClick={() => onGuardar(i, 'FINALIZADO', nota)} sx={{ ...concluirSx, borderRadius: 2 }}>
            {guardando ? <CircularProgress size={18} color="inherit" /> : tx('Concluir servicio', 'Complete service')}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}

const consultar = () => api.get('/jornada/mi-dia').then((res) => res.data.data);

export default function IsmMesaDashboardPage() {
  const tx = useTx();
  const [datos, setDatos] = useState(null);
  const [actualizado, setActualizado] = useState(null);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState(null);
  const [cambiando, setCambiando] = useState(null); // estatus que se está guardando
  const [guardando, setGuardando] = useState(false);
  const [detalle, setDetalle] = useState(null);

  const aplicar = useCallback((data) => {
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
  usePolling(useCallback(() => cargar(true), [cargar]), REFRESCO_MS);

  const cambiarEstatus = async (estatus) => {
    setCambiando(estatus);
    try {
      await api.patch(`/usuarios/${getUsuarioId()}/estatus-actividad`, { estatus });
      await cargar(true);
      setMensaje({ tipo: 'success', texto: tx(`Estatus actualizado: ${estatus}`, `Status updated: ${estatus}`) });
    } catch (err) {
      setMensaje({ tipo: 'error', texto: err.response?.data?.message || tx('No fue posible cambiar tu estatus.', 'Could not change your status.') });
    } finally {
      setCambiando(null);
    }
  };

  const guardarIncidente = async (i, estatus, nota = '') => {
    setGuardando(true);
    try {
      await api.put(`/incidentes/${i.id}`, {
        estatus,
        ...(nota.trim() && { descripcion: `${i.descripcion || i.resumen}\n${MARCA_NOTA} ${nota.trim()}` }),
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

  const abiertos = (datos?.incidentes || []).filter((i) => i.estatus !== 'FINALIZADO');
  const cerrados = (datos?.incidentes || []).filter((i) => i.estatus === 'FINALIZADO');
  const enCurso = abiertos.filter((i) => !porIniciar(i));
  const actual = enCurso[0] || abiertos[0] || null;
  const jornada = datos?.jornada;
  const activa = jornada && (ACTIVIDADES.some(([n]) => n === jornada.etiqueta) ? jornada.etiqueta : ACTIVIDAD_POR_ESTATUS[jornada.estatus]);
  const semana = datos?.semana || [];
  const hoy = semana[semana.length - 1] || {};
  const ayer = semana[semana.length - 2] || {};
  const dif = (hoy.cerrados || 0) - (ayer.cerrados || 0);
  const totalSemana = semana.reduce((a, d) => a + d.cerrados, 0);
  const conDuracion = semana.filter((d) => d.duracion != null);
  const promedio = conDuracion.length
    ? Math.round(conDuracion.reduce((a, d) => a + d.duracion * d.cerrados, 0) / conDuracion.reduce((a, d) => a + d.cerrados, 0))
    : null;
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
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', lg: 'repeat(4, minmax(0, 1fr)) minmax(0, 0.9fr)' }, gap: 1.25, flexShrink: 0 }}>
              <Kpi
                label={tx('Mis abiertos', 'My open')} value={abiertos.length} color={C.purple} activo={nuevos > 0}
                foot={nuevos ? tx(`${nuevos} por iniciar`, `${nuevos} not started`) : tx(`${enCurso.length} en atención`, `${enCurso.length} in progress`)}
                footColor={nuevos ? C.orangeDark : undefined}
              />
              <Kpi
                label={tx('Cerrados hoy', 'Closed today')} value={hoy.cerrados ?? 0} color={C.green}
                serie={semana.map((d) => d.cerrados)} serieTitulo={tx('Mis cerrados por día · últimos 7 días', 'My closed per day · last 7 days')}
                foot={`${dif >= 0 ? '+' : '−'}${Math.abs(dif)} ${tx('vs ayer', 'vs yesterday')}`} footColor={dif >= 0 ? C.greenText : C.redText}
              />
              <Kpi
                label={tx('Duración prom.', 'Avg. duration')} value={promedio == null ? '—' : promedio < 60 ? promedio : `${Math.floor(promedio / 60)}:${String(promedio % 60).padStart(2, '0')}`} extra={promedio == null ? null : promedio < 60 ? 'min' : 'h'} color={C.blue}
                serie={semana.map((d) => d.duracion)} serieTitulo={tx('Duración promedio (min) por día · últimos 7 días', 'Average duration (min) per day · last 7 days')}
                foot={tx(`${totalSemana} cerrados en 7 días`, `${totalSemana} closed in 7 days`)}
              />
              <Kpi
                label={tx('Sin asignar', 'Unassigned')} value={datos.cola.filter((i) => !i.ingeniero).length} color={C.orangeDark}
                foot={tx(`${datos.cola.length} abiertos del equipo`, `${datos.cola.length} open in the team`)}
              />
              <Box sx={{ ...cardSx, px: 1.75, py: 1.4, gridColumn: { xs: '1 / -1', lg: 'auto' }, display: 'flex', flexDirection: { xs: 'row', lg: 'column' }, alignItems: { xs: 'center', lg: 'stretch' }, justifyContent: 'space-between', gap: 1 }}>
                <Button size="small" variant="outlined" onClick={() => cargar()} startIcon={<RefreshOutlined sx={{ fontSize: 16 }} />} sx={{ height: 30, borderColor: C.border, color: C.navy, fontWeight: 600, fontSize: '0.76rem' }}>{tx('Actualizar', 'Refresh')}</Button>
                <Stack direction="row" spacing={0.8} sx={{ alignItems: 'center' }}>
                  <Box sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: C.green, boxShadow: '0 0 0 3px #DCF5E6', flexShrink: 0 }} />
                  <Typography noWrap sx={{ fontSize: '0.68rem', color: C.muted }}>{tx('En vivo', 'Live')} · <HaceCuanto desde={actualizado} /></Typography>
                </Stack>
              </Box>
            </Box>

            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: '250px minmax(0, 1fr) 240px', xl: '280px minmax(0, 1fr) 290px' }, gridTemplateRows: { lg: 'minmax(0, 1fr)' }, gap: 1.5, flex: { lg: 1 }, minHeight: { lg: 0 } }}>
              <MiEstatus
                jornada={jornada} plan={datos.plan} metaMin={datos.jornadaMinutos} activa={activa} guardando={cambiando} onCambiar={cambiarEstatus}
                bloqueado={enCurso.length > 0 && jornada.estatus === 'campo'}
              />
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, minWidth: 0, minHeight: 0, order: { xs: -1, lg: 0 } }}>
                <OnsiteActual incidente={actual} guardando={guardando} onIniciar={(i) => guardarIncidente(i, 'EN ATENCION')} onAbrir={setDetalle} />
                <Tabla abiertos={abiertos} cerrados={cerrados} cola={datos.cola} onVer={setDetalle} />
              </Box>
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, minHeight: 0, overflow: 'auto' }}>
                <MiTurno turno={datos.turno} />
                <MiDia tramos={datos.tramos} ahoraMs={datos.ahoraMs} />
              </Box>
            </Box>
          </>
        )}
      </Box>

      {detalle && (
        <Detalle
          key={detalle.id} incidente={detalle} mio={Boolean(datos?.incidentes.some((i) => i.id === detalle.id))}
          guardando={guardando} onClose={() => setDetalle(null)} onGuardar={guardarIncidente}
        />
      )}
      <Snackbar open={Boolean(mensaje)} autoHideDuration={3500} onClose={() => setMensaje(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}>
        {mensaje ? <Alert severity={mensaje.tipo} onClose={() => setMensaje(null)} sx={{ fontSize: '0.8rem' }}>{mensaje.texto}</Alert> : <span />}
      </Snackbar>
    </IsmLayout>
  );
}
