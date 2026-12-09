// Catálogo de clientes (supervisor): alta, edición y activar/desactivar.
import { AddOutlined, CloseOutlined, EditOutlined, SearchOutlined } from '@mui/icons-material';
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
  InputBase,
  Snackbar,
  Stack,
  Switch,
  TextField,
  Typography,
} from '@mui/material';
import { useCallback, useEffect, useMemo, useState } from 'react';

import api from '../../api/client';
import { C, cardSx } from '../../components/centro/tokens';
import ThTabla from '../../components/centro/ThTabla';
import { Kpi, Titulo } from '../../components/centro/ui';
import useTabla from '../../hooks/useTabla';
import useTx from '../../hooks/useTx';
import DashboardLayout from '../../layouts/DashboardLayout';

const thSx = { fontSize: '0.62rem', fontWeight: 700, letterSpacing: '0.05em', color: C.muted, textTransform: 'uppercase', whiteSpace: 'nowrap', textAlign: 'left', px: 1.5, py: 0.75, borderBottom: `1px solid ${C.border}`, bgcolor: C.soft, position: 'sticky', top: 0, zIndex: 1 };
const tdSx = { px: 1.5, py: 0.8, borderBottom: `1px solid ${C.track}`, fontSize: '0.8rem', color: C.text, verticalAlign: 'middle' };

