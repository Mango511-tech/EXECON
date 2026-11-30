import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { NavLink, Outlet, useLocation, useSearchParams } from 'react-router-dom';
import { Box, Button, MenuItem, TextField, Tooltip, Typography } from '@mui/material';
import { RefreshOutlined, RestartAltOutlined } from '@mui/icons-material';

import DashboardLayout from '../../layouts/DashboardLayout';
import { fetchTablero } from '../../services/tableroService';
import { Cargando } from '../../components/tablero/ui';

/*
  Contenedor del tablero del supervisor.
  - El menú lateral (DashboardLayout) queda fijo; solo cambia el contenido de la pestaña.
  - Cada pestaña tiene su propia ruta (/dashboard/<pestaña>) y se descarga solo al abrirla.
  - Los filtros viven en la URL (?desde=&hasta=&plaza=&ism=): se conservan al cambiar de
    pestaña, al recargar y se pueden compartir como enlace.
*/

// rango = [días desde hoy para "desde", días desde hoy para "hasta"] (igual que el backend)
const PESTANAS = [
  { id: 'en-vivo', label: 'En vivo', fechas: false, plaza: true, ism: true },
  { id: 'ingenieros', label: 'Ingenieros', fechas: true, rango: [-6, 0], plaza: true, ism: true },
  { id: 'incidentes', label: 'Incidentes / Onsites', fechas: true, rango: [-6, 0], plaza: true, ism: true },
  { id: 'tendencias', label: 'Tendencias', fechas: true, rango: [-29, 0], plaza: true, ism: true },
  { id: 'cobertura', label: 'Cobertura', fechas: true, rango: [0, 13], plaza: false, ism: true },
];

function fechaRelativa(dias) {
  const d = new Date();
  d.setDate(d.getDate() + dias);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const FILTROS_GLOBALES = ['desde', 'hasta', 'plaza', 'ism'];

const controlSx = {
  minWidth: 140,
  '& .MuiInputBase-root': { height: 34, fontSize: '0.8rem' },
  '& .MuiInputLabel-root': { fontSize: '0.8rem' },
};

export default function TableroPage() {
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [catalogos, setCatalogos] = useState({ plazas: [], ingenieros: [] });
  const [refreshKey, setRefreshKey] = useState(0);

  const tabId = location.pathname.split('/')[2] || 'en-vivo';
  const tab = PESTANAS.find((p) => p.id === tabId) || PESTANAS[0];

  // Catálogos para los filtros: una sola vez por sesión del tablero.
  useEffect(() => {
    const controller = new AbortController();
    fetchTablero('filtros', {}, controller.signal)
      .then((body) => setCatalogos(body?.data || { plazas: [], ingenieros: [] }))
      .catch(() => {});
    return () => controller.abort();
  }, []);

  const filtros = useMemo(() => Object.fromEntries(searchParams.entries()), [searchParams]);

  const setFiltro = useCallback(
    (clave, valor) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (valor === undefined || valor === null || valor === '') next.delete(clave);
          else next.set(clave, valor);
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const limpiar = () => {
    setSearchParams(new URLSearchParams(), { replace: true });
  };

  const hayFiltros = FILTROS_GLOBALES.some((k) => filtros[k]) || filtros.estatus || filtros.prioridad;

  const contexto = useMemo(
    () => ({ filtros, setFiltro, catalogos, refreshKey }),
    [filtros, setFiltro, catalogos, refreshKey],
  );

  return (
    <DashboardLayout>
      <Box sx={{ pb: 3 }}>
        {/* Pestañas */}
        <Box
          component="nav"
          aria-label="Secciones del tablero"
          sx={{
            display: 'flex',
            gap: 0.5,
            overflowX: 'auto',
            borderBottom: '1px solid',
            borderColor: 'divider',
            mb: 1.5,
          }}
        >
          {PESTANAS.map((p) => (
            <Box
              key={p.id}
              component={NavLink}
              to={{ pathname: `/dashboard/${p.id}`, search: location.search }}
              sx={{
                px: 1.75,
                py: 1,
                fontSize: '0.84rem',
                fontWeight: 600,
                whiteSpace: 'nowrap',
                textDecoration: 'none',
                color: 'text.secondary',
                borderBottom: '2px solid transparent',
                mb: '-1px',
                '&:hover': { color: 'text.primary' },
                '&.active': { color: 'primary.main', borderBottomColor: 'primary.main' },
              }}
            >
              {p.label}
              {p.id === 'en-vivo' && (
                <Box
                  component="span"
                  sx={{ display: 'inline-block', width: 7, height: 7, ml: 0.75, borderRadius: '50%', bgcolor: '#0E9F6E', verticalAlign: 'middle' }}
                />
              )}
            </Box>
          ))}
        </Box>

        {/* Filtros comunes */}
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center', mb: 1.5 }}>
          {tab.fechas && (
            <>
              <TextField
                type="date"
                size="small"
                label="Desde"
                value={filtros.desde || fechaRelativa(tab.rango[0])}
                onChange={(e) => setFiltro('desde', e.target.value)}
                slotProps={{ inputLabel: { shrink: true } }}
                sx={controlSx}
              />
              <TextField
                type="date"
                size="small"
                label="Hasta"
                value={filtros.hasta || fechaRelativa(tab.rango[1])}
                onChange={(e) => setFiltro('hasta', e.target.value)}
                slotProps={{ inputLabel: { shrink: true } }}
                sx={controlSx}
              />
            </>
          )}
          {tab.plaza && (
            <TextField
              select
              size="small"
              label="Plaza"
              value={filtros.plaza || ''}
              onChange={(e) => setFiltro('plaza', e.target.value)}
              sx={{ ...controlSx, minWidth: 170 }}
            >
              <MenuItem value="">Todas</MenuItem>
              {catalogos.plazas.map((plaza) => (
                <MenuItem key={plaza} value={plaza}>{plaza}</MenuItem>
              ))}
            </TextField>
          )}
          {tab.ism && (
            <TextField
              select
              size="small"
              label="Ingeniero"
              value={filtros.ism || ''}
              onChange={(e) => setFiltro('ism', e.target.value)}
              sx={{ ...controlSx, minWidth: 190 }}
            >
              <MenuItem value="">Todos</MenuItem>
              {catalogos.ingenieros.map((i) => (
                <MenuItem key={i.id} value={String(i.id)}>{i.nombre}</MenuItem>
              ))}
            </TextField>
          )}

          {!tab.fechas && (
            <Typography sx={{ fontSize: '0.74rem', color: 'text.secondary' }}>
              Datos del día · se actualizan cada 30 s
            </Typography>
          )}

          <Box sx={{ ml: 'auto', display: 'flex', gap: 1 }}>
            {hayFiltros && (
              <Button size="small" startIcon={<RestartAltOutlined />} onClick={limpiar} sx={{ textTransform: 'none' }}>
                Limpiar filtros
              </Button>
            )}
            <Tooltip title="Actualizar">
              <Button
                size="small"
                variant="outlined"
                onClick={() => setRefreshKey((k) => k + 1)}
                sx={{ minWidth: 34, height: 34, p: 0 }}
                aria-label="Actualizar"
              >
                <RefreshOutlined fontSize="small" />
              </Button>
            </Tooltip>
          </Box>
        </Box>

        <Suspense fallback={<Cargando alto={360} />}>
          <Outlet context={contexto} />
        </Suspense>
      </Box>
    </DashboardLayout>
  );
}
