import { memo, useDeferredValue, useMemo, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { Box, InputAdornment, TextField, Typography } from '@mui/material';
import { SearchOutlined } from '@mui/icons-material';

import useTablero from '../../hooks/useTablero';
import {
  Cargando, ErrorCarga, Etiqueta, FilaKpis, Kpi, Panel, TablaDatos, Vacio,
} from '../../components/tablero/ui';
import { ORDEN_ESTATUS, ESTATUS, PRIORIDAD_COLOR, fmtMinutos } from '../../components/tablero/constantes';

const REFRESCO_MS = 30000;

// Más de este tiempo en comida o sin actualizar estatus se marca en ámbar.
const ALERTA_COMIDA_MIN = 60;

const TarjetaIngeniero = memo(function TarjetaIngeniero({ p }) {
  const est = ESTATUS[p.estatus] || ESTATUS.sin_reportar;
  const comidaLarga = p.estatus === 'comida' && p.minutosEnEstatus > ALERTA_COMIDA_MIN;

  return (
    <Box
      sx={{
        p: 1.25,
        border: '1px solid',
        borderColor: comidaLarga ? '#D97706' : 'divider',
        borderLeft: `3px solid ${est.color}`,
        borderRadius: 1.5,
        minWidth: 0,
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.5 }}>
        <Typography noWrap sx={{ fontSize: '0.82rem', fontWeight: 700, color: 'text.primary', flex: 1 }}>
          {p.nombre}
        </Typography>
        <Etiqueta color={est.color}>{est.label}</Etiqueta>
      </Box>
      <Typography noWrap sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>
        {p.actividad || '—'}
        {p.minutosEnEstatus !== null && ` · hace ${fmtMinutos(p.minutosEnEstatus)}`}
        {p.entrada && ` · entrada ${p.entrada}`}
      </Typography>
      {p.incidenteFolio && (
        <Typography noWrap sx={{ fontSize: '0.72rem', mt: 0.4, color: 'text.primary' }} title={p.incidenteResumen}>
          <Box component="span" sx={{ fontWeight: 700, color: PRIORIDAD_COLOR[p.incidentePrioridad] || 'inherit' }}>
            {p.incidentePrioridad} {p.incidenteFolio}
          </Box>{' '}
          {p.incidenteResumen}
          {p.incidentesAbiertos > 1 && ` (+${p.incidentesAbiertos - 1})`}
        </Typography>
      )}
    </Box>
  );
});

const COLUMNAS_PENDIENTES = [
  {
    field: 'prioridad',
    header: 'Prio.',
    render: (r) => <Etiqueta color={PRIORIDAD_COLOR[r.prioridad] || '#64748B'}>{r.prioridad}</Etiqueta>,
  },
  { field: 'folio', header: 'Folio' },
  { field: 'resumen', header: 'Resumen' },
  { field: 'plaza', header: 'Plaza' },
  {
    field: 'minutosEspera',
    header: 'Espera',
    align: 'right',
    render: (r) => (
      <Box component="span" sx={{ fontWeight: 700, color: r.minutosEspera > 30 ? '#C0392B' : 'text.primary' }}>
        {fmtMinutos(r.minutosEspera)}
      </Box>
    ),
  },
];

export default function EnVivoTab() {
  const { filtros, refreshKey } = useOutletContext();
  const params = useMemo(() => ({ plaza: filtros.plaza, ism: filtros.ism }), [filtros.plaza, filtros.ism]);
  const { data, loading, error, actualizado, recargar } = useTablero('en-vivo', params, { intervalMs: REFRESCO_MS, refreshKey });

  const [estatusSel, setEstatusSel] = useState(null);
  const [busqueda, setBusqueda] = useState('');
  const busquedaDiferida = useDeferredValue(busqueda);

  const personal = useMemo(() => {
    const texto = busquedaDiferida.trim().toLowerCase();
    return (data?.personal || []).filter(
      (p) => (!estatusSel || p.estatus === estatusSel) && (!texto || p.nombre.toLowerCase().includes(texto)),
    );
  }, [data, estatusSel, busquedaDiferida]);

  if (!data && loading) return <Cargando alto={420} />;
  if (!data && error) return <ErrorCarga mensaje={error} onRetry={recargar} />;

  const { resumen, incidentes, pendientes } = data;

  return (
    <>
      {error && <ErrorCarga mensaje={`${error} Se muestra la última información disponible.`} onRetry={recargar} />}

      <FilaKpis min={140}>
        <Kpi
          label="Disponibilidad"
          value={`${resumen.disponibilidad}%`}
          sub={`${resumen.activos} de ${resumen.total - resumen.vacaciones} reportados`}
          color="#003359"
        />
        {ORDEN_ESTATUS.map((id) => (
          <Kpi
            key={id}
            label={ESTATUS[id].label}
            value={resumen[id]}
            color={ESTATUS[id].color}
            active={estatusSel === id}
            onClick={() => setEstatusSel((prev) => (prev === id ? null : id))}
          />
        ))}
      </FilaKpis>

      <FilaKpis min={150}>
        <Kpi label="Pendientes sin asignar" value={incidentes.pendientes} color="#D97706" />
        <Kpi label="En atención" value={incidentes.enAtencion} color="#1D6FB8" />
        <Kpi label="Críticos abiertos (P1-P2)" value={incidentes.criticosAbiertos} color="#C0392B" />
        <Kpi label="Creados hoy" value={incidentes.creadosHoy} />
        <Kpi label="Finalizados hoy" value={incidentes.finalizadosHoy} color="#0E9F6E" />
      </FilaKpis>

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 2fr) minmax(0, 1fr)' }, gap: 1.5, alignItems: 'start' }}>
        <Panel
          title="Personal en este momento"
          hint={
            `${personal.length} ingeniero(s)` +
            (estatusSel ? ` · ${ESTATUS[estatusSel].label}` : '') +
            (actualizado ? ` · actualizado ${actualizado.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}` : '')
          }
          actions={
            <TextField
              size="small"
              placeholder="Buscar ingeniero…"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              sx={{ width: 200, '& .MuiInputBase-root': { height: 32, fontSize: '0.78rem' } }}
              slotProps={{
                input: {
                  startAdornment: (
                    <InputAdornment position="start">
                      <SearchOutlined sx={{ fontSize: 16 }} />
                    </InputAdornment>
                  ),
                },
              }}
            />
          }
        >
          {personal.length ? (
            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 1, maxHeight: 520, overflow: 'auto' }}>
              {personal.map((p) => (
                <TarjetaIngeniero key={p.id} p={p} />
              ))}
            </Box>
          ) : (
            <Vacio texto="No hay ingenieros con ese criterio." />
          )}
        </Panel>

        <Panel title="Incidentes pendientes de asignar" hint="Ordenados por prioridad y antigüedad" padded={false}>
          <TablaDatos rows={pendientes} columns={COLUMNAS_PENDIENTES} pageSize={15} maxHeight={520} emptyText="No hay incidentes pendientes." />
        </Panel>
      </Box>
    </>
  );
}