function FormularioCliente({ cliente, onClose, onGuardado }) {
  const tx = useTx();
  const [nombre, setNombre] = useState(cliente?.nombre || '');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  const guardar = async (e) => {
    e.preventDefault();
    if (!nombre.trim()) { setError(tx('Escribe el nombre del cliente.', 'Enter the customer name.')); return; }
    setGuardando(true);
    try {
      if (cliente) await api.put(`/clientes/${cliente.id}`, { nombre });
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

export default function ClientesPage() {
  const tx = useTx();
  const [datos, setDatos] = useState(null); // { disponible, lista }
  const [error, setError] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [formulario, setFormulario] = useState(null); // { cliente } · null = cerrado
  const [mensaje, setMensaje] = useState(null);
  const [cambiando, setCambiando] = useState(null);

  const cargar = useCallback(() => api.get('/clientes').then(
    (res) => { setDatos({ disponible: res.data.disponible, lista: res.data.data || [] }); setError(''); },
    (err) => setError(err.response?.data?.message || tx('No fue posible cargar los clientes.', 'Could not load customers.')),
  ), [tx]);

  useEffect(() => {
    let vigente = true;
    api.get('/clientes').then(
      (res) => { if (vigente) setDatos({ disponible: res.data.disponible, lista: res.data.data || [] }); },
      (err) => { if (vigente) setError(err.response?.data?.message || tx('No fue posible cargar los clientes.', 'Could not load customers.')); },
    );
    return () => { vigente = false; };
  }, [tx]);

  const lista = useMemo(() => datos?.lista || [], [datos]);
  const visibles = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return q ? lista.filter((c) => c.nombre.toLowerCase().includes(q)) : lista;
  }, [lista, busqueda]);
  const columnas = useMemo(() => [
    { clave: 'nombre', titulo: tx('Cliente', 'Customer'), valor: (c) => c.nombre },
    { clave: 'incidentes', titulo: tx('Incidentes', 'Incidents'), valor: (c) => c.incidentes },
    { clave: 'abiertos', titulo: tx('Abiertos', 'Open'), valor: (c) => c.abiertos },
    { clave: 'estado', titulo: tx('Estado', 'Status'), valor: (c) => (c.activo ? tx('Activo', 'Active') : tx('Inactivo', 'Inactive')), filtrable: true },
    { clave: 'acciones', titulo: '' },
  ], [tx]);
  const tabla = useTabla(visibles, columnas);
  const activos = lista.filter((c) => c.activo).length;
  const conAbiertos = lista.filter((c) => c.abiertos > 0).length;

  const alternar = async (c) => {
    setCambiando(c.id);
    try {
      await api.put(`/clientes/${c.id}`, { activo: !c.activo });
      await cargar();
      setMensaje({ tipo: 'success', texto: c.activo ? tx(`${c.nombre} desactivado.`, `${c.nombre} deactivated.`) : tx(`${c.nombre} activado.`, `${c.nombre} activated.`) });
    } catch (err) {
      setMensaje({ tipo: 'error', texto: err.response?.data?.message || tx('No fue posible actualizar el cliente.', 'Could not update the customer.') });
    } finally {
      setCambiando(null);
    }
  };

  return (
    <DashboardLayout>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, height: { lg: 'calc(100vh - 32px)' }, minHeight: { lg: 560 } }}>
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
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', md: 'repeat(4, minmax(0, 1fr))' }, gap: 1.25, flexShrink: 0 }}>
              <Kpi label={tx('Clientes', 'Customers')} value={lista.length} color={C.navy} foot={tx('En el catálogo', 'In the catalog')} />
              <Kpi label={tx('Activos', 'Active')} value={activos} color={C.green} foot={tx('Aparecen al crear incidentes', 'Shown when creating incidents')} />
              <Kpi label={tx('Inactivos', 'Inactive')} value={lista.length - activos} color={C.muted} foot={tx('Ocultos en el formulario', 'Hidden in the form')} />
              <Kpi label={tx('Con abiertos', 'With open')} value={conAbiertos} color={C.orangeDark} foot={tx('Clientes con incidentes abiertos', 'Customers with open incidents')} />
            </Box>

            <Box sx={{ ...cardSx, display: 'flex', flexDirection: 'column', flex: { lg: 1 }, minHeight: { xs: 360, lg: 0 } }}>
              <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'center', px: 2, py: 1.25, flexWrap: 'wrap', rowGap: 1 }}>
                <Titulo sub={tx(`${visibles.length} de ${lista.length} clientes`, `${visibles.length} of ${lista.length} customers`)}>{tx('Clientes', 'Customers')}</Titulo>
                <Box sx={{ flex: 1 }} />
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, px: 1, height: 30, border: `1px solid ${C.border}`, borderRadius: 1.5, width: 220 }}>
                  <SearchOutlined sx={{ fontSize: 16, color: C.faint }} />
                  <InputBase value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder={tx('Buscar cliente', 'Search customer')} sx={{ fontSize: '0.76rem', flex: 1 }} />
                </Box>
                <Button size="small" variant="contained" disableElevation disabled={!datos.disponible} startIcon={<AddOutlined />} onClick={() => setFormulario({ cliente: null })}
                  sx={{ height: 30, textTransform: 'none', fontWeight: 700, bgcolor: C.navy, borderRadius: 1.5 }}>
                  {tx('Nuevo cliente', 'New customer')}
                </Button>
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
                      <Box component="tr" key={c.id} sx={{ '&:hover': { bgcolor: C.soft }, opacity: c.activo ? 1 : 0.6 }}>
                        <Box component="td" sx={{ ...tdSx, fontWeight: 600, width: '100%' }}>{c.nombre}</Box>
                        <Box component="td" sx={tdSx}>{c.incidentes}</Box>
                        <Box component="td" sx={{ ...tdSx, fontWeight: c.abiertos ? 700 : 400, color: c.abiertos ? C.orangeDark : C.muted }}>{c.abiertos}</Box>
                        <Box component="td" sx={{ ...tdSx, whiteSpace: 'nowrap' }}>
                          <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
                            <Switch size="small" checked={c.activo} disabled={cambiando === c.id} onChange={() => alternar(c)} />
                            <Typography sx={{ fontSize: '0.74rem', color: c.activo ? C.greenText : C.muted, fontWeight: 600 }}>{c.activo ? tx('Activo', 'Active') : tx('Inactivo', 'Inactive')}</Typography>
                          </Stack>
                        </Box>
                        <Box component="td" sx={{ ...tdSx, textAlign: 'right' }}>
                          <IconButton size="small" title={tx('Editar', 'Edit')} onClick={() => setFormulario({ cliente: c })}><EditOutlined sx={{ fontSize: 16 }} /></IconButton>
                        </Box>
                      </Box>
                    ))}
                  </tbody>
                </Box>
                {tabla.visibles.length === 0 && (
                  <Typography sx={{ textAlign: 'center', py: 6, fontSize: '0.82rem', color: C.muted }}>
                    {lista.length ? tx('Ningún cliente coincide con la búsqueda.', 'No customer matches the search.') : tx('Aún no hay clientes en el catálogo.', 'No customers in the catalog yet.')}
                  </Typography>
                )}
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
