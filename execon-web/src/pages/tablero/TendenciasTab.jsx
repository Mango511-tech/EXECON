import { useMemo } from 'react';
import { useOutletContext } from 'react-router-dom';

import useTablero from '../../hooks/useTablero';
import EChart from '../../components/tablero/EChart';
import {
  Cargando, ErrorCarga, FilaKpis, Kpi, Panel, Rejilla,
} from '../../components/tablero/ui';
import { SERIE, fmtDia, fmtMinutos } from '../../components/tablero/constantes';

const promedio = (valores) => {
  const v = valores.filter((x) => x !== null && x !== undefined);
  return v.length ? Math.round(v.reduce((s, x) => s + Number(x), 0) / v.length) : null;
};

export default function TendenciasTab() {
  const { filtros, refreshKey } = useOutletContext();
  const params = useMemo(
    () => ({ desde: filtros.desde, hasta: filtros.hasta, plaza: filtros.plaza, ism: filtros.ism }),
    [filtros.desde, filtros.hasta, filtros.plaza, filtros.ism],
  );
  const { data, loading, error, recargar } = useTablero('tendencias', params, { refreshKey });

  const opciones = useMemo(() => {
    const serie = data?.serie || [];
    const dias = serie.map((r) => fmtDia(r.fecha, r.diaSemana));
    const x = { type: 'category', data: dias, boundaryGap: true };

    return {
      volumen: {
        xAxis: x,
        yAxis: { type: 'value', minInterval: 1 },
        series: [
          { name: 'Creados', type: 'bar', data: serie.map((r) => r.creados), itemStyle: { color: SERIE.azul }, barMaxWidth: 16 },
          { name: 'Finalizados', type: 'bar', data: serie.map((r) => r.finalizados), itemStyle: { color: SERIE.verde }, barMaxWidth: 16 },
          { name: 'Críticos', type: 'line', data: serie.map((r) => r.criticos), itemStyle: { color: SERIE.rojo }, symbolSize: 5 },
        ],
      },
      disponibilidad: {
        xAxis: { ...x, boundaryGap: false },
        yAxis: { type: 'value', min: 0, max: 100, axisLabel: { formatter: '{value}%' } },
        series: [
          {
            name: 'Disponibilidad',
            type: 'line',
            data: serie.map((r) => r.disponibilidad),
            connectNulls: true,
            itemStyle: { color: SERIE.azul },
            areaStyle: { color: 'rgba(29,111,184,.10)' },
            symbolSize: 5,
          },
        ],
      },
      tiempos: {
        xAxis: { ...x, boundaryGap: false },
        yAxis: { type: 'value', axisLabel: { formatter: '{value} min' } },
        series: [
          { name: 'Tiempo prom. de atención', type: 'line', data: serie.map((r) => r.mttr), connectNulls: true, itemStyle: { color: SERIE.ambar }, symbolSize: 5 },
          { name: 'Respuesta prom.', type: 'line', data: serie.map((r) => r.respuesta), connectNulls: true, itemStyle: { color: SERIE.azul }, symbolSize: 5 },
          {
            name: 'Jornada prom. (min)',
            type: 'line',
            data: serie.map((r) => r.minutosPromedio),
            connectNulls: true,
            itemStyle: { color: SERIE.gris },
            lineStyle: { type: 'dashed' },
            symbolSize: 4,
          },
        ],
      },
      ausencias: {
        xAxis: x,
        yAxis: { type: 'value', minInterval: 1 },
        series: [
          { name: 'Reportados', type: 'bar', stack: 'p', data: serie.map((r) => r.reportados), itemStyle: { color: SERIE.verde }, barMaxWidth: 16 },
          { name: 'Vacaciones', type: 'bar', stack: 'p', data: serie.map((r) => r.vacaciones), itemStyle: { color: '#64748B' }, barMaxWidth: 16 },
          { name: 'Proyecto', type: 'bar', stack: 'p', data: serie.map((r) => r.proyecto), itemStyle: { color: '#6D5BB8' }, barMaxWidth: 16 },
        ],
      },
    };
  }, [data]);

  if (!data && loading) return <Cargando alto={420} />;
  if (!data && error) return <ErrorCarga mensaje={error} onRetry={recargar} />;

  const serie = data.serie;
  const habiles = serie.filter((r) => r.diaSemana < 6);
  const creados = serie.reduce((s, r) => s + r.creados, 0);
  const finalizados = serie.reduce((s, r) => s + r.finalizados, 0);

  return (
    <>
      {error && <ErrorCarga mensaje={error} onRetry={recargar} />}
      <FilaKpis>
        <Kpi label="Días en periodo" value={serie.length} sub={`${habiles.length} hábiles`} color="#475569" />
        <Kpi label="Incidentes creados" value={creados} color={SERIE.azul} sub={`${(creados / Math.max(1, serie.length)).toFixed(1)} por día`} />
        <Kpi label="Finalizados" value={finalizados} color={SERIE.verde} sub="por fecha de cierre" />
        <Kpi label="Disponibilidad prom." value={`${promedio(habiles.map((r) => r.disponibilidad)) ?? 0}%`} sub="días hábiles" color="#003359" />
        <Kpi label="Tiempo prom." value={fmtMinutos(promedio(serie.map((r) => r.mttr)))} sub="de atención" color="#475569" />
      </FilaKpis>

      <Rejilla min={460}>
        <Panel title="Volumen de incidentes por día">
          <EChart option={opciones.volumen} />
        </Panel>
        <Panel title="Disponibilidad diaria" hint="Ingenieros que reportaron entrada ÷ plantilla sin vacaciones">
          <EChart option={opciones.disponibilidad} />
        </Panel>
        <Panel title="Tiempos" hint="Respuesta (creado → tomado), atención (por fecha de cierre) y duración de jornada">
          <EChart option={opciones.tiempos} />
        </Panel>
        <Panel title="Presencia y ausencias planeadas">
          <EChart option={opciones.ausencias} />
        </Panel>
      </Rejilla>
    </>
  );
}
