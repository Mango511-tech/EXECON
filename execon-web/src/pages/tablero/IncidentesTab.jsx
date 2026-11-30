import { useDeferredValue, useMemo, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { Box, InputAdornment, MenuItem, TextField } from '@mui/material';
import { SearchOutlined } from '@mui/icons-material';

import useTablero from '../../hooks/useTablero';
import EChart from '../../components/tablero/EChart';
import {
  BarrasSimples, Cargando, ErrorCarga, Etiqueta, FilaKpis, Kpi, Panel, Rejilla, TablaDatos,
} from '../../components/tablero/ui';
import { INCIDENTE_COLOR, PRIORIDAD_COLOR, SERIE, fmtMinutos } from '../../components/tablero/constantes';

const ESTATUS_LABEL = { PENDIENTE: 'Pendiente', 'EN ATENCION': 'En atención', FINALIZADO: 'Finalizado' };

const COLUMNAS = [
  { field: 'fecha', header: 'Fecha', sortValue: (r) => r.creado },
  { field: 'folio', header: 'Folio', render: (r) => <Box component="span" sx={{ fontWeight: 700 }}>{r.folio}</Box> },
  {
    field: 'prioridad',
    header: 'Prio.',
    render: (r) => <Etiqueta color={PRIORIDAD_COLOR[r.prioridad] || '#64748B'}>{r.prioridad}</Etiqueta>,
  },
  {
    field: 'estatus',
    header: 'Estatus',
    render: (r) => <Etiqueta color={INCIDENTE_COLOR[r.estatus]}>{ESTATUS_LABEL[r.estatus]}</Etiqueta>,
  },
  { field: 'resumen', header: 'Resumen' },
  { field: 'plaza', header: 'Plaza' },
  { field: 'compania', header: 'Compañía' },
  { field: 'ism', header: 'ISM', render: (r) => r.ism || <Box component="span" sx={{ color: '#C0392B', fontWeight: 600 }}>Sin asignar</Box> },
  { field: 'respuesta', header: 'Respuesta', align: 'right', render: (r) => fmtMinutos(r.respuesta) },
  { field: 'duracion', header: 'Duración', align: 'right', render: (r) => fmtMinutos(r.duracion) },
  { field: 'cierre', header: 'Cierre', render: (r) => r.cierre || '—' },
];

const selectSx = { minWidth: 150, '& .MuiInputBase-root': { height: 32, fontSize: '0.78rem' }, '& .MuiInputLabel-root': { fontSize: '0.78rem' } };

export default function IncidentesTab() {
  const { filtros, setFiltro, refreshKey } = useOutletContext();
  const params = useMemo(
    () => ({
      desde: filtros.desde,
      hasta: filtros.hasta,
      plaza: filtros.plaza,
      ism: filtros.ism,
      estatus: filtros.estatus,
      prioridad: filtros.prioridad,
    }),
    [filtros.desde, filtros.hasta, filtros.plaza, filtros.ism, filtros.estatus, filtros.prioridad],
  );
  const { data, loading, error, recargar } = useTablero('incidentes', params, { refreshKey });

  const [busqueda, setBusqueda] = useState('');
  const texto = useDeferredValue(busqueda).trim().toLowerCase();

  const lista = useMemo(() => {
    const filas = data?.lista || [];
    if (!texto) return filas;
    return filas.filter((r) =>
      [r.folio, r.resumen, r.plaza, r.compania, r.ism, r.ubicacion].some((v) => String(v || '').toLowerCase().includes(texto)),
    );
  }, [data, texto]);

  const opcionPrioridad = useMemo(() => {
    const filas = data?.porPrioridad || [];
    return {
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
      xAxis: { type: 'category', data: filas.map((r) => r.prioridad) },
      yAxis: [{ type: 'value', minInterval: 1 }, { type: 'value', splitLine: { show: false }, axisLabel: { formatter: '{value} min' } }],
      series: [
        { name: 'Total', type: 'bar', data: filas.map((r) => ({ value: r.total, itemStyle: { color: PRIORIDAD_COLOR[r.prioridad] || SERIE.gris } })), barMaxWidth: 28 },
        { name: 'Tiempo prom. (min)', type: 'line', yAxisIndex: 1, data: filas.map((r) => r.mttr), itemStyle: { color: '#0F172A' }, symbolSize: 6 },
      ],
    };
  }, [data]);

  if (!data && loading) return <Cargando alto={420} />;
  if (!data && error) return <ErrorCarga mensaje={error} onRetry={recargar} />;

  const k = data.kpis;
  const toggle = (clave, valor) => setFiltro(clave, filtros[clave] === valor ? '' : valor);

  return (
    <>
      {error && <ErrorCarga mensaje={error} onRetry={recargar} />}
      <FilaKpis>
        <Kpi label="Total en periodo" value={k.total} active={!filtros.estatus} color="#003359" onClick={() => setFiltro('estatus', '')} />
        <Kpi label="Pendientes" value={k.pendientes} color={INCIDENTE_COLOR.PENDIENTE} active={filtros.estatus === 'PENDIENTE'} onClick={() => toggle('estatus', 'PENDIENTE')} />
        <Kpi label="En atención" value={k.enAtencion} color={INCIDENTE_COLOR['EN ATENCION']} active={filtros.estatus === 'EN ATENCION'} onClick={() => toggle('estatus', 'EN ATENCION')} />
        <Kpi label="Finalizados" value={k.finalizados} color={INCIDENTE_COLOR.FINALIZADO} active={filtros.estatus === 'FINALIZADO'} onClick={() => toggle('estatus', 'FINALIZADO')} />
        <Kpi label="Críticos (P1-P2)" value={k.criticos} color="#C0392B" />
        <Kpi label="Respuesta prom." value={fmtMinutos(k.respuesta)} sub="de creado a tomado" color="#475569" />
        <Kpi label="Tiempo prom." value={fmtMinutos(k.mttr)} sub="de atención" color="#475569" />
      </FilaKpis>

      <Rejilla min={320}>
        <Panel title="Por prioridad" hint="Volumen y tiempo promedio de atención">
          <EChart option={opcionPrioridad} height={220} />
        </Panel>
        <Panel title="Plazas con más incidentes" hint="Top 10">
          <BarrasSimples items={(data.porPlaza || []).map((r) => ({ label: r.plaza, value: r.total }))} />
        </Panel>
        <Panel title="Compañías" hint="Top 8">
          <BarrasSimples items={(data.porCompania || []).map((r) => ({ label: r.compania, value: r.total }))} color={SERIE.verde} />
        </Panel>
      </Rejilla>

      <Panel
        title="Listado de incidentes"
        hint={`${lista.length} registro(s)${data.lista.length >= 300 ? ' · se muestran los 300 más recientes' : ''}`}
        padded={false}
        actions={
          <>
            <TextField select size="small" label="Prioridad" value={filtros.prioridad || ''} onChange={(e) => setFiltro('prioridad', e.target.value)} sx={selectSx}>
              <MenuItem value="">Todas</MenuItem>
              {['P1', 'P2', 'P3', 'P4', 'P5'].map((p) => (
                <MenuItem key={p} value={p}>{p}</MenuItem>
              ))}
            </TextField>
            <TextField
              size="small"
              placeholder="Folio, resumen, plaza…"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              sx={{ width: 220, '& .MuiInputBase-root': { height: 32, fontSize: '0.78rem' } }}
              slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchOutlined sx={{ fontSize: 16 }} /></InputAdornment> } }}
            />
          </>
        }
      >
        <TablaDatos rows={lista} columns={COLUMNAS} maxHeight={560} pageSize={50} />
      </Panel>
    </>
  );
}
