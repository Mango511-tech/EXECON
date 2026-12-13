// Gestión de usuarios (supervisor): cuentas, roles y quién está en jornada.
import { AddOutlined, CloseOutlined, DownloadOutlined, EditOutlined, ErrorOutlineOutlined } from '@mui/icons-material';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  IconButton,
  MenuItem,
  Snackbar,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { useCallback, useEffect, useMemo, useState } from 'react';

import api from '../api/client';
import { ESTATUS_ISM } from '../components/centro/incidentesUtil';
import { AVATAR_COLORES, C, cardSx } from '../components/centro/tokens';
import ThTabla from '../components/centro/ThTabla';
import { AccionesVista, Avatar, Barras, Buscador, Kpi, Segmentos, Titulo } from '../components/centro/ui';
import { usePreferences } from '../context/PreferencesContext';
import useEnVivo from '../hooks/useEnVivo';
import useTabla from '../hooks/useTabla';
import DashboardLayout from '../layouts/DashboardLayout';
import { REGLAS_CONTRASENA, errorContrasena } from '../services/contrasena';

/* ===================== Constantes ===================== */
// Los valores deben coincidir EXACTAMENTE con ROLES_PERMITIDOS del backend.
const ROLES = [
  { value: 'admin', label: 'Administrador', color: C.navy, bg: '#E3EAF0' },
  { value: 'supervisor', label: 'Supervisor', color: C.blue, bg: '#E8F1FB' },
  { value: 'distribuidor', label: 'Distribuidor', color: C.greenText, bg: '#E7F7EF' },
  { value: 'ISM/MESA', label: 'Mesa', color: C.purple, bg: '#EFECFA' },
  { value: 'ICM', label: 'ICM (campo)', color: C.orangeDark, bg: '#FDF3E3' },
];
const FILTROS = [
  ['todos', 'Todos', () => true],
  ['supervisores', 'Supervisores', (u) => ['admin', 'supervisor'].includes(u.rol)],
  ['distribuidores', 'Distribuidores', (u) => u.rol === 'distribuidor'],
  ['ism', 'Mesa', (u) => u.rol === 'ISM/MESA'],
  ['icm', 'ICM', (u) => u.rol === 'ICM'],
  ['inactivos', 'Inactivos', (u) => !u.activo],
];
const ORDEN_ESTATUS = ['mesa', 'campo', 'proyecto', 'comida', 'offline', 'sin_reportar', 'terminada', 'vacaciones'];

const thSx = { fontSize: '0.62rem', fontWeight: 700, letterSpacing: '0.05em', color: C.muted, textTransform: 'uppercase', whiteSpace: 'nowrap', textAlign: 'left', px: 1.25, py: 0.75, borderBottom: `1px solid ${C.border}`, bgcolor: C.soft, position: 'sticky', top: 0, zIndex: 1 };
const tdSx = { px: 1.25, py: 0.75, borderBottom: `1px solid ${C.track}`, fontSize: '0.8rem', color: C.text, verticalAlign: 'middle', whiteSpace: 'nowrap' };

/* ===================== Utilidades ===================== */
// Convierte variantes antiguas al valor canónico que acepta el backend.
function normalizarRol(rol) {
  const valor = String(rol || '').trim().toLowerCase();
  const equivalencias = {
    administrador: 'admin',
    supervisor_administrador: 'supervisor',
    'supervisor/administrador': 'supervisor',
    distribuidor_onsite: 'distribuidor',
    'distribuidor/onsite': 'distribuidor',
    ingeniero: 'ISM/MESA',
    ism: 'ISM/MESA',
    ismmesa: 'ISM/MESA',
    ism_mesa: 'ISM/MESA',
    'ism/mesa': 'ISM/MESA',
    icm: 'ICM',
  };
  return equivalencias[valor] || valor;
}

const rolDe = (rol) => ROLES.find((r) => r.value === rol) || { label: rol || 'Sin rol', color: C.muted, bg: C.track };
const sinAcentos = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
const mensajeError = (err, porDefecto) => err?.response?.data?.message || porDefecto;

const aUsuario = (u) => ({
  id: u.id,
  nombre: u.nombreCompleto || '',
  correo: u.correo || '',
  rol: normalizarRol(u.rol),
  activo: u.estatus !== 'INACTIVO',
  ultimoAcceso: u.ultimoAcceso || null,
  creadoEn: u.creadoEn || null,
});

