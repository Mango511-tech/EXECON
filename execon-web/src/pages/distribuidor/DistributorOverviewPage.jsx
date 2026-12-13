import { ErrorOutlineOutlined } from '@mui/icons-material';
import { Alert, Box, Button, CircularProgress, Snackbar, Stack, Typography } from '@mui/material';
import { useCallback, useEffect, useMemo, useState } from 'react';

import api from '../../api/client';
import {
  AccionesCard,
  ChipEstatusIsm,
  DetalleIncidente,
  FormularioIncidente,
  IncidentesPorHora,
  MenuAsignar,
  MenuPendientes,
} from '../../components/centro/incidentes';
import { MIN_CRITICO_SIN_ASIGNAR, calcularAlertas, tituloTask, ubicacionDe } from '../../components/centro/incidentesUtil';
import { AVATAR_COLORES, C, MONO, PRIORIDAD, cardSx, minutosTexto } from '../../components/centro/tokens';
import { Avatar, ChipPrioridad, Kpi, PestanasDistribuidor, Titulo } from '../../components/centro/ui';
import useEnVivo from '../../hooks/useEnVivo';
import useRelojLocal from '../../hooks/useRelojLocal';
import useTx from '../../hooks/useTx';
import DistributorLayout from '../../layouts/DistributorLayout';

const panelSx = { ...cardSx, display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 0, overflow: 'hidden' };
const listaSx = { flex: 1, minHeight: 0, overflow: 'auto', maxHeight: { xs: 420, lg: 'none' } };
const btnAsignarSx = { height: 24, px: 1.1, minWidth: 0, fontSize: '0.72rem', fontWeight: 700, whiteSpace: 'nowrap', bgcolor: C.navy, '&:hover': { bgcolor: '#002642' } };
const vacioSx = { textAlign: 'center', px: 2, py: 5, fontSize: '0.8rem', color: C.muted };

const SEGMENTOS = [
  { clave: 'todos', es: 'Todos', en: 'All', filtro: () => true },
  { clave: 'mesa', es: 'En mesa', en: 'At desk', filtro: (r) => r.estatus === 'mesa' },
  { clave: 'campo', es: 'En campo', en: 'In field', filtro: (r) => r.estatus === 'campo' },
];

const consultar = () => Promise.all([api.get('/centro/incidentes'), api.get('/centro/ism-ahora')])
  .then(([inc, ism]) => ({ ...inc.data.data, ...ism.data.data }));

