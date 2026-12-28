// Clientes (supervisor): catálogo con sus incidentes, alta, edición y activar/desactivar.
import { AddOutlined, ArrowForwardOutlined, CloseOutlined, DownloadOutlined, EditOutlined } from '@mui/icons-material';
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
  Switch,
  TextField,
  Typography,
} from '@mui/material';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import api from '../../api/client';
import { ChipEstatusInc } from '../../components/centro/incidentes';
import { C, MONO, cardSx, rotuloSx, minutosTexto } from '../../components/centro/tokens';
import ThTabla from '../../components/centro/ThTabla';
import { AccionesVista, Barras, Buscador, ChipPrioridad, Etiqueta, Kpi, Segmentos, Titulo } from '../../components/centro/ui';
import { usePreferences } from '../../context/PreferencesContext';
import useEncargo from '../../hooks/useEncargo';
import useEnVivo from '../../hooks/useEnVivo';
import useTabla from '../../hooks/useTabla';
import useTx from '../../hooks/useTx';
import DashboardLayout from '../../layouts/DashboardLayout';

const thSx = { ...rotuloSx, color: C.muted, whiteSpace: 'nowrap', textAlign: 'left', px: 1.5, py: 0.75, borderBottom: `1px solid ${C.border}`, bgcolor: C.soft, position: 'sticky', top: 0, zIndex: 1 };
const tdSx = { px: 1.5, py: 0.9, borderBottom: `1px solid ${C.track}`, fontSize: '0.8rem', color: C.text, verticalAlign: 'middle', whiteSpace: 'nowrap' };

const FILTROS = {
  todos: () => true,
  activos: (c) => c.activo,
  abiertos: (c) => c.abiertos > 0,
  inactivos: (c) => !c.activo,
};

function ChipActivo({ activo }) {
  const tx = useTx();
  return (
    <Box component="span" sx={{ px: 1, py: 0.25, borderRadius: 999, fontSize: '0.7rem', fontWeight: 700, bgcolor: activo ? '#E7F7EF' : C.track, color: activo ? C.greenText : C.muted }}>
      {activo ? tx('Activo', 'Active') : tx('Inactivo', 'Inactive')}
    </Box>
  );
}

function FormularioCliente({ cliente, onClose, onGuardado }) {
  const tx = useTx();
  const [nombre, setNombre] = useState(cliente?.nombre || '');
  const [activo, setActivo] = useState(cliente?.activo ?? true);
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  const guardar = async (e) => {
    e.preventDefault();
    if (!nombre.trim()) { setError(tx('Escribe el nombre del cliente.', 'Enter the customer name.')); return; }
    setGuardando(true);
    try {
      if (cliente) await api.put(`/clientes/${cliente.id}`, { nombre, activo });
      else await api.post('/clientes', { nombre });
      onGuardado(cliente ? tx('Cliente actualizado.', 'Customer updated.') : tx('Cliente agregado.', 'Customer added.'));
    } catch (err) {
      setGuardando(false);
      setError(err.response?.data?.message || tx('No fue posible guardar el cliente.', 'Could not save the customer.'));
    }
  };

  return (
    <Dialog open onClose={guardando ? undefined : onClose} maxWidth="xs" fullWidth slotProps={{ paper: { sx: { borderRadius: 2.5 } } }}>
      <form onSubmit={guardar}>
        <DialogTitle sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontWeight: 800, fontSize: '1rem' }}>
          {cliente ? tx('Editar cliente', 'Edit customer') : tx('Nuevo cliente', 'New customer')}
          <IconButton size="small" onClick={onClose} disabled={guardando}><CloseOutlined fontSize="small" /></IconButton>
        </DialogTitle>
        <DialogContent dividers sx={{ borderColor: C.border }}>
          <TextField
            autoFocus fullWidth size="small" label={tx('Nombre del cliente *', 'Customer name *')} value={nombre}
            onChange={(e) => { setNombre(e.target.value); setError(''); }} error={Boolean(error)}
            helperText={error || (cliente ? tx('Los incidentes ya registrados conservan el nombre anterior.', 'Existing incidents keep the previous name.') : ' ')}
            slotProps={{ htmlInput: { maxLength: 150 } }}
          />
          {cliente && (
            <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mt: 1 }}>
              <Box>
                <Typography sx={{ fontSize: '0.82rem', fontWeight: 600, color: C.text }}>{activo ? tx('Activo', 'Active') : tx('Inactivo', 'Inactive')}</Typography>
                <Typography sx={{ fontSize: '0.72rem', color: C.muted }}>{activo ? tx('Aparece al crear incidentes', 'Shown when creating incidents') : tx('Oculto al crear incidentes', 'Hidden when creating incidents')}</Typography>
              </Box>
              <Switch checked={activo} disabled={guardando} onChange={(e) => setActivo(e.target.checked)} slotProps={{ input: { 'aria-label': tx('Cliente activo', 'Active customer') } }} />
            </Stack>
          )}
        </DialogContent>
        <DialogActions sx={{ p: 2 }}>
          <Button onClick={onClose} disabled={guardando} sx={{ textTransform: 'none', color: C.muted, fontWeight: 700 }}>{tx('Cancelar', 'Cancel')}</Button>
          <Button type="submit" variant="contained" disableElevation disabled={guardando} sx={{ textTransform: 'none', fontWeight: 700, bgcolor: C.navy, borderRadius: 2, px: 3 }}>
            {guardando ? <CircularProgress size={18} color="inherit" /> : tx('Guardar', 'Save')}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}