function fechaHora(valor, locale) {
  const d = valor ? new Date(valor) : null;
  if (!d || Number.isNaN(d.getTime())) return 'Sin registro';
  return d.toLocaleString(locale, { timeZone: 'America/Monterrey', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/* ===================== Piezas ===================== */
const chipSx = { px: 1, py: 0.25, borderRadius: 999, fontSize: '0.7rem', fontWeight: 700 };

const ChipRol = ({ rol }) => {
  const r = rolDe(rol);
  return <Box component="span" sx={{ ...chipSx, bgcolor: r.bg, color: r.color }}>{r.label}</Box>;
};

const ChipCuenta = ({ activo }) => (
  <Box component="span" sx={{ ...chipSx, bgcolor: activo ? '#E7F7EF' : C.track, color: activo ? C.greenText : C.muted }}>
    {activo ? 'Activo' : 'Inactivo'}
  </Box>
);

function EstatusAhora({ estatus }) {
  const s = ESTATUS_ISM[estatus];
  if (!s) return <Box component="span" sx={{ color: C.faint }}>—</Box>;
  return (
    <Stack direction="row" spacing={0.8} sx={{ alignItems: 'center' }}>
      <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: s.color }} />
      <Typography sx={{ fontSize: '0.78rem', color: C.secondary }}>{s.label}</Typography>
    </Stack>
  );
}

// Dona en SVG, sin librerías de gráficas
function UsuariosPorRol({ usuarios }) {
  const filas = ROLES.map((r) => ({ ...r, n: usuarios.filter((u) => u.rol === r.value).length })).filter((r) => r.n > 0);
  const total = usuarios.length;
  const radio = 38;
  const circ = 2 * Math.PI * radio;
  const arcos = filas.map((r, i) => ({
    ...r,
    largo: (r.n / total) * circ,
    previo: (filas.slice(0, i).reduce((s, x) => s + x.n, 0) / total) * circ,
  }));
  return (
    <Box sx={{ ...cardSx, px: 2, py: 1.5, flexShrink: 0 }}>
      <Titulo>Usuarios por rol</Titulo>
      <Stack direction="row" spacing={2} sx={{ alignItems: 'center', mt: 1 }}>
        <Box sx={{ position: 'relative', width: 96, height: 96, flexShrink: 0 }}>
          <svg width="96" height="96" viewBox="0 0 96 96" aria-hidden="true">
            <circle cx="48" cy="48" r={radio} fill="none" stroke={C.track} strokeWidth="10" />
            {arcos.map((a) => (
              <circle key={a.value} cx="48" cy="48" r={radio} fill="none" stroke={a.color} strokeWidth="10"
                strokeDasharray={`${a.largo} ${circ - a.largo}`} strokeDashoffset={-a.previo} transform="rotate(-90 48 48)" />
            ))}
          </svg>
          <Box sx={{ position: 'absolute', inset: 0, display: 'grid', placeContent: 'center', textAlign: 'center' }}>
            <Typography sx={{ fontSize: '1.25rem', fontWeight: 800, color: C.text, lineHeight: 1 }}>{total}</Typography>
            <Typography sx={{ fontSize: '0.62rem', color: C.muted }}>usuarios</Typography>
          </Box>
        </Box>
        <Stack spacing={0.7} sx={{ minWidth: 0, flex: 1 }}>
          {filas.map((r) => (
            <Stack key={r.value} direction="row" spacing={0.8} sx={{ alignItems: 'center' }}>
              <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: r.color, flexShrink: 0 }} />
              <Typography noWrap sx={{ fontSize: '0.74rem', color: C.secondary, flex: 1 }}>{r.label}</Typography>
              <Typography sx={{ fontSize: '0.78rem', fontWeight: 700, color: C.text }}>{r.n}</Typography>
            </Stack>
          ))}
        </Stack>
      </Stack>
    </Box>
  );
}

function IsmAhora({ estatus }) {
  const valores = estatus ? Object.values(estatus) : [];
  const filas = ORDEN_ESTATUS.map((k) => [ESTATUS_ISM[k].label, valores.filter((v) => v === k).length, ESTATUS_ISM[k].color]);
  return (
    <Box sx={{ ...cardSx, px: 2, py: 1.5, flex: { lg: 1 }, minHeight: 0, overflow: 'auto' }}>
      <Titulo>Mesa ahora</Titulo>
      <Box sx={{ mt: 1.25 }}>
        {estatus
          ? <Barras filas={filas} anchoTexto={108} />
          : <Typography sx={{ fontSize: '0.78rem', color: C.muted }}>Sin datos de jornada por ahora.</Typography>}
      </Box>
    </Box>
  );
}