function PorAsignar({ incidentes, total, asignandoId, onAsignar, onVer }) {
  const tx = useTx();
  return (
    <Box sx={panelSx}>
      <Stack direction="row" sx={{ px: 2, pt: 1.5, pb: 1, justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <Titulo sub={tx('Por prioridad y tiempo abierto', 'By priority and time open')}>{tx('Por asignar', 'To assign')}</Titulo>
        <Box sx={{ px: 1, py: 0.25, borderRadius: 999, bgcolor: total ? '#FDECEC' : C.track, color: total ? C.redText : C.muted, fontSize: '0.7rem', fontWeight: 700 }}>{total}</Box>
      </Stack>
      <Box sx={{ ...listaSx, px: 1.25, pb: 1.25, display: 'flex', flexDirection: 'column', gap: 0.75 }}>
        {incidentes.map((i) => {
          const urgente = ['P1', 'P2'].includes(i.prioridad) && i.minutosAbierto >= MIN_CRITICO_SIN_ASIGNAR;
          return (
            <Box key={i.id} sx={{ flexShrink: 0, borderLeft: `3px solid ${(PRIORIDAD[i.prioridad] || PRIORIDAD.P3).color}`, borderRadius: '6px', px: 1.1, py: 0.85, bgcolor: urgente ? '#FEF2F2' : C.soft }}>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
                <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', minWidth: 0 }}>
                  <Box component="button" type="button" onClick={() => onVer(i)} title={tx('Ver detalle', 'View details')}
                    sx={{ border: 0, p: 0, bgcolor: 'transparent', cursor: 'pointer', fontFamily: MONO, fontSize: '0.72rem', color: C.blue, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {i.folio}
                  </Box>
                  <ChipPrioridad prioridad={i.prioridad} />
                </Stack>
                <Typography noWrap sx={{ fontSize: '0.7rem', color: urgente ? C.red : C.secondary, fontWeight: 600, flexShrink: 0 }}>{minutosTexto(i.minutosAbierto)}</Typography>
              </Stack>
              <Typography noWrap title={tituloTask(i.task, i.resumen)} sx={{ fontSize: '0.78rem', fontWeight: 600, color: C.text, mt: 0.35 }}>{tituloTask(i.task, i.resumen)}</Typography>
              <Stack direction="row" spacing={1} sx={{ justifyContent: 'space-between', alignItems: 'center', mt: 0.35 }}>
                <Typography noWrap sx={{ fontSize: '0.68rem', color: C.muted, minWidth: 0 }}>{ubicacionDe(i, tx)}</Typography>
                <Button size="small" variant="contained" disableElevation disabled={asignandoId === i.id} onClick={(e) => onAsignar(e.currentTarget, i)} sx={{ ...btnAsignarSx, flexShrink: 0 }}>
                  {asignandoId === i.id ? <CircularProgress size={12} color="inherit" /> : `${tx('Asignar', 'Assign')} ▾`}
                </Button>
              </Stack>
            </Box>
          );
        })}
        {incidentes.length === 0 && <Typography sx={vacioSx}>{tx('No hay incidentes por asignar.', 'No incidents to assign.')}</Typography>}
      </Box>
    </Box>
  );
}

// En atención: minutos en la tarea (avanzan con el reloj local). Sin tarea: hora en que terminó la última de hoy.
function TiempoTarea({ r }) {
  const tx = useTx();
  if (r.incidenteFolio && r.minutosAtencion != null) {
    return <Typography sx={{ fontSize: '0.75rem', fontWeight: 600, color: C.purple }}>{minutosTexto(r.minutosAtencion)}</Typography>;
  }
  if (!r.incidenteFolio && r.terminoHoy) {
    return <Typography sx={{ fontSize: '0.75rem', color: C.secondary }}>{tx(`Terminó ${r.terminoHoy}`, `Ended ${r.terminoHoy}`)}</Typography>;
  }
  return <Typography sx={{ fontSize: '0.75rem', color: C.faint }}>—</Typography>;
}

function IsmAhora({ ingenieros, onAsignar }) {
  const tx = useTx();
  const [segmento, setSegmento] = useState('todos');
  const visibles = ingenieros.filter((r) => SEGMENTOS.find((s) => s.clave === segmento).filtro(r));

  const th = { fontSize: '0.62rem', fontWeight: 700, letterSpacing: '0.05em', color: C.muted, textTransform: 'uppercase', bgcolor: C.soft, textAlign: 'left', whiteSpace: 'nowrap', px: { xs: 0.7, xl: 1.1 }, py: 0.75, borderBottom: `1px solid ${C.border}`, position: 'sticky', top: 0, zIndex: 1 };
  const td = { px: { xs: 0.7, xl: 1.1 }, py: 0.6, borderBottom: `1px solid ${C.track}`, verticalAlign: 'middle', whiteSpace: 'nowrap' };

  return (
    <Box sx={panelSx}>
      <Stack direction="row" useFlexGap sx={{ alignItems: 'center', px: 2, pt: 1.5, pb: 1, flexWrap: 'wrap', gap: 1 }}>
        <Titulo>{tx('Estado de ingenieros', 'Engineer status')}</Titulo>
        <Box sx={{ flex: 1 }} />
        <Stack direction="row" sx={{ bgcolor: '#F1F4F8', borderRadius: 2, p: 0.4 }}>
          {SEGMENTOS.map((s) => {
            const activo = segmento === s.clave;
            return (
              <Box key={s.clave} component="button" type="button" onClick={() => setSegmento(s.clave)}
                sx={{ border: 0, cursor: 'pointer', font: 'inherit', px: 1, height: 26, borderRadius: 1.5, whiteSpace: 'nowrap', fontSize: '0.74rem', fontWeight: 600, bgcolor: activo ? '#FFFFFF' : 'transparent', color: activo ? C.navy : C.muted, boxShadow: activo ? '0 1px 2px rgba(15,23,42,.12)' : 'none' }}>
                {tx(s.es, s.en)} {ingenieros.filter(s.filtro).length}
              </Box>
            );
          })}
        </Stack>
      </Stack>
      <Box sx={listaSx}>
        <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              <Box component="th" sx={th}>ISM/MESA</Box>
              <Box component="th" sx={th}>{tx('Estado', 'Status')}</Box>
              <Box component="th" sx={th}>{tx('Incidente', 'Incident')}</Box>
              <Box component="th" sx={th}>{tx('Tarea', 'Task')}</Box>
              <Box component="th" sx={th} title={tx('Tiempo en la tarea que atiende, o la hora en que terminó la última', 'Time on the current task, or when the last one ended')}>{tx('Tiempo', 'Time')}</Box>
              <Box component="th" sx={th} />
            </tr>
          </thead>
          <tbody>
            {visibles.map((r) => (
              <tr key={r.id}>
                <Box component="td" sx={{ ...td, maxWidth: { xs: 150, xl: 280 } }}>
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'center', minWidth: 0 }}>
                    <Avatar nombre={r.nombre} color={AVATAR_COLORES[r.id % AVATAR_COLORES.length]} size={26} />
                    <Box sx={{ minWidth: 0 }}>
                      <Typography noWrap title={r.nombre} sx={{ fontSize: '0.79rem', fontWeight: 600, lineHeight: 1.25 }}>{r.nombre}</Typography>
                    </Box>
                  </Stack>
                </Box>
                <Box component="td" sx={td}><ChipEstatusIsm estatus={r.estatus} /></Box>
                <Box component="td" sx={td}>
                  <Typography title={r.incidenteResumen || ''} sx={{ fontSize: '0.75rem', fontFamily: r.incidenteFolio ? MONO : 'inherit', fontWeight: 700, color: r.incidenteFolio ? C.blue : C.faint }}>{r.incidenteFolio || '—'}</Typography>
                </Box>
                <Box component="td" sx={td}>
                  <Typography sx={{ fontSize: '0.75rem', fontFamily: r.incidenteTask ? MONO : 'inherit', color: r.incidenteTask ? C.secondary : C.faint }}>{r.incidenteTask || '—'}</Typography>
                </Box>
                <Box component="td" sx={td}><TiempoTarea r={r} /></Box>
                <Box component="td" sx={{ ...td, textAlign: 'right' }}>
                  {r.libre && (
                    <Button size="small" variant="contained" disableElevation onClick={(e) => onAsignar(e.currentTarget, r)} sx={btnAsignarSx}>{tx('Asignar', 'Assign')}</Button>
                  )}
                </Box>
              </tr>
            ))}
          </tbody>
        </Box>
        {visibles.length === 0 && (
          <Typography sx={vacioSx}>
            {ingenieros.length ? tx('Ningún ISM/MESA coincide con el filtro.', 'No ISM/Desk matches the filter.') : tx('No hay ISM/MESA activos.', 'No active ISM/Desk.')}
          </Typography>
        )}
      </Box>
    </Box>
  );
}

function AbiertosPorEstatus({ r }) {
  const tx = useTx();
  const filas = [
    [tx('Pendientes', 'Pending'), r.pendientes, C.orange],
    [tx('En atención', 'In progress'), r.atendiendo, C.purple],
    [tx('Finalizados hoy', 'Completed today'), r.finalizadosHoy, C.green],
  ];
  const max = Math.max(1, ...filas.map((f) => f[1]));
  const abiertos = r.pendientes + r.enAtencion;
  return (
    <Box sx={{ ...cardSx, px: 2, py: 1.5, flexShrink: 0 }}>
      <Titulo sub={tx(`${abiertos} abiertos · ${r.finalizadosHoy} finalizados hoy`, `${abiertos} open · ${r.finalizadosHoy} completed today`)}>{tx('Estatus de tareas', 'Task status')}</Titulo>
      <Stack spacing={1} sx={{ mt: 1.25 }}>
        {filas.map(([l, v, c]) => (
          <Stack key={l} direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <Typography noWrap sx={{ fontSize: '0.73rem', color: C.secondary, width: 98, flexShrink: 0 }}>{l}</Typography>
            <Box sx={{ flex: 1, height: 6, borderRadius: 3, bgcolor: C.track, overflow: 'hidden' }}>
              <Box sx={{ width: `${(v / max) * 100}%`, height: '100%', bgcolor: c }} />
            </Box>
            <Typography sx={{ fontSize: '0.79rem', fontWeight: 700, color: C.text, minWidth: 18, textAlign: 'right' }}>{v}</Typography>
          </Stack>
        ))}
      </Stack>
    </Box>
  );
}

export default function DistributorOverviewPage() {
  const tx = useTx();
  const [datosServidor, setDatos] = useState(null);
  const [error, setError] = useState('');
  const [actualizado, setActualizado] = useState(null);
  // Los contadores de minutos avanzan con un reloj local, sin consultar al servidor
  const datos = useRelojLocal(datosServidor, actualizado);
  const [asignandoId, setAsignandoId] = useState(null);
  const [menuAsignar, setMenuAsignar] = useState(null); // { anchor, incidente }
  const [menuPendientes, setMenuPendientes] = useState(null); // { anchor, ingeniero }
  const [detalle, setDetalle] = useState(null);
  const [formulario, setFormulario] = useState(null); // { incidente } · null = cerrado
  const [mensaje, setMensaje] = useState(null);

  const aplicar = useCallback((data) => {
    setDatos(data);
    setActualizado(Date.now());
    setError('');
  }, []);
  const fallo = useCallback((err) => setError(err.response?.data?.message || tx('No fue posible cargar la vista general.', 'Could not load the overview.')), [tx]);

  const cargar = useCallback((silencioso = false) => consultar().then(aplicar, (err) => { if (!silencioso) fallo(err); }), [aplicar, fallo]);

  useEffect(() => {
    let vigente = true;
    consultar().then((data) => { if (vigente) aplicar(data); }, (err) => { if (vigente) fallo(err); });
    return () => { vigente = false; };
  }, [aplicar, fallo]);

  useEnVivo(useCallback(() => cargar(true), [cargar]));

  const asignar = async (incidente, ingeniero) => {
    setMenuAsignar(null);
    setMenuPendientes(null);
    if (!incidente || !ingeniero) return; // dejó de estar disponible mientras el menú estaba abierto
    setAsignandoId(incidente.id);
    try {
      await api.put(`/incidentes/${incidente.id}`, { idIsmAsignado: ingeniero.id });
      setMensaje({ tipo: 'success', texto: tx(`${incidente.folio} asignado a ${ingeniero.nombre}.`, `${incidente.folio} assigned to ${ingeniero.nombre}.`) });
      await cargar(true);
    } catch (err) {
      setMensaje({ tipo: 'error', texto: err.response?.data?.message || tx('No fue posible asignar el incidente.', 'Could not assign the incident.') });
    } finally {
      setAsignandoId(null);
    }
  };

  const porAsignar = useMemo(() => (datos?.incidentes || []).filter((i) => i.estatus === 'PENDIENTE' && !i.idIsm), [datos]);
  const alertas = useMemo(() => calcularAlertas(datos?.incidentes || [], tx), [datos, tx]);
  const libres = useMemo(() => (datos?.ingenieros || []).filter((r) => r.libre).map((r) => ({ ...r, minutosEnMesa: r.minutosEnEstatus })), [datos]);
  const libresMenu = libres;

  const r = datos?.resumen;
  const semana = datos?.semana || [];
  const hoy = semana[semana.length - 1] || {};
  const enCampo = (datos?.ingenieros || []).filter((i) => i.estatus === 'campo').length;

  return (
    <DistributorLayout>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, height: { lg: 'calc(100vh - 32px)' }, minHeight: { lg: 620 } }}>
        <PestanasDistribuidor actual="general" />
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
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', md: 'repeat(4, minmax(0, 1fr))', lg: 'repeat(6, minmax(0, 1fr)) minmax(0, 1.4fr)' }, gap: 1.25, flexShrink: 0 }}>
              <Kpi
                label={tx('Por asignar', 'To assign')} value={r.porAsignar} color={C.red} activo={r.porAsignar > 0}
                serie={semana.map((d) => d.creados)} serieTitulo={tx('Incidentes creados por día · últimos 7 días', 'Incidents created per day · last 7 days')}
              />
              <Kpi
                label={tx('En mesa', 'At desk')} value={libres.length} extra={`/ ${datos.ingenieros.length}`} color={C.blue}
                serie={datos.mesaPorHora} serieTitulo={tx('ISM/MESA en mesa por hora · hoy', 'ISM/Desk at desk per hour · today')}
              />
              <Kpi
                label={tx('En campo', 'In field')} value={enCampo} color="#0E9F6E"
                serie={datos.campoPorHora} serieTitulo={tx('En campo por hora · hoy', 'In field per hour · today')}
              />
              <Kpi
                label={tx('En atención', 'In progress')} value={r.atendiendo} color={C.purple}
                serie={semana.map((d) => d.abiertos)} serieTitulo={tx('Abiertos al cierre de cada día · últimos 7 días', 'Open at end of day · last 7 days')}
              />
              <Kpi
                label={tx('Cerrados hoy', 'Closed today')} value={r.finalizadosHoy} color={C.green}
                serie={semana.map((d) => d.finalizados)} serieTitulo={tx('Finalizados por día · últimos 7 días', 'Completed per day · last 7 days')}
              />
              <Kpi
                label={tx('Respuesta', 'Response')} value={hoy.respuesta ?? '—'} extra={hoy.respuesta != null ? 'min' : null} color={C.orangeDark}
                serie={semana.map((d) => d.respuesta)} serieTitulo={tx('Respuesta promedio (min) por día · últimos 7 días', 'Average response (min) per day · last 7 days')}
              />
              <AccionesCard alertas={alertas} />
            </Box>

            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '270px minmax(0, 1fr) 250px', xl: '300px minmax(0, 1fr) 300px' }, gridTemplateRows: { lg: 'minmax(0, 1fr)' }, gap: 1.5, flex: { lg: 1 }, minHeight: { lg: 0 } }}>
              <PorAsignar
                incidentes={porAsignar} total={r.porAsignar} asignandoId={asignandoId} onVer={setDetalle}
                onAsignar={(anchor, incidente) => setMenuAsignar({ anchor, incidente })}
              />
              <IsmAhora ingenieros={datos.ingenieros} onAsignar={(anchor, ingeniero) => setMenuPendientes({ anchor, ingeniero })} />
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, minHeight: 0, overflow: 'auto' }}>
                <AbiertosPorEstatus r={r} />
                <IncidentesPorHora porHora={datos.porHora} titulo={tx('Por hora', 'Per hour')} escala />
              </Box>
            </Box>
          </>
        )}
      </Box>

      <MenuAsignar
        anchor={menuAsignar?.anchor} onClose={() => setMenuAsignar(null)} libres={libresMenu}
        onElegir={(id) => asignar(menuAsignar.incidente, libres.find((l) => l.id === id))}
      />
      <MenuPendientes
        anchor={menuPendientes?.anchor} onClose={() => setMenuPendientes(null)} pendientes={porAsignar}
        onElegir={(id) => asignar(porAsignar.find((i) => i.id === id), menuPendientes.ingeniero)}
      />
      <DetalleIncidente
        incidente={detalle} onClose={() => setDetalle(null)}
        onEditar={(incidente) => { setDetalle(null); setFormulario({ incidente }); }}
      />
      {formulario && (
        <FormularioIncidente
          incidente={formulario.incidente} tecnicos={datos?.ingenieros || []}
          onClose={() => setFormulario(null)} onGuardado={() => cargar(true)} onMensaje={setMensaje}
        />
      )}
      <Snackbar open={Boolean(mensaje)} autoHideDuration={3500} onClose={() => setMensaje(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}>
        {mensaje ? <Alert severity={mensaje.tipo} onClose={() => setMensaje(null)} sx={{ fontSize: '0.8rem' }}>{mensaje.texto}</Alert> : <span />}
      </Snackbar>
    </DistributorLayout>
  );
}
