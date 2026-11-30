import { useMemo } from 'react';
import { useOutletContext } from 'react-router-dom';
import { Box } from '@mui/material';

import useTablero from '../../hooks/useTablero';
import EChart from '../../components/tablero/EChart';
import {
  Cargando, ErrorCarga, FilaKpis, Kpi, Panel, Rejilla, TablaDatos,
} from '../../components/tablero/ui';
import { SERIE, fmtHoras, fmtMinutos } from '../../components/tablero/constantes';

function Porcentaje({ valor }) {
  const color = valor >= 90 ? '#0E9F6E' : valor >= 70 ? '#D97706' : '#C0392B';
  return <Box component="span" sx={{ fontWeight: 700, color }}>{valor}%</Box>;
}

const COLUMNAS = [
  { field: 'nombre', header: 'Ingeniero', render: (r) => <Box component="span" sx={{ fontWeight: 600 }}>{r.nombre}</Box> },
  { field: 'asignados', header: 'Asignados', align: 'right' },
  { field: 'finalizados', header: 'Finalizados', align: 'right' },
  { field: 'enAtencion', header: 'En atención', align: 'right' },
  { field: 'criticos', header: 'P1-P2', align: 'right' },
  { field: 'respuesta', header: 'Respuesta prom.', align: 'right', render: (r) => fmtMinutos(r.respuesta) },
  { field: 'mttr', header: 'Tiempo prom.', align: 'right', render: (r) => fmtMinutos(r.mttr) },
  { field: 'minutos', header: 'Horas trabajadas', align: 'right', render: (r) => fmtHoras(r.minutos) },
  {
    field: 'asistencia',
    header: 'Asistencia',
    align: 'right',
    sortValue: (r) => r.asistencia,
    render: (r) => <Porcentaje valor={r.asistencia} />,
  },
  { field: 'diasCompletos', header: 'Jornadas 9 h', align: 'right', render: (r) => `${r.diasCompletos} / ${r.diasReportados}` },
  { field: 'entradaPromedio', header: 'Entrada prom.', align: 'right' },
  { field: 'comidaPromedio', header: 'Comida prom.', align: 'right', render: (r) => fmtMinutos(r.comidaPromedio) },
];

export default function IngenierosTab() {
  const { filtros, refreshKey } = useOutletContext();
  const params = useMemo(
    () => ({ desde: filtros.desde, hasta: filtros.hasta, plaza: filtros.plaza, ism: filtros.ism }),
    [filtros.desde, filtros.hasta, filtros.plaza, filtros.ism],
  );
  const { data, loading, error, recargar } = useTablero('ingenieros', params, { refreshKey });

  const filas = useMemo(
    () =>
      (data?.ingenieros || []).map((r) => ({
        ...r,
        asistencia: r.diasHabiles ? Math.min(100, Math.round((r.diasReportados / r.diasHabiles) * 100)) : 0,
      })),
    [data],
  );

  const opcionCarga = useMemo(() => {
    const top = filas.slice(0, 15).reverse();
    return {
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
      xAxis: { type: 'value', minInterval: 1 },
      yAxis: { type: 'category', data: top.map((r) => r.nombre) },
      series: [
        { name: 'Finalizados', type: 'bar', stack: 't', data: top.map((r) => r.finalizados), itemStyle: { color: SERIE.verde }, barMaxWidth: 14 },
        { name: 'En atención', type: 'bar', stack: 't', data: top.map((r) => r.enAtencion), itemStyle: { color: SERIE.azul }, barMaxWidth: 14 },
      ],
    };
  }, [filas]);

  if (!data && loading) return <Cargando alto={420} />;
  if (!data && error) return <ErrorCarga mensaje={error} onRetry={recargar} />;

  const t = data.totales;
  const conDatos = filas.filter((r) => r.mttr !== null);
  const mttrGlobal = conDatos.length ? Math.round(conDatos.reduce((s, r) => s + r.mttr, 0) / conDatos.length) : null;

  return (
    <>
      {error && <ErrorCarga mensaje={error} onRetry={recargar} />}
      <FilaKpis>
        <Kpi label="Ingenieros" value={filas.length} color="#003359" />
        <Kpi label="Incidentes asignados" value={t.asignados} color="#1D6FB8" />
        <Kpi label="Finalizados" value={t.finalizados} color="#0E9F6E" sub={t.asignados ? `${Math.round((t.finalizados / t.asignados) * 100)}% del total` : undefined} />
        <Kpi label="Tiempo prom." value={fmtMinutos(mttrGlobal)} sub="de atención" color="#475569" />
        <Kpi label="Horas trabajadas" value={fmtHoras(t.minutos)} color="#475569" />
        <Kpi label="Jornadas completas" value={`${t.diasCompletos} / ${t.diasReportados}`} sub="9 h o más" color="#0E9F6E" />
      </FilaKpis>

      <Rejilla min={480}>
        <Panel title="Carga por ingeniero" hint="Top 15 por incidentes asignados en el periodo">
          <EChart option={opcionCarga} height={Math.max(220, Math.min(filas.length, 15) * 24 + 40)} />
        </Panel>
      </Rejilla>

      <Panel title="Detalle por ingeniero" hint="Haz clic en un encabezado para ordenar" padded={false}>
        <TablaDatos rows={filas} columns={COLUMNAS} maxHeight={520} pageSize={50} />
      </Panel>
    </>
  );
}