const ReglasContrasena = () => (
  <Box sx={{ ...cardSx, px: 2, py: 1.5, flexShrink: 0 }}>
    <Titulo>Reglas de contraseña</Titulo>
    <Box component="ul" sx={{ m: 0, mt: 0.75, pl: 2.25, fontSize: '0.76rem', color: C.secondary, lineHeight: 1.7 }}>
      <li>8 caracteres o más</li>
      <li>Una mayúscula y una minúscula</li>
      <li>Un número</li>
    </Box>
  </Box>
);

/* ===================== Alta y edición ===================== */
function FormularioUsuario({ usuario, locale, onClose, onGuardado, onEliminar }) {
  const [form, setForm] = useState({
    nombre: usuario?.nombre || '', correo: usuario?.correo || '', rol: usuario?.rol || 'ISM/MESA', activo: usuario?.activo ?? true, contrasena: '',
  });
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const cambiar = (campo) => (e) => { setForm((f) => ({ ...f, [campo]: e.target.value })); setError(''); };

  const guardar = async (e) => {
    e.preventDefault();
    const nombre = form.nombre.trim().replace(/\s+/g, ' ');
    const correo = form.correo.trim().toLowerCase();
    if (!nombre || !correo || (!usuario && !form.contrasena)) {
      setError(usuario ? 'Completa nombre y correo.' : 'Completa nombre, correo y contraseña.');
      return;
    }
    const regla = form.contrasena ? errorContrasena(form.contrasena) : null;
    if (regla) { setError(regla); return; }

    setGuardando(true);
    const cuerpo = { nombreCompleto: nombre, correo, rol: form.rol, ...(form.contrasena && { contrasena: form.contrasena }) };
    let id = usuario?.id;
    try {
      const res = usuario ? await api.put(`/usuarios/${id}`, cuerpo) : await api.post('/usuarios', cuerpo);
      id = id || res.data.data.id;
    } catch (err) {
      setGuardando(false);
      setError(mensajeError(err, 'No fue posible guardar el usuario.'));
      return;
    }
    // El estado de la cuenta se guarda aparte; una cuenta nueva nace activa
    if (form.activo !== (usuario?.activo ?? true)) {
      try {
        await api.patch(`/usuarios/${id}/estatus`, { activo: form.activo });
      } catch {
        onGuardado({ severity: 'warning', text: 'Los datos se guardaron, pero no fue posible cambiar el estado de la cuenta.' });
        return;
      }
    }
    onGuardado({ severity: 'success', text: usuario ? 'Cambios guardados.' : 'Usuario creado.' });
  };

  const campo = { fullWidth: true, size: 'small', disabled: guardando };
  return (
    <Dialog open onClose={guardando ? undefined : onClose} maxWidth="xs" fullWidth slotProps={{ paper: { sx: { borderRadius: 2.5 } } }}>
      <form onSubmit={guardar} autoComplete="off" noValidate>
        <DialogTitle sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontWeight: 800, fontSize: '1rem' }}>
          {usuario ? 'Editar usuario' : 'Nuevo usuario'}
          <IconButton size="small" onClick={onClose} disabled={guardando} aria-label="Cerrar"><CloseOutlined fontSize="small" /></IconButton>
        </DialogTitle>
        <DialogContent dividers sx={{ borderColor: C.border, display: 'flex', flexDirection: 'column', gap: 1.75 }}>
          {error && <Alert severity="error" sx={{ fontSize: '0.78rem' }}>{error}</Alert>}
          <TextField {...campo} autoFocus label="Nombre completo *" value={form.nombre} onChange={cambiar('nombre')} />
          <TextField {...campo} type="email" label="Correo *" value={form.correo} onChange={cambiar('correo')} />
          <TextField {...campo} select label="Rol *" value={form.rol} onChange={cambiar('rol')}>
            {ROLES.map((r) => <MenuItem key={r.value} value={r.value} sx={{ fontSize: '0.84rem' }}>{r.label}</MenuItem>)}
          </TextField>
          <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
            <Typography sx={{ fontSize: '0.82rem', fontWeight: 600, color: C.text }}>Cuenta</Typography>
            <Segmentos opciones={[[true, 'Activa'], [false, 'Inactiva']]} valor={form.activo} onChange={(activo) => setForm((f) => ({ ...f, activo }))} />
          </Stack>
          <TextField
            {...campo} type="password" label={usuario ? 'Nueva contraseña (opcional)' : 'Contraseña *'} value={form.contrasena} onChange={cambiar('contrasena')}
            helperText={REGLAS_CONTRASENA.es} slotProps={{ htmlInput: { autoComplete: 'new-password' } }}
          />
          {usuario && (
            <Typography sx={{ fontSize: '0.7rem', color: C.muted }}>
              Último acceso: {fechaHora(usuario.ultimoAcceso, locale)} · Alta: {fechaHora(usuario.creadoEn, locale)}
            </Typography>
          )}
        </DialogContent>
        <DialogActions sx={{ p: 2 }}>
          {usuario && <Button color="error" disabled={guardando} onClick={() => onEliminar(usuario)} sx={{ mr: 'auto', textTransform: 'none', fontWeight: 700 }}>Eliminar</Button>}
          <Button onClick={onClose} disabled={guardando} sx={{ textTransform: 'none', color: C.muted, fontWeight: 700 }}>Cancelar</Button>
          <Button type="submit" variant="contained" disableElevation disabled={guardando} sx={{ textTransform: 'none', fontWeight: 700, bgcolor: C.navy, borderRadius: 2, px: 3 }}>
            {guardando ? <CircularProgress size={18} color="inherit" /> : 'Guardar'}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}

