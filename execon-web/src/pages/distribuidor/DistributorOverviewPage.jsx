import { ErrorOutlineOutlined, RefreshOutlined } from '@mui/icons-material';
import { Alert, Box, Button, CircularProgress, MenuItem, Select, Snackbar, Stack, Typography } from '@mui/material';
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
import { MIN_CRITICO_SIN_ASIGNAR, calcularAlertas, safeText, ubicacionDe } from '../../components/centro/incidentesUtil';
import { AVATAR_COLORES, C, MONO, PRIORIDAD, cardSx, minutosTexto } from '../../components/centro/tokens';
import { Avatar, ChipPrioridad, Kpi, Titulo } from '../../components/centro/ui';
import useCambios from '../../hooks/useCambios';
import usePolling from '../../hooks/usePolling';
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

// 45 -> "45 min", 70 -> "1 h 10", 3000 -> "2 d" (cabe en la tarjeta a 1366 px)
function tiempoCorto(m) {
  if (m < 60) return `${m} min`;
  return m < 1440 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}` : `${Math.floor(m / 1440)} d`;
}

const mismaPlaza = (a, b) => Boolean(a && b) && safeText(a).toLowerCase() === safeText(b).toLowerCase();

const consultar = () => Promise.all([api.get('/centro/incidentes'), api.get('/centro/ism-ahora'), api.get('/jornada/mia')])
  .then(([inc, ism, jornada]) => ({ ...inc.data.data, ...ism.data.data, jornada: jornada.data.data }));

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
              <Typography noWrap title={i.resumen} sx={{ fontSize: '0.78rem', fontWeight: 600, color: C.text, mt: 0.35 }}>{i.resumen}</Typography>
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

function IsmAhora({ ingenieros, onAsignar }) {
  const tx = useTx();
  const [segmento, setSegmento] = useState('todos');
  const [plaza, setPlaza] = useState('');
  const plazas = useMemo(() => [...new Set(ingenieros.map((r) => r.plaza).filter(Boolean))].sort(), [ingenieros]);
  const visibles = ingenieros.filter((r) => SEGMENTOS.find((s) => s.clave === segmento).filtro(r) && (!plaza || r.plaza === plaza));

  const soloXl = { display: { lg: 'none', xl: 'table-cell' } };
  const th = { fontSize: '0.62rem', fontWeight: 700, letterSpacing: '0.05em', color: C.muted, textTransform: 'uppercase', bgcolor: C.soft, textAlign: 'left', whiteSpace: 'nowrap', px: { xs: 0.9, xl: 1.1 }, py: 0.75, borderBottom: `1px solid ${C.border}`, position: 'sticky', top: 0, zIndex: 1 };
  const td = { px: { xs: 0.9, xl: 1.1 }, py: 0.6, borderBottom: `1px solid ${C.track}`, verticalAlign: 'middle', whiteSpace: 'nowrap' };

  return (
    <Box sx={panelSx}>
      <Stack direction="row" useFlexGap sx={{ alignItems: 'center', px: 2, pt: 1.5, pb: 1, flexWrap: 'wrap', gap: 1 }}>
        <Titulo sub={tx('Libres primero', 'Free first')}>{tx('ISM/MESA ahora', 'ISM/Desk now')}</Titulo>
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
        <Select size="small" value={plaza} displayEmpty onChange={(e) => setPlaza(e.target.value)} sx={{ height: 30, fontSize: '0.76rem', bgcolor: '#FFFFFF', maxWidth: 150, '& .MuiSelect-select': { py: 0.5 } }}>
          <MenuItem value="">{tx('Plaza: todas', 'Branch: all')}</MenuItem>
          {/* Se conserva la plaza elegida aunque un refresco la quite de la lista */}
          {(plaza && !plazas.includes(plaza) ? [plaza, ...plazas] : plazas).map((p) => <MenuItem key={p} value={p}>{p}</MenuItem>)}
        </Select>
      </Stack>
      <Box sx={listaSx}>
        <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              <Box component="th" sx={th}>ISM/MESA</Box>
              <Box component="th" sx={th}>{tx('Estado', 'Status')}</Box>
              <Box component="th" sx={th}>{tx('Incidente', 'Incident')}</Box>
              <Box component="th" sx={th} title={tx('Tiempo en el estado actual', 'Time in current status')}>{tx('Tiempo', 'Time')}</Box>
              <Box component="th" sx={{ ...th, ...soloXl }}>{tx('Turno', 'Shift')}</Box>
              <Box component="th" sx={{ ...th, ...soloXl }} title={tx('Incidentes del día: en atención y cerrados hoy', 'Incidents today: in progress and closed')}>{tx('Hoy', 'Today')}</Box>
              <Box component="th" sx={th} />
            </tr>
          </thead>
          <tbody>
            {visibles.map((r) => (
              <tr key={r.id}>
                <Box component="td" sx={{ ...td, maxWidth: { xs: 185, xl: 210 } }}>
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'center', minWidth: 0 }}>
                    <Avatar nombre={r.nombre} color={AVATAR_COLORES[r.id % AVATAR_COLORES.length]} size={26} />
                    <Box sx={{ minWidth: 0 }}>
                      <Typography noWrap title={r.nombre} sx={{ fontSize: '0.79rem', fontWeight: 600, lineHeight: 1.25 }}>{r.nombre}</Typography>
                      {r.plaza && <Typography noWrap sx={{ fontSize: '0.67rem', color: C.muted, lineHeight: 1.25 }}>{r.plaza}</Typography>}
                    </Box>
                  </Stack>
                </Box>
                <Box component="td" sx={td}><ChipEstatusIsm estatus={r.estatus} /></Box>
                <Box component="td" sx={{ ...td, width: '100%', maxWidth: 0 }}>
                  <Typography noWrap title={r.incidenteFolio ? `${r.incidenteFolio} · ${r.incidenteResumen}` : ''} sx={{ fontSize: '0.75rem', color: r.incidenteFolio ? C.secondary : C.faint }}>
                    {r.incidenteFolio ? <><Box component="span" sx={{ fontFamily: MONO, fontWeight: 700, color: C.blue }}>{r.incidenteFolio}</Box> · {r.incidenteResumen}</> : '—'}
                  </Typography>
                </Box>
                <Box component="td" sx={td}>
                  <Typography sx={{ fontSize: '0.75rem' }}>{['sin_reportar', 'vacaciones', 'terminada'].includes(r.estatus) ? '—' : minutosTexto(r.minutosEnEstatus)}</Typography>
                </Box>
                <Box component="td" sx={{ ...td, ...soloXl }}>
                  <Typography title={r.turno || ''} sx={{ fontSize: '0.75rem', color: r.turno ? C.secondary : C.faint }}>{r.turno ? `${r.turnoInicio}–${r.turnoFin}` : '—'}</Typography>
                </Box>
                <Box component="td" sx={{ ...td, ...soloXl }}><Typography sx={{ fontSize: '0.78rem', fontWeight: 600 }}>{r.incidentesHoy}</Typography></Box>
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

function MiJornada({ jornada }) {
  const tx = useTx();
  const entrada = jornada.entradaMs
    ? new Date(jornada.entradaMs).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    : null;
  return (
    <Box sx={{ ...cardSx, px: 2, py: 1.5, flexShrink: 0 }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
        <Titulo sub={entrada ? tx(`Entrada ${entrada}`, `Clocked in ${entrada}`) : tx('Sin entrada hoy', 'No clock-in today')}>{tx('Mi jornada', 'My shift')}</Titulo>
        <ChipEstatusIsm estatus={entrada && jornada.estatus === 'sin_reportar' ? 'terminada' : jornada.estatus} />
      </Stack>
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
      <Titulo sub={tx(`${abiertos} abiertos · ${r.finalizadosHoy} finalizados hoy`, `${abiertos} open · ${r.finalizadosHoy} completed today`)}>{tx('Abiertos por estatus', 'Open by status')}</Titulo>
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
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState('');
  const [actualizado, setActualizado] = useState(null);
  const [refrescando, setRefrescando] = useState(false);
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

  usePolling(useCallback(() => cargar(true), [cargar]), 30000);
  useCambios(useCallback(() => cargar(true), [cargar]));

  const refrescar = () => {
    setRefrescando(true);
    cargar().finally(() => setRefrescando(false));
  };

  const asignar = async (incidente, ingeniero) => {
    setMenuAsignar(null);
    setMenuPendientes(null);
    if (!incidente || !ingeniero) return; // dejó de estar disponible mientras el menú estaba abierto
    setAsignandoId(incidente.id);
    try {
      await api.put(`/incidentes/${incidente.id}`, { idIsmAsignado: ingeniero.id, estatus: 'EN ATENCION' });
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
  // Misma plaza que el incidente primero; después, quien lleva más tiempo esperando
  const libresMenu = useMemo(() => {
    const plaza = menuAsignar?.incidente.plaza;
    return [...libres.filter((l) => mismaPlaza(l.plaza, plaza)), ...libres.filter((l) => !mismaPlaza(l.plaza, plaza))];
  }, [libres, menuAsignar]);

  const r = datos?.resumen;
  const semana = datos?.semana || [];
  const hoy = semana[semana.length - 1] || {};
  const enCampo = (datos?.ingenieros || []).filter((i) => i.estatus === 'campo').length;
  const masAntiguo = porAsignar.length ? Math.max(...porAsignar.map((i) => i.minutosAbierto)) : null;
  const dif = r ? r.finalizadosHoy - r.finalizadosAyer : 0;

  return (
    <DistributorLayout>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, height: { lg: 'calc(100vh - 32px)' }, minHeight: { lg: 620 } }}>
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
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', md: 'repeat(4, minmax(0, 1fr))', lg: 'repeat(6, minmax(0, 1fr)) minmax(0, 1.65fr)' }, gap: 1.25, flexShrink: 0 }}>
              <Kpi
                label={tx('Por asignar', 'To assign')} value={r.porAsignar} color={C.red} activo={r.porAsignar > 0}
                serie={semana.map((d) => d.creados)} serieTitulo={tx('Incidentes creados por día · últimos 7 días', 'Incidents created per day · last 7 days')}
                foot={masAntiguo != null ? tx(`Más antiguo: ${tiempoCorto(masAntiguo)}`, `Oldest: ${tiempoCorto(masAntiguo)}`) : tx('Todo asignado', 'All assigned')}
                footColor={masAntiguo != null ? C.redText : C.muted}
              />
              <Kpi
                label={tx('Libres en mesa', 'Free at desk')} value={libres.length} extra={`/ ${datos.ingenieros.length}`} color={C.blue}
                serie={datos.mesaPorHora} serieTitulo={tx('ISM/MESA en mesa por hora · hoy', 'ISM/Desk at desk per hour · today')}
                foot={libres.length ? tx('Listos para asignar', 'Ready to assign') : tx('Nadie libre ahora', 'Nobody free now')}
              />
              <Kpi
                label={tx('En campo', 'In field')} value={enCampo} color="#0E9F6E"
                serie={datos.campoPorHora} serieTitulo={tx('En campo por hora · hoy', 'In field per hour · today')}
                foot={tx(`de ${datos.ingenieros.length} ISM/MESA`, `of ${datos.ingenieros.length} ISM/Desk`)}
              />
              <Kpi
                label={tx('En atención', 'In progress')} value={r.atendiendo} color={C.purple}
                serie={semana.map((d) => d.abiertos)} serieTitulo={tx('Abiertos al cierre de cada día · últimos 7 días', 'Open at end of day · last 7 days')}
                foot={r.atendiendoMaxMin != null ? tx(`Máx. ${minutosTexto(r.atendiendoMaxMin)}`, `Max. ${minutosTexto(r.atendiendoMaxMin)}`) : tx('Nadie atendiendo', 'None in progress')}
              />
              <Kpi
                label={tx('Cerrados hoy', 'Closed today')} value={r.finalizadosHoy} color={C.green}
                serie={semana.map((d) => d.finalizados)} serieTitulo={tx('Finalizados por día · últimos 7 días', 'Completed per day · last 7 days')}
                foot={`${dif >= 0 ? '+' : '−'}${Math.abs(dif)} ${tx('vs ayer', 'vs yesterday')}`} footColor={dif >= 0 ? C.greenText : C.redText}
              />
              <Kpi
                label={tx('Respuesta', 'Response')} value={hoy.respuesta ?? '—'} extra={hoy.respuesta != null ? 'min' : null} color={C.orangeDark}
                serie={semana.map((d) => d.respuesta)} serieTitulo={tx('Respuesta promedio (min) por día · últimos 7 días', 'Average response (min) per day · last 7 days')}
                foot={tx('Hoy, hasta atención', 'Today, until started')}
              />
              <AccionesCard
                actualizado={actualizado} alertas={alertas}
                onCrear={() => setFormulario({ incidente: null })} textoCrear={tx('Crear incidente', 'Create incident')}
                accion={{ texto: tx('Actualizar', 'Refresh'), icon: RefreshOutlined, onClick: refrescar, ocupado: refrescando }}
              />
            </Box>

            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '270px minmax(0, 1fr) 250px', xl: '300px minmax(0, 1fr) 300px' }, gridTemplateRows: { lg: 'minmax(0, 1fr)' }, gap: 1.5, flex: { lg: 1 }, minHeight: { lg: 0 } }}>
              <PorAsignar
                incidentes={porAsignar} total={r.porAsignar} asignandoId={asignandoId} onVer={setDetalle}
                onAsignar={(anchor, incidente) => setMenuAsignar({ anchor, incidente })}
              />
              <IsmAhora ingenieros={datos.ingenieros} onAsignar={(anchor, ingeniero) => setMenuPendientes({ anchor, ingeniero })} />
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, minHeight: 0, overflow: 'auto' }}>
                <MiJornada jornada={datos.jornada} />
                <AbiertosPorEstatus r={r} />
                <IncidentesPorHora porHora={datos.porHora} titulo={tx('Por hora', 'Per hour')} />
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
