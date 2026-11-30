import { useMemo } from 'react';
import { useOutletContext } from 'react-router-dom';
import { Box, Typography } from '@mui/material';

import useTablero from '../../hooks/useTablero';
import EChart from '../../components/tablero/EChart';
import {
  Cargando, ErrorCarga, Etiqueta, FilaKpis, Kpi, Panel, Rejilla, TablaDatos, Vacio,
} from '../../components/tablero/ui';
import { ESTATUS, fmtDia } from '../../components/tablero/constantes';

const TIPO_COLOR = { VACACIONES: '#64748B', PROYECTO: '#6D5BB8' };

const COLUMNAS_AUSENCIAS = [
  { field: 'nombre', header: 'Ingeniero' },
  { field: 'tipo', header: 'Tipo', render: (r) => <Etiqueta color={TIPO_COLOR[r.tipo] || '#64748B'}>{r.tipo === 'VACACIONES' ? 'Vacaciones' : 'Proyecto'}</Etiqueta> },
  { field: 'fechaInicio', header: 'Inicio' },
  { field: 'fechaFin', header: 'Fin' },
  { field: 'diasEnPeriodo', header: 'Días en periodo', align: 'right' },
  { field: 'comentario', header: 'Comentario', render: (r) => r.comentario || '—' },
];

function TarjetaTurno({ turno }) {
  const pct = turno.asignados ? Math.round((turno.presentes / turno.asignados) * 100) : 0;
  const color = !turno.asignados ? '#94A3B8' : pct >= 90 ? '#0E9F6E' : pct >= 60 ? '#D97706' : '#C0392B';

  return (
    <Box sx={{ border: '1px solid', borderColor: 'divider', borderTop: `3px solid ${color}`, borderRadius: 1.5, p: 1.25 }}>
      <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1, mb: 0.75 }}>
        <Typography sx={{ fontSize: '0.86rem', fontWeight: 700, color: 'text.primary' }}>{turno.nombre}</Typography>
        <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>{turno.inicio}–{turno.fin}</Typography>
        <Typography sx={{ ml: 'auto', fontSize: '0.86rem', fontWeight: 800, color }}>
          {turno.presentes}/{turno.asignados}
        </Typography>
      </Box>
      {turno.ingenieros.length ? (
        <Box sx={{ display: 'grid', gap: 0.5 }}>
          {turno.ingenieros.map((i) => {
            const est = ESTATUS[i.estatus] || ESTATUS.sin_reportar;
            return (
              <Box key={i.id} sx={{ display: 'flex', alignItems: 'center', gap: 1, fontSize: '0.76rem' }}>
                <Typography noWrap sx={{ fontSize: 'inherit', flex: 1, color: 'text.primary' }}>{i.nombre}</Typography>
                {i.entrada && <Typography sx={{ fontSize: '0.7rem', color: 'text.secondary' }}>{i.entrada}</Typography>}
                <Etiqueta color={est.color}>{est.label}</Etiqueta>
              </Box>
            );
          })}
        </Box>
      ) : (
        <Typography sx={{ fontSize: '0.74rem', color: 'text.secondary' }}>Sin ingenieros asignados hoy.</Typography>
      )}
    </Box>
  );
}

export default function CoberturaTab() {
  const { filtros, refreshKey } = useOutletContext();
  const params = useMemo(
    () => ({ desde: filtros.desde, hasta: filtros.hasta, ism: filtros.ism }),
    [filtros.desde, filtros.hasta, filtros.ism],
  );
  const { data, loading, error, recargar } = useTablero('cobertura', params, { refreshKey });

  const opcionDiaria = useMemo(() => {
    const filas = data?.diaria || [];
    return {
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
      xAxis: { type: 'category', data: filas.map((r) => fmtDia(r.fecha, r.diaSemana)) },
      yAxis: { type: 'value', minInterval: 1 },
      series: [
        { name: 'Disponibles', type: 'bar', stack: 'c', data: filas.map((r) => r.disponibles), itemStyle: { color: '#0E9F6E' }, barMaxWidth: 18 },
        { name: 'Proyecto', type: 'bar', stack: 'c', data: filas.map((r) => r.proyecto), itemStyle: { color: TIPO_COLOR.PROYECTO }, barMaxWidth: 18 },
        { name: 'Vacaciones', type: 'bar', stack: 'c', data: filas.map((r) => r.vacaciones), itemStyle: { color: TIPO_COLOR.VACACIONES }, barMaxWidth: 18 },
      ],
    };
  }, [data]);

  if (!data && loading) return <Cargando alto={420} />;
  if (!data && error) return <ErrorCarga mensaje={error} onRetry={recargar} />;

  const { turnos, sinTurno, ausencias, diaria } = data;
  const asignados = turnos.reduce((s, t) => s + t.asignados, 0);
  const presentes = turnos.reduce((s, t) => s + t.presentes, 0);
  const minDisponibles = diaria.length ? Math.min(...diaria.map((d) => d.disponibles)) : 0;
  const diaCritico = diaria.find((d) => d.disponibles === minDisponibles);

  return (
    <>
      {error && <ErrorCarga mensaje={error} onRetry={recargar} />}
      <FilaKpis>
        <Kpi label="Turnos activos hoy" value={turnos.length} color="#003359" />
        <Kpi label="Presentes / asignados hoy" value={`${presentes}/${asignados}`} color={presentes >= asignados ? '#0E9F6E' : '#D97706'} />
        <Kpi label="Sin turno asignado" value={sinTurno.length} color={sinTurno.length ? '#C0392B' : '#0E9F6E'} />
        <Kpi label="Ausencias en periodo" value={ausencias.length} color="#64748B" />
        <Kpi
          label="Día con menos personal"
          value={minDisponibles}
          sub={diaCritico ? fmtDia(diaCritico.fecha, diaCritico.diaSemana) : undefined}
          color="#D97706"
        />
      </FilaKpis>

      <Panel title="Turnos de hoy" hint="Asignaciones vigentes y entrada registrada" sx={{ mb: 1.5 }}>
        {turnos.length ? (
          <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 1 }}>
            {turnos.map((t) => (
              <TarjetaTurno key={t.id} turno={t} />
            ))}
          </Box>
        ) : (
          <Vacio texto="No hay turnos activos para hoy." />
        )}
      </Panel>

      <Rejilla min={420}>
        <Panel title="Personal disponible por día" hint="Plantilla menos vacaciones y proyectos planeados">
          <EChart option={opcionDiaria} height={240} />
        </Panel>
        <Panel title="Ingenieros sin turno vigente" hint="No aparecen en ninguna asignación activa hoy">
          {sinTurno.length ? (
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
              {sinTurno.map((i) => (
                <Etiqueta key={i.id} color="#C0392B">{i.nombre}</Etiqueta>
              ))}
            </Box>
          ) : (
            <Vacio texto="Todos los ingenieros tienen turno." />
          )}
        </Panel>
      </Rejilla>

      <Panel title="Ausencias planeadas" hint="Vacaciones y proyectos que se cruzan con el periodo" padded={false}>
        <TablaDatos rows={ausencias} columns={COLUMNAS_AUSENCIAS} pageSize={30} emptyText="No hay ausencias planeadas en el periodo." />
      </Panel>
    </>
  );
}