function ConfirmarEliminar({ usuario, onClose, onEliminado }) {
  const [eliminando, setEliminando] = useState(false);
  const [error, setError] = useState('');
  const eliminar = async () => {
    setEliminando(true);
    try {
      await api.delete(`/usuarios/${usuario.id}`);
      onEliminado({ severity: 'success', text: `${usuario.nombre} se eliminó.` });
    } catch (err) {
      setEliminando(false);
      setError(mensajeError(err, 'No fue posible eliminar al usuario.'));
    }
  };
  return (
    <Dialog open onClose={eliminando ? undefined : onClose} maxWidth="xs" fullWidth slotProps={{ paper: { sx: { borderRadius: 2.5 } } }}>
      <DialogTitle sx={{ fontWeight: 800, color: C.red, fontSize: '1rem' }}>¿Eliminar usuario?</DialogTitle>
      <DialogContent>
        {error && <Alert severity="error" sx={{ mb: 1.5, fontSize: '0.78rem' }}>{error}</Alert>}
        <DialogContentText sx={{ fontSize: '0.86rem' }}>
          Se eliminará definitivamente la cuenta de <strong>{usuario.nombre}</strong> ({usuario.correo}). No se puede deshacer.
          Si solo quieres quitarle el acceso, ponla como Inactiva.
        </DialogContentText>
      </DialogContent>
      <DialogActions sx={{ p: 2 }}>
        <Button onClick={onClose} disabled={eliminando} sx={{ textTransform: 'none', color: C.muted, fontWeight: 700 }}>Cancelar</Button>
        <Button onClick={eliminar} variant="contained" disableElevation color="error" disabled={eliminando} sx={{ textTransform: 'none', fontWeight: 700, borderRadius: 2 }}>
          {eliminando ? 'Eliminando…' : 'Sí, eliminar'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/* ===================== Página ===================== */
export default function UserManagementPage() {
  const { preferences } = usePreferences();
  const locale = preferences?.idioma === 'en-US' ? 'en-US' : 'es-MX';
  const [usuarios, setUsuarios] = useState(null);
  const [estatus, setEstatus] = useState(null); // { idIsm: estatus de jornada } · null = sin datos
  const [error, setError] = useState('');
  const [filtro, setFiltro] = useState('todos');
  const [busqueda, setBusqueda] = useState('');
  const [formulario, setFormulario] = useState(null); // { usuario } · null = cerrado
  const [porEliminar, setPorEliminar] = useState(null);
  const [mensaje, setMensaje] = useState(null);

  const cargar = useCallback(() => {
    api.get('/usuarios').then(
      (res) => { setUsuarios((res.data?.data || []).map(aUsuario)); setError(''); },
      (err) => setError(mensajeError(err, 'No fue posible cargar los usuarios.')),
    );
    // Mismo estatus que la Vista general
    api.get('/centro/hoy').then(
      (res) => setEstatus(Object.fromEntries((res.data?.data?.ingenieros || []).map((i) => [i.id, i.estatus]))),
      () => setEstatus(null),
    );
  }, []);

  useEffect(() => { cargar(); }, [cargar]);
  useEnVivo(cargar, ['usuarios', 'jornada', 'planeacion']);

  const lista = useMemo(() => usuarios || [], [usuarios]);
  const conteo = useMemo(() => Object.fromEntries(FILTROS.map(([k, , fn]) => [k, lista.filter(fn).length])), [lista]);
  const activos = useMemo(() => Object.fromEntries(FILTROS.map(([k, , fn]) => [k, lista.filter((u) => u.activo && fn(u)).length])), [lista]);
  const visibles = useMemo(() => {
    const fn = FILTROS.find(([k]) => k === filtro)[2];
    const q = sinAcentos(busqueda);
    return lista.filter((u) => fn(u) && (!q || sinAcentos(`${u.nombre} ${u.correo}`).includes(q)));
  }, [lista, filtro, busqueda]);
  const columnas = useMemo(() => [
    { clave: 'nombre', titulo: 'Usuario', valor: (u) => u.nombre },
    { clave: 'correo', titulo: 'Correo', valor: (u) => u.correo },
    { clave: 'rol', titulo: 'Rol', valor: (u) => rolDe(u.rol).label },
    { clave: 'cuenta', titulo: 'Cuenta', valor: (u) => (u.activo ? 'Activo' : 'Inactivo') },
    { clave: 'ahora', titulo: 'Estatus ahora', valor: (u) => ESTATUS_ISM[estatus?.[u.id]]?.label },
    { clave: 'acciones', titulo: '' },
  ], [estatus]);
  const tabla = useTabla(visibles, columnas);

  const textoInactivos = (k) => {
    const n = conteo[k] - activos[k];
    return `${n} ${n === 1 ? 'inactivo' : 'inactivos'}`;
  };

  const exportar = async () => {
    const { descargarExcel } = await import('../utils/excel');
    descargarExcel(
      'usuarios.xlsx', 'Usuarios',
      ['Usuario', 'Correo', 'Rol', 'Cuenta', 'Estatus ahora', 'Último acceso'],
      tabla.visibles.map((u) => [u.nombre, u.correo, rolDe(u.rol).label, u.activo ? 'Activo' : 'Inactivo', ESTATUS_ISM[estatus?.[u.id]]?.label || '', fechaHora(u.ultimoAcceso, locale)]),
    );
  };

  const cerrarYRecargar = (m) => {
    setFormulario(null);
    setPorEliminar(null);
    setMensaje(m);
    cargar();
  };

  return (
    <DashboardLayout>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, height: { lg: 'calc(100vh - 32px)' }, minHeight: { lg: 620 } }}>
        {error && (
          <Alert severity="error" icon={<ErrorOutlineOutlined />} sx={{ borderRadius: 2, flexShrink: 0 }} action={<Button color="inherit" size="small" onClick={cargar}>Reintentar</Button>}>
            {error}
          </Alert>
        )}
        {!usuarios ? (
          !error && <Box sx={{ display: 'grid', placeItems: 'center', py: 10 }}><CircularProgress size={28} /></Box>
        ) : (
          <>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', md: 'repeat(3, minmax(0, 1fr))', lg: 'repeat(5, minmax(0, 1fr)) minmax(0, 1.1fr)' }, gap: 1.25, flexShrink: 0 }}>
              <Kpi label="Usuarios activos" value={activos.todos} extra={`/ ${lista.length}`} color={C.navy} foot="Pueden iniciar sesión" />
              <Kpi label="Mesa" value={activos.ism} color={C.purple} foot={textoInactivos('ism')} />
              <Kpi label="Supervisores" value={activos.supervisores} color={C.blue} foot="Incluye administradores" />
              <Kpi label="Distribuidores" value={activos.distribuidores} color={C.green} foot={textoInactivos('distribuidores')} />
              <Kpi label="Inactivos" value={conteo.inactivos} color={C.muted} foot="Sin acceso al sistema" />
              <AccionesVista
                principal="Nuevo usuario" icono={<AddOutlined sx={{ fontSize: 16 }} />} onPrincipal={() => setFormulario({ usuario: null })}
                exportar="Exportar Excel" iconoExportar={<DownloadOutlined sx={{ fontSize: 15 }} />} onExportar={exportar}
              />
            </Box>

            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1fr) 280px', xl: 'minmax(0, 1fr) 330px' }, gap: 1.5, flex: { lg: 1 }, minHeight: { lg: 0 } }}>
              <Box sx={{ ...cardSx, display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: { xs: 420, lg: 0 } }}>
                <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'center', px: 2, py: 1.25, flexWrap: 'wrap', rowGap: 1 }}>
                  <Titulo>Usuarios</Titulo>
                  <Box sx={{ flex: 1 }} />
                  <Segmentos valor={filtro} onChange={setFiltro} opciones={FILTROS.map(([k, t]) => [k, t, conteo[k]])} />
                  <Buscador valor={busqueda} onChange={setBusqueda} placeholder="Nombre o correo" ancho={150} />
                </Stack>
                <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
                  <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead>
                      <tr>
                        {columnas.map((c) => <ThTabla key={c.clave} col={c} tabla={tabla} sx={thSx}>{c.titulo}</ThTabla>)}
                      </tr>
                    </thead>
                    <tbody>
                      {tabla.visibles.map((u) => (
                        <Box component="tr" key={u.id} sx={{ '&:hover': { bgcolor: C.soft } }}>
                          <Box component="td" sx={tdSx}>
                            <Stack direction="row" spacing={1} sx={{ alignItems: 'center', opacity: u.activo ? 1 : 0.6 }}>
                              <Avatar nombre={u.nombre} color={AVATAR_COLORES[u.id % AVATAR_COLORES.length]} size={28} />
                              <Typography noWrap title={u.nombre} sx={{ fontSize: '0.8rem', fontWeight: 600, maxWidth: { xs: 170, xl: 280 } }}>{u.nombre}</Typography>
                            </Stack>
                          </Box>
                          <Box component="td" sx={{ ...tdSx, color: C.secondary, width: '100%', maxWidth: 0, minWidth: 110, overflow: 'hidden', textOverflow: 'ellipsis' }} title={u.correo}>{u.correo}</Box>
                          <Box component="td" sx={tdSx}><ChipRol rol={u.rol} /></Box>
                          <Box component="td" sx={tdSx}><ChipCuenta activo={u.activo} /></Box>
                          <Box component="td" sx={tdSx}><EstatusAhora estatus={['ISM/MESA', 'ICM'].includes(u.rol) && u.activo ? estatus?.[u.id] : null} /></Box>
                          <Box component="td" sx={{ ...tdSx, px: 0.75, textAlign: 'right' }}>
                            <IconButton size="small" title="Editar" onClick={() => setFormulario({ usuario: u })}><EditOutlined sx={{ fontSize: 16 }} /></IconButton>
                          </Box>
                        </Box>
                      ))}
                    </tbody>
                  </Box>
                  {tabla.visibles.length === 0 && (
                    <Typography sx={{ textAlign: 'center', py: 6, fontSize: '0.82rem', color: C.muted }}>Ningún usuario coincide con el filtro.</Typography>
                  )}
                </Box>
              </Box>

              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, minHeight: 0 }}>
                <UsuariosPorRol usuarios={lista} />
                <IsmAhora estatus={estatus} />
                <ReglasContrasena />
              </Box>
            </Box>
          </>
        )}
      </Box>

      {formulario && (
        <FormularioUsuario usuario={formulario.usuario} locale={locale} onClose={() => setFormulario(null)} onGuardado={cerrarYRecargar} onEliminar={setPorEliminar} />
      )}
      {porEliminar && <ConfirmarEliminar usuario={porEliminar} onClose={() => setPorEliminar(null)} onEliminado={cerrarYRecargar} />}
      <Snackbar open={Boolean(mensaje)} autoHideDuration={3500} onClose={() => setMensaje(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}>
        {mensaje ? <Alert severity={mensaje.severity} onClose={() => setMensaje(null)} sx={{ fontSize: '0.8rem' }}>{mensaje.text}</Alert> : <span />}
      </Snackbar>
    </DashboardLayout>
  );
}