/* ===================== Columna derecha ===================== */
function MasIncidentes({ lista }) {
  const tx = useTx();
  const top = useMemo(() => lista.filter((c) => c.mes > 0).sort((a, b) => b.mes - a.mes).slice(0, 5), [lista]);
  return (
    <Box sx={{ ...cardSx, px: 2, py: 1.5, flexShrink: 0 }}>
      <Titulo>{tx('Más incidentes del mes', 'Most incidents this month')}</Titulo>
      <Box sx={{ mt: 1.25 }}>
        {top.length
          ? <Barras filas={top.map((c) => [c.nombre, c.mes, C.blue])} />
          : <Typography sx={{ fontSize: '0.78rem', color: C.muted, py: 1 }}>{tx('Sin incidentes este mes.', 'No incidents this month.')}</Typography>}
      </Box>
    </Box>
  );
}

function ClienteSeleccionado({ cliente }) {
  const tx = useTx();
  const navigate = useNavigate();
  return (
    <Box sx={{ ...cardSx, px: 2, py: 1.5, display: 'flex', flexDirection: 'column', flex: { lg: 1 }, minHeight: { lg: 0 } }}>
      <Etiqueta>{tx('Cliente seleccionado', 'Selected customer')}</Etiqueta>
      {!cliente ? (
        <Typography sx={{ m: 'auto', py: 3, fontSize: '0.8rem', color: C.muted }}>{tx('Elige un cliente de la tabla.', 'Pick a customer from the table.')}</Typography>
      ) : (
        <>
          <Typography noWrap title={cliente.nombre} sx={{ mt: 0.4, fontSize: '1rem', fontWeight: 700, color: C.text }}>{cliente.nombre}</Typography>
          <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1, mt: 1 }}>
            {[
              [tx('Abiertos', 'Open'), cliente.abiertos, cliente.abiertos ? C.redText : C.text],
              [tx('Respuesta prom.', 'Avg. response'), cliente.respuesta == null ? '—' : minutosTexto(cliente.respuesta), C.text],
            ].map(([t, v, color]) => (
              <Box key={t} sx={{ bgcolor: C.soft, border: `1px solid ${C.track}`, borderRadius: 2, px: 1.25, py: 0.8 }}>
                <Typography noWrap sx={{ fontSize: '0.68rem', color: C.muted }}>{t}</Typography>
                <Typography noWrap sx={{ fontSize: '1.1rem', fontWeight: 800, color }}>{v}</Typography>
              </Box>
            ))}
          </Box>
          <Typography sx={{ fontSize: '0.64rem', color: C.faint, mt: 0.5 }}>{tx('Respuesta: de creado a inicio de atención, este mes', 'Response: from created to started, this month')}</Typography>
          <Typography sx={{ mt: 1.25, mb: 0.25, fontSize: '0.76rem', fontWeight: 700, color: C.secondary }}>{tx('Abiertos ahora', 'Open now')}</Typography>
          <Box sx={{ flex: 1, minHeight: 60, overflow: 'auto' }}>
            {cliente.lista.length === 0 && <Typography sx={{ py: 1, fontSize: '0.78rem', color: C.muted }}>{tx('Sin incidentes abiertos.', 'No open incidents.')}</Typography>}
            {cliente.lista.map((i) => (
              <Stack key={i.id} direction="row" spacing={1} sx={{ alignItems: 'center', py: 0.7, borderBottom: `1px solid ${C.track}` }}>
                <Typography noWrap title={i.folio} sx={{ flex: 1, minWidth: 0, fontFamily: MONO, fontSize: '0.74rem', fontWeight: 700, color: C.blue }}>{i.folio}</Typography>
                <ChipPrioridad prioridad={i.prioridad} />
                <ChipEstatusInc estatus={i.estatus} />
              </Stack>
            ))}
          </Box>
          <Button
            size="small" variant="outlined" endIcon={<ArrowForwardOutlined sx={{ fontSize: 15 }} />}
            onClick={() => navigate('/distribucion-onsite', { state: { cliente: cliente.nombre } })}
            sx={{ mt: 1, height: 32, flexShrink: 0, textTransform: 'none', fontWeight: 600, fontSize: '0.76rem', borderColor: C.border, color: C.navy }}
          >
            {tx('Ver en Incidentes y Onsites', 'View in Incidents and Onsites')}
          </Button>
        </>
      )}
    </Box>
  );
}

