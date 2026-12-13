import { DownloadOutlined, ErrorOutlineOutlined } from '@mui/icons-material';
import { Alert, Box, Button, CircularProgress, Stack, TextField, Typography } from '@mui/material';
import { useEffect, useMemo, useState } from 'react';

import api from '../../api/client';
import { ubicacionDe } from '../../components/centro/incidentesUtil';
import { C, MONO, cardSx, minutosTexto } from '../../components/centro/tokens';
import { Buscador, ChipPrioridad, Kpi, Titulo } from '../../components/centro/ui';
import useTx from '../../hooks/useTx';
import IsmLayout from '../../layouts/IsmLayout';
import { Detalle } from './IsmMesaDashboardPage';

const MARCA_NOTA = '[Retroalimentación]:';
const hoyIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const fechaHora = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)} ${iso.slice(11, 16)}` : '—');
// Quién más estuvo: el ICM apoyado (si apoyé) o quien me apoyó desde Mesa; si no, el distribuidor de apoyo.
const apoyoDe = (i) => (i.miRol === 'apoyo' ? i.ingeniero : i.mesaApoyo) || i.distribuidorApoyo;
const campoFecha = { '& .MuiOutlinedInput-root': { height: 30, fontSize: '0.78rem', bgcolor: '#FFFFFF' }, width: 150 };

/* Mis tareas: histórico de las tareas que concluí, por fecha o rango (hoy por defecto). */
export default function IsmMisTareasPage() {
  const tx = useTx();
  const [desde, setDesde] = useState(hoyIso);
  const [hasta, setHasta] = useState(hoyIso);
  const [respuesta, setRespuesta] = useState({ clave: null, filas: [], error: '' });
  const [busqueda, setBusqueda] = useState('');
  const [detalle, setDetalle] = useState(null);

  const rangoValido = desde && hasta && desde <= hasta;
  const clave = `${desde}|${hasta}`;
  useEffect(() => {
    if (!rangoValido) return undefined;
    let vigente = true;
    api.get('/jornada/mis-tareas', { params: { desde, hasta } }).then(
      (res) => { if (vigente) setRespuesta({ clave, filas: res.data.data || [], error: '' }); },
      (err) => { if (vigente) setRespuesta({ clave, filas: [], error: err.response?.data?.message || tx('No fue posible cargar tus tareas.', 'Could not load your tasks.') }); },
    );
    return () => { vigente = false; };
  }, [desde, hasta, clave, rangoValido, tx]);

  const cargando = rangoValido && respuesta.clave !== clave;
  const filas = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return respuesta.filas.filter((i) => !q || [i.folio, i.task, i.cliente, i.sitio, i.resumen].some((v) => String(v || '').toLowerCase().includes(q)));
  }, [respuesta.filas, busqueda]);

  const conDuracion = filas.filter((i) => i.duracionMin != null);
  const promedio = conDuracion.length ? Math.round(conDuracion.reduce((a, i) => a + i.duracionMin, 0) / conDuracion.length) : null;
  const total = conDuracion.reduce((a, i) => a + i.duracionMin, 0);

  const exportar = async () => {
    const { descargarExcel } = await import('../../utils/excel');
    const notas = (i) => String(i.descripcion || '').split(MARCA_NOTA).slice(1).map((n) => n.trim()).join(' | ');
    descargarExcel(
      `mis_tareas_${desde}_${hasta}.xlsx`, 'Mis tareas',
      ['Incidente', 'Tarea', 'Prioridad', 'Resumen', 'Cliente', 'Sitio', 'Ingeniero asignado', 'Mesa de apoyo', 'Distribuidor de apoyo', 'Inicio de atención', 'Fin', 'Duración (min)', 'Cause code', 'Retroalimentación'],
      filas.map((i) => [i.folio, i.task ? Number(i.task) || i.task : '', i.prioridad, i.resumen, i.cliente || '', i.sitio || '', i.ingeniero || '', i.mesaApoyo || '', i.distribuidorApoyo || '', fechaHora(i.atencion), fechaHora(i.finalizado), i.duracionMin ?? '', i.causeCode || '', notas(i)]),
    );
  };

  const th = { fontSize: '0.62rem', fontWeight: 700, letterSpacing: '0.05em', color: C.muted, textTransform: 'uppercase', bgcolor: C.soft, textAlign: 'left', whiteSpace: 'nowrap', px: 1.25, py: 0.8, borderBottom: `1px solid ${C.border}`, position: 'sticky', top: 0, zIndex: 1 };
  const td = { px: 1.25, py: 0.9, borderBottom: `1px solid ${C.track}`, whiteSpace: 'nowrap', fontSize: '0.77rem', color: C.secondary };

  return (
    <IsmLayout>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, height: { lg: 'calc(100vh - 32px)' }, minHeight: { lg: 560 } }}>
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', lg: 'repeat(3, minmax(0, 1fr))' }, gap: 1.25, flexShrink: 0 }}>
          <Kpi label={tx('Tareas concluidas', 'Completed tasks')} value={filas.length} color={C.green} />
          <Kpi label={tx('Duración prom.', 'Avg. duration')} value={promedio == null ? '—' : minutosTexto(promedio)} color={C.blue} />
          <Kpi label={tx('Tiempo total', 'Total time')} value={conDuracion.length ? minutosTexto(total) : '—'} color={C.purple} />
        </Box>

        <Box sx={{ ...cardSx, flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          <Stack direction="row" useFlexGap sx={{ alignItems: 'center', px: 2, py: 1.25, flexWrap: 'wrap', gap: 1 }}>
            <Titulo sub={tx('Tareas que concluiste en las fechas elegidas', 'Tasks you completed in the selected dates')}>{tx('Mis tareas', 'My tasks')}</Titulo>
            <Box sx={{ flex: 1 }} />
            <TextField type="date" size="small" label={tx('Desde', 'From')} value={desde} onChange={(e) => setDesde(e.target.value)} slotProps={{ inputLabel: { shrink: true }, htmlInput: { max: hasta || undefined } }} sx={campoFecha} />
            <TextField type="date" size="small" label={tx('Hasta', 'To')} value={hasta} onChange={(e) => setHasta(e.target.value)} slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: desde || undefined } }} sx={campoFecha} />
            <Buscador valor={busqueda} onChange={setBusqueda} placeholder={tx('Incidente, tarea o cliente', 'Incident, task or customer')} ancho={190} />
            <Button size="small" variant="outlined" disabled={!filas.length} onClick={exportar} startIcon={<DownloadOutlined sx={{ fontSize: 15 }} />}
              sx={{ height: 30, fontSize: '0.74rem', fontWeight: 600, borderColor: C.border, color: C.navy, textTransform: 'none' }}>
              {tx('Exportar Excel', 'Export Excel')}
            </Button>
          </Stack>
          {!rangoValido && <Alert severity="warning" sx={{ mx: 2, mb: 1 }}>{tx('La fecha "Desde" debe ser anterior o igual a "Hasta".', '"From" must be on or before "To".')}</Alert>}
          {respuesta.error && !cargando && <Alert severity="error" icon={<ErrorOutlineOutlined />} sx={{ mx: 2, mb: 1 }}>{respuesta.error}</Alert>}
          <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
            {cargando ? (
              <Box sx={{ display: 'grid', placeItems: 'center', py: 8 }}><CircularProgress size={26} /></Box>
            ) : (
              <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <Box component="th" sx={th}>{tx('Incidente', 'Incident')}</Box>
                    <Box component="th" sx={th}>{tx('Tarea', 'Task')}</Box>
                    <Box component="th" sx={th}>P</Box>
                    <Box component="th" sx={th}>{tx('Cliente · sitio', 'Customer · site')}</Box>
                    <Box component="th" sx={th}>{tx('Apoyo', 'Support')}</Box>
                    <Box component="th" sx={th}>{tx('Inicio', 'Start')}</Box>
                    <Box component="th" sx={th}>{tx('Fin', 'End')}</Box>
                    <Box component="th" sx={th}>{tx('Duración', 'Duration')}</Box>
                  </tr>
                </thead>
                <tbody>
                  {filas.map((i) => (
                    <Box component="tr" key={i.id} onClick={() => setDetalle(i)} sx={{ cursor: 'pointer', '&:hover td': { bgcolor: C.soft } }}>
                      <Box component="td" sx={{ ...td, fontFamily: MONO, fontWeight: 700, color: C.blue }}>{i.folio}</Box>
                      <Box component="td" sx={{ ...td, fontFamily: MONO, color: i.task ? C.text : C.faint }}>{i.task || '—'}</Box>
                      <Box component="td" sx={td}><ChipPrioridad prioridad={i.prioridad} /></Box>
                      <Box component="td" sx={{ ...td, width: '100%', maxWidth: 0 }}>
                        <Typography noWrap sx={{ fontSize: '0.77rem', color: C.secondary }}>{[i.cliente, ubicacionDe(i, tx)].filter(Boolean).join(' · ')}</Typography>
                      </Box>
                      <Box component="td" sx={{ ...td, color: apoyoDe(i) ? C.secondary : C.faint }}>{apoyoDe(i) || '—'}</Box>
                      <Box component="td" sx={td}>{fechaHora(i.atencion)}</Box>
                      <Box component="td" sx={td}>{fechaHora(i.finalizado)}</Box>
                      <Box component="td" sx={{ ...td, fontWeight: 700, color: C.text }}>{i.duracionMin != null ? minutosTexto(i.duracionMin) : '—'}</Box>
                    </Box>
                  ))}
                </tbody>
              </Box>
            )}
            {!cargando && rangoValido && !respuesta.error && filas.length === 0 && (
              <Typography sx={{ textAlign: 'center', px: 2, py: 6, fontSize: '0.8rem', color: C.muted }}>
                {respuesta.filas.length ? tx('Ninguna tarea coincide con la búsqueda.', 'No task matches the search.') : tx('No concluiste tareas en estas fechas.', 'You did not complete tasks on these dates.')}
              </Typography>
            )}
          </Box>
        </Box>
      </Box>
      {detalle && <Detalle key={detalle.id} incidente={detalle} mio={false} guardando={false} onClose={() => setDetalle(null)} onGuardar={() => {}} />}
    </IsmLayout>
  );
}