/* ===================== Página ===================== */
export default function ClientesPage() {
  const tx = useTx();
  const { preferences } = usePreferences();
  const locale = preferences?.idioma === 'en-US' ? 'en-US' : 'es-MX';
  const [datos, setDatos] = useState(null); // { disponible, lista }
  const [error, setError] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [filtro, setFiltro] = useState('todos');
  const [seleccion, setSeleccion] = useState(null); // id
  const [formulario, setFormulario] = useState(null); // { cliente } · null = cerrado
  const [mensaje, setMensaje] = useState(null);

  useEncargo(useCallback((e) => {
    if (e.clienteId) { setBusqueda(''); setFiltro('todos'); setSeleccion(e.clienteId); }
  }, []));

  const cargar = useCallback(() => api.get('/clientes/resumen').then(
    (res) => { setDatos({ disponible: res.data.disponible, lista: res.data.data || [] }); setError(''); },
    (err) => setError(err.response?.data?.message || tx('No fue posible cargar los clientes.', 'Could not load customers.')),
  ), [tx]);

  useEffect(() => { cargar(); }, [cargar]);
  useEnVivo(cargar, ['clientes', 'incidentes']);

  const lista = useMemo(() => datos?.lista || [], [datos]);
  const conteo = useMemo(() => Object.fromEntries(Object.entries(FILTROS).map(([k, fn]) => [k, lista.filter(fn).length])), [lista]);
  const visibles = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return lista.filter((c) => FILTROS[filtro](c) && (!q || c.nombre.toLowerCase().includes(q)));
  }, [lista, busqueda, filtro]);
  const columnas = useMemo(() => [
    { clave: 'nombre', titulo: tx('Cliente', 'Customer'), valor: (c) => c.nombre },
    { clave: 'estatus', titulo: tx('Estatus', 'Status'), valor: (c) => (c.activo ? tx('Activo', 'Active') : tx('Inactivo', 'Inactive')) },
    { clave: 'abiertos', titulo: tx('Abiertos', 'Open'), valor: (c) => c.abiertos },
    { clave: 'p1', titulo: tx('P1 abiertos', 'Open P1'), valor: (c) => c.p1 },
    { clave: 'mes', titulo: tx('Incidentes del mes', 'This month'), valor: (c) => c.mes },
    { clave: 'ultimo', titulo: tx('Último incidente', 'Last incident'), valor: (c) => c.ultimo },
    { clave: 'acciones', titulo: '' },
  ], [tx]);
  const tabla = useTabla(visibles, columnas);
  const elegido = lista.find((c) => c.id === seleccion) || tabla.visibles[0] || null;
  const abiertos = lista.reduce((s, c) => s + c.abiertos, 0);
  const p1 = lista.reduce((s, c) => s + c.p1, 0);
  const delMes = lista.reduce((s, c) => s + c.mes, 0);

  const fmt = useMemo(() => new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }), [locale]);
  const fecha = (f) => (f ? fmt.format(new Date(f)) : '—');

  const exportar = async () => {
    const { descargarExcel } = await import('../../utils/excel');
    descargarExcel(
      'clientes.xlsx', 'Clientes',
      ['Cliente', 'Estatus', 'Abiertos', 'P1 abiertos', 'Incidentes del mes', 'Último incidente', 'Respuesta prom. del mes (min)'],
      tabla.visibles.map((c) => [c.nombre, c.activo ? 'Activo' : 'Inactivo', c.abiertos, c.p1, c.mes, (c.ultimo || '').replace('T', ' '), c.respuesta ?? '']),
    );
  };

  return (
    <DashboardLayout>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, height: { lg: 'calc(100vh - 32px - var(--x-barra, 0px))' }, minHeight: { lg: 560 } }}>
        {error && <Alert severity="error" sx={{ borderRadius: 2 }}>{error}</Alert>}
        {datos?.disponible === false && (
          <Alert severity="warning" sx={{ borderRadius: 2 }}>
            {tx('Falta correr la migración 006 (clientes) en la base de datos.', 'Database migration 006 (customers) has not been applied.')}
          </Alert>
        )}
        {!datos ? (
          !error && <Box sx={{ display: 'grid', placeItems: 'center', py: 10 }}><CircularProgress size={28} /></Box>
        ) : (
          <>
            <Box className="tira-kpi" sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', md: 'repeat(3, minmax(0, 1fr))', lg: 'repeat(5, minmax(0, 1fr)) minmax(0, 1.1fr)' }, gap: 1.25, flexShrink: 0 }}>
              <Kpi label={tx('Clientes activos', 'Active customers')} value={conteo.activos} extra={`/ ${lista.length}`} color={C.navy} foot={tx('Aparecen al crear incidentes', 'Shown when creating incidents')} />
              <Kpi label={tx('Con abiertos', 'With open')} value={conteo.abiertos} color={C.orangeDark} foot={tx('Con incidentes sin cerrar', 'With unclosed incidents')} />
              <Kpi label={tx('Incidentes abiertos', 'Open incidents')} value={abiertos} color={C.red} foot={p1 ? `${p1} P1` : tx('Ninguno P1', 'No P1')} footColor={p1 ? C.redText : C.muted} />
              <Kpi label={tx('Incidentes del mes', 'Incidents this month')} value={delMes} color={C.blue} foot={tx('De clientes del catálogo', 'From catalog customers')} />
              <Kpi label={tx('Inactivos', 'Inactive')} value={conteo.inactivos} color={C.muted} foot={tx('Ocultos en el formulario', 'Hidden in the form')} />
              <AccionesVista
                principal={tx('Nuevo cliente', 'New customer')} icono={<AddOutlined sx={{ fontSize: 16 }} />} deshabilitado={!datos.disponible} onPrincipal={() => setFormulario({ cliente: null })}
                exportar={tx('Exportar Excel', 'Export to Excel')} iconoExportar={<DownloadOutlined sx={{ fontSize: 15 }} />} onExportar={exportar}
              />
            </Box>

            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1fr) 280px', xl: 'minmax(0, 1fr) 330px' }, gap: 1.5, flex: { lg: 1 }, minHeight: { lg: 0 } }}>
              <Box sx={{ ...cardSx, display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: { xs: 360, lg: 0 } }}>
                <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'center', px: 2, py: 1.25, flexWrap: 'wrap', rowGap: 1 }}>
                  <Titulo>{tx('Clientes', 'Customers')}</Titulo>
                  <Box sx={{ flex: 1 }} />
                  <Segmentos
                    valor={filtro} onChange={setFiltro}
                    opciones={[
                      ['todos', tx('Todos', 'All'), conteo.todos], ['activos', tx('Activos', 'Active'), conteo.activos],
                      ['abiertos', tx('Con abiertos', 'With open'), conteo.abiertos], ['inactivos', tx('Inactivos', 'Inactive'), conteo.inactivos],
                    ]}
                  />
                  <Buscador valor={busqueda} onChange={setBusqueda} placeholder={tx('Buscar cliente', 'Search customer')} ancho={180} />
                </Stack>
                <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
                  <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead>
                      <tr>
                        {columnas.map((c) => <ThTabla key={c.clave} col={c} tabla={tabla} sx={thSx}>{c.titulo}</ThTabla>)}
                      </tr>
                    </thead>
                    <tbody>
                      {tabla.visibles.map((c) => (
                        <Box component="tr" key={c.id} onClick={() => setSeleccion(c.id)} sx={{ cursor: 'pointer', bgcolor: elegido?.id === c.id ? '#EFF6FC' : 'transparent', '&:hover': { bgcolor: elegido?.id === c.id ? '#EFF6FC' : C.soft } }}>
                          <Box component="td" sx={{ ...tdSx, fontWeight: 600, width: '100%', maxWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 120, color: c.activo ? C.text : C.muted }} title={c.nombre}>{c.nombre}</Box>
                          <Box component="td" sx={tdSx}><ChipActivo activo={c.activo} /></Box>
                          <Box component="td" sx={{ ...tdSx, fontWeight: c.abiertos ? 700 : 400, color: c.abiertos ? C.red : C.muted }}>{c.abiertos}</Box>
                          <Box component="td" sx={tdSx}>
                            {c.p1 ? <Box component="span" sx={{ px: 0.9, py: 0.2, borderRadius: 1, fontSize: '0.7rem', fontWeight: 700, bgcolor: '#FDECEC', color: C.red }}>{c.p1} P1</Box> : <Box component="span" sx={{ color: C.faint }}>—</Box>}
                          </Box>
                          <Box component="td" sx={{ ...tdSx, color: c.mes ? C.text : C.muted }}>{c.mes}</Box>
                          <Box component="td" sx={{ ...tdSx, fontSize: '0.76rem', color: c.ultimo ? C.secondary : C.faint }}>{fecha(c.ultimo)}</Box>
                          <Box component="td" sx={{ ...tdSx, px: 0.75, py: 0.4, textAlign: 'right' }}>
                            <IconButton size="small" title={tx('Editar', 'Edit')} onClick={(e) => { e.stopPropagation(); setFormulario({ cliente: c }); }}><EditOutlined sx={{ fontSize: 16 }} /></IconButton>
                          </Box>
                        </Box>
                      ))}
                    </tbody>
                  </Box>
                  {tabla.visibles.length === 0 && (
                    <Typography sx={{ textAlign: 'center', py: 6, fontSize: '0.82rem', color: C.muted }}>
                      {lista.length ? tx('Ningún cliente coincide con el filtro.', 'No customer matches the filter.') : tx('Aún no hay clientes en el catálogo.', 'No customers in the catalog yet.')}
                    </Typography>
                  )}
                </Box>
              </Box>

              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, minHeight: 0 }}>
                <MasIncidentes lista={lista} />
                <ClienteSeleccionado cliente={elegido} />
              </Box>
            </Box>
          </>
        )}
      </Box>

      {formulario && (
        <FormularioCliente
          cliente={formulario.cliente} onClose={() => setFormulario(null)}
          onGuardado={(texto) => { setFormulario(null); setMensaje({ tipo: 'success', texto }); cargar(); }}
        />
      )}
      <Snackbar open={Boolean(mensaje)} autoHideDuration={3500} onClose={() => setMensaje(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}>
        {mensaje ? <Alert severity={mensaje.tipo} onClose={() => setMensaje(null)} sx={{ fontSize: '0.8rem' }}>{mensaje.texto}</Alert> : <span />}
      </Snackbar>
    </DashboardLayout>
  );
}
