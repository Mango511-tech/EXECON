// Piezas de incidentes compartidas por supervisor y distribuidor.
import { AddOutlined, CheckCircleOutlined, CloseOutlined } from '@mui/icons-material';
import {
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControl,
  IconButton,
  InputLabel,
  ListSubheader,
  Menu,
  MenuItem,
  Select,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import { useEffect, useState } from 'react';

import api from '../../api/client';
import { usePreferences } from '../../context/PreferencesContext';
import useTx from '../../hooks/useTx';
import { ESTATUS_INC, ESTATUS_ISM, demoraDe, getNombreUsuario, tituloTask, ubicacionDe } from './incidentesUtil';
import { C, MONO, cardSx, minutosTexto } from './tokens';
import { ChipPrioridad, Etiqueta, Titulo } from './ui';

const HORA_INICIO_GRAFICA = 6;
const HORA_FIN_GRAFICA = 22;

function Chip({ s }) {
  const tx = useTx();
  return (
    <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.6, px: 1, height: 21, borderRadius: 999, bgcolor: s.bg }}>
      <Box sx={{ width: 6, height: 6, borderRadius: '50%', bgcolor: s.color }} />
      <Typography sx={{ fontSize: '0.7rem', fontWeight: 600, color: s.color, whiteSpace: 'nowrap' }}>{tx(s.label, s.en)}</Typography>
    </Box>
  );
}

export const ChipEstatusInc = ({ estatus }) => <Chip s={ESTATUS_INC[estatus] || ESTATUS_INC.PENDIENTE} />;
export function Demora({ incidente }) {
  const tx = useTx();
  const d = demoraDe(incidente);
  if (!d) return <Typography component="span" sx={{ fontSize: '0.76rem', color: C.faint }}>—</Typography>;
  return (
    <Typography component="span" title={d.corriendo ? tx('Aún sin iniciar atención', 'Not started yet') : tx('De creado a inicio de atención', 'From created to work started')}
      sx={{ fontSize: '0.78rem', fontWeight: d.tarde ? 700 : 500, color: d.tarde ? C.red : C.text, fontStyle: d.corriendo ? 'italic' : 'normal' }}>
      {minutosTexto(d.min)}
    </Typography>
  );
}

export const ChipEstatusIsm = ({ estatus }) => <Chip s={ESTATUS_ISM[estatus] || ESTATUS_ISM.sin_reportar} />;

// Tarjeta de acciones: crear, una segunda acción opcional y la alerta principal.
// soloAcciones: solo los botones (vista del supervisor), sin la alerta.
// La actualización en vivo sigue funcionando por detrás sin mostrarse.
export function AccionesCard({ alertas, onCrear, textoCrear, accion, soloAcciones = false }) {
  // Sin onCrear ni accion solo se muestran las alertas
  const tx = useTx();
  const primera = alertas[0];
  const btnSx = { flex: 1, minWidth: 0, height: soloAcciones ? 34 : 30, px: 1, fontWeight: 600, fontSize: '0.74rem', whiteSpace: 'nowrap', '& .MuiButton-startIcon': { mr: 0.5 } };
  return (
    <Box sx={{ ...cardSx, px: 1.5, py: 1.25, minWidth: 0, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 1 }}>
      {(onCrear || accion) && <Stack direction={soloAcciones ? 'column' : 'row'} spacing={0.75}>
        {onCrear && <Button
          size="small" variant="contained" disableElevation onClick={onCrear}
          startIcon={<AddOutlined sx={{ fontSize: 16 }} />}
          sx={{ ...btnSx, ...(textoCrear && { flex: '1 0 auto', px: 0.75 }), bgcolor: C.navy, '&:hover': { bgcolor: C.navyDark } }}
        >
          {textoCrear || tx('Crear', 'Create')}
        </Button>}
        {accion && <Button
          size="small" variant="outlined" onClick={accion.onClick} disabled={accion.ocupado}
          startIcon={accion.ocupado ? <CircularProgress size={12} /> : <accion.icon sx={{ fontSize: 15 }} />}
          sx={{
            ...btnSx, borderColor: C.border, color: C.navy,
            // Con el texto largo de crear, el icono solo cabe en pantallas anchas
            ...(textoCrear && { flex: '1 0 auto', px: 0.75, '& .MuiButton-startIcon': { mr: 0.5, display: { lg: 'none', xl: 'inherit' } } }),
          }}
        >
          {accion.texto}
        </Button>}
      </Stack>}
      {!soloAcciones && <>
      <Tooltip
        placement="bottom-start"
        title={alertas.length > 1 ? <Box>{alertas.map((a) => <div key={a.key}>{a.texto}</div>)}</Box> : ''}
      >
        <Stack direction="row" spacing={0.6} sx={{ alignItems: 'center', px: 1, height: 26, borderRadius: 1.5, bgcolor: primera ? primera.bg : '#E9F9F1', minWidth: 0 }}>
          {primera ? <primera.icon sx={{ fontSize: 14, color: primera.color, flexShrink: 0 }} /> : <CheckCircleOutlined sx={{ fontSize: 14, color: C.greenText }} />}
          <Typography noWrap sx={{ fontSize: '0.7rem', fontWeight: 600, color: primera ? primera.color : C.greenText, flex: 1, minWidth: 0 }}>
            {primera ? primera.texto : tx('Sin alertas en este momento', 'No alerts right now')}
          </Typography>
          {alertas.length > 1 && (
            <Typography sx={{ fontSize: '0.66rem', fontWeight: 700, color: primera.color, flexShrink: 0 }}>+{alertas.length - 1}</Typography>
          )}
        </Stack>
      </Tooltip>
      </>}
    </Box>
  );
}

// Menú para elegir a quién asignar: primero los libres en mesa
// Disponibilidad de los ISM/MESA (motivo = por qué no se les puede asignar).
// Se consulta al abrir el menú o el formulario; el servidor vuelve a validar al guardar.
function useDisponibilidad(activo) {
  const [mapa, setMapa] = useState({});
  useEffect(() => {
    if (!activo) return undefined;
    let vigente = true;
    api.get('/incidentes/disponibilidad').then(
      (res) => {
        if (!vigente) return;
        setMapa(Object.fromEntries((res.data?.data || []).map((d) => [d.id, d])));
      },
      () => {},
    );
    return () => { vigente = false; };
  }, [activo]);
  return mapa;
}

const textoCarga = (d, tx) => (d?.abiertos ? tx(`${d.abiertos} actividad abierta`, `${d.abiertos} open task`) : '');

export function MenuAsignar({ anchor, onClose, libres, tecnicos = [], onElegir }) {
  const tx = useTx();
  const disp = useDisponibilidad(Boolean(anchor));
  const idsLibres = new Set(libres.map((l) => l.id));
  const motivo = (id) => disp[id]?.motivo || null;
  const otros = tecnicos
    .filter((t) => !idsLibres.has(t.id))
    .sort((a, b) => Number(Boolean(motivo(a.id))) - Number(Boolean(motivo(b.id))));
  return (
    <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={onClose} slotProps={{ paper: { sx: { maxHeight: 360, minWidth: 240 } } }}>
      <ListSubheader sx={{ lineHeight: '30px', fontSize: '0.68rem', fontWeight: 700, color: C.greenText }}>{tx('Libres en mesa', 'Free at desk')}</ListSubheader>
      {libres.length === 0 && <MenuItem disabled sx={{ fontSize: '0.78rem' }}>{tx('Nadie libre en mesa ahora', 'Nobody free at desk now')}</MenuItem>}
      {libres.map((l) => (
        <MenuItem key={`l${l.id}`} disabled={Boolean(motivo(l.id))} onClick={() => onElegir(l.id)} sx={{ fontSize: '0.8rem', gap: 1 }}>
          {l.nombre}
          <Typography component="span" sx={{ ml: 'auto', fontSize: '0.68rem', color: C.muted }}>
            {motivo(l.id) || minutosTexto(l.minutosEnMesa)}
          </Typography>
        </MenuItem>
      ))}
      {otros.length > 0 && <Divider />}
      {otros.length > 0 && <ListSubheader sx={{ lineHeight: '30px', fontSize: '0.68rem', fontWeight: 700 }}>{tx('Otros ISM/MESA', 'Other ISM/Desk')}</ListSubheader>}
      {otros.map((t) => (
        <MenuItem key={`t${t.id}`} disabled={Boolean(motivo(t.id))} onClick={() => onElegir(t.id)} sx={{ fontSize: '0.8rem', gap: 1.5 }}>
          {getNombreUsuario(t)}
          <Typography component="span" sx={{ ml: 'auto', fontSize: '0.68rem', color: motivo(t.id) ? C.redText : C.muted }}>
            {motivo(t.id) || textoCarga(disp[t.id], tx)}
          </Typography>
        </MenuItem>
      ))}
    </Menu>
  );
}

// Menú inverso: desde un ingeniero libre, elegir qué incidente pendiente tomar
export function MenuPendientes({ anchor, onClose, pendientes, onElegir }) {
  const tx = useTx();
  return (
    <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={onClose} slotProps={{ paper: { sx: { maxHeight: 360, minWidth: 280 } } }}>
      <ListSubheader sx={{ lineHeight: '30px', fontSize: '0.68rem', fontWeight: 700 }}>{tx('Asignar incidente pendiente', 'Assign pending incident')}</ListSubheader>
      {pendientes.length === 0 && <MenuItem disabled sx={{ fontSize: '0.78rem' }}>{tx('No hay incidentes pendientes', 'No pending incidents')}</MenuItem>}
      {pendientes.map((i) => (
        <MenuItem key={i.id} onClick={() => onElegir(i.id)} sx={{ fontSize: '0.8rem', gap: 1 }}>
          <Box component="span" sx={{ fontFamily: MONO, fontWeight: 700, color: C.blue, fontSize: '0.74rem' }}>{i.folio}</Box>
          <ChipPrioridad prioridad={i.prioridad} />
          <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 160 }}>{tituloTask(i.task, i.resumen)}</Box>
        </MenuItem>
      ))}
    </Menu>
  );
}

// escala: muestra el eje con la cantidad a la izquierda (enteros)
export function IncidentesPorHora({ porHora, titulo, escala = false }) {
  const tx = useTx();
  const horas = porHora.filter((h) => h.h >= HORA_INICIO_GRAFICA && h.h <= HORA_FIN_GRAFICA);
  const mayor = Math.max(1, ...horas.map((h) => Math.max(h.creados, h.finalizados)));
  // Con escala, el tope se redondea a un número que se divide parejo en marcas enteras
  const paso = escala ? (mayor <= 4 ? 1 : Math.ceil(mayor / 4)) : 1;
  const max = escala ? Math.ceil(mayor / paso) * paso : mayor;
  const marcas = escala ? Array.from({ length: max / paso + 1 }, (_, k) => max - k * paso) : [];
  const total = horas.reduce((a, h) => a + h.creados, 0);
  return (
    <Box sx={{ ...cardSx, px: 2, py: 1.5, flexShrink: 0 }}>
      <Stack direction="row" sx={{ alignItems: 'flex-start', justifyContent: 'space-between' }}>
        <Titulo sub={tx(`Hoy · ${total} creados`, `Today · ${total} created`)}>{titulo || tx('Incidentes por hora', 'Incidents per hour')}</Titulo>
        <Stack direction="row" spacing={1.25} sx={{ fontSize: '0.66rem', color: C.muted }}>
          <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}><Box sx={{ width: 8, height: 8, borderRadius: 0.5, bgcolor: C.blue }} />{tx('Creados', 'Created')}</Stack>
          <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}><Box sx={{ width: 8, height: 8, borderRadius: 0.5, bgcolor: C.brandGreen }} />{tx('Finalizados', 'Completed')}</Stack>
        </Stack>
      </Stack>
      <Box sx={{ display: 'flex', mt: 1.25 }}>
      {escala && (
        <Box sx={{ position: 'relative', width: 18, height: 78, mr: 0.5, flexShrink: 0 }}>
          {marcas.map((m) => (
            <Typography key={m} sx={{ position: 'absolute', right: 0, top: `${((max - m) / max) * 100}%`, transform: 'translateY(-50%)', fontSize: '0.56rem', color: C.faint, lineHeight: 1 }}>{m}</Typography>
          ))}
        </Box>
      )}
      <Box sx={{ position: 'relative', flex: 1, minWidth: 0, display: 'flex', alignItems: 'flex-end', gap: '3px', height: 96 }}>
        {escala && marcas.slice(0, -1).map((m) => (
          <Box key={m} sx={{ position: 'absolute', left: 0, right: 0, top: `${((max - m) / max) * 78}px`, borderTop: `1px dashed ${C.track}`, pointerEvents: 'none' }} />
        ))}
        {horas.map((h) => (
          <Tooltip key={h.h} title={`${String(h.h).padStart(2, '0')}:00 · ${h.creados} ${tx('creados', 'created')} · ${h.finalizados} ${tx('finalizados', 'completed')}`}>
            <Box sx={{ flex: 1, minWidth: 0, height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end' }}>
              <Box sx={{ display: 'flex', alignItems: 'flex-end', gap: '1px', height: 78 }}>
                <Box sx={{ flex: 1, height: `${(h.creados / max) * 100}%`, minHeight: h.creados ? 2 : 0, bgcolor: C.blue, borderRadius: '2px 2px 0 0' }} />
                <Box sx={{ flex: 1, height: `${(h.finalizados / max) * 100}%`, minHeight: h.finalizados ? 2 : 0, bgcolor: C.brandGreen, borderRadius: '2px 2px 0 0' }} />
              </Box>
              <Box sx={{ borderTop: `1px solid ${h.futura ? C.track : C.border}`, mt: '1px' }} />
              <Typography sx={{ fontSize: '0.56rem', color: C.faint, display: 'flex', justifyContent: 'center', whiteSpace: 'nowrap', mt: 0.25 }}>
                {h.h % 2 === 0 ? `${String(h.h).padStart(2, '0')}h` : ' '}
              </Typography>
            </Box>
          </Tooltip>
        ))}
      </Box>
      </Box>
    </Box>
  );
}

/* ===================== Pop-ups ===================== */
const papelSx = { paper: { sx: { borderRadius: 2.5, p: 1 } } };
const tituloSx = { display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontWeight: 800, fontSize: '1.05rem', color: C.text };
const botonSx = { bgcolor: C.navy, borderRadius: 2, textTransform: 'none', fontWeight: 700, '&:hover': { bgcolor: C.navyDark } };
const campoSx = { '& .MuiOutlinedInput-root': { borderRadius: 2 } };

// Línea de tiempo de solo lectura con las horas guardadas en la BD
export function LineaTiempo({ incidente }) {
  const tx = useTx();
  const { preferences } = usePreferences();
  const formato = new Intl.DateTimeFormat(preferences?.idioma === 'en-US' ? 'en-US' : 'es-MX', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const pasos = [
    [tx('Creado', 'Created'), incidente.creado],
    [tx('Inicio de atención', 'Work started'), incidente.atencion],
    [tx('Finalizado', 'Completed'), incidente.finalizado],
  ];
  return (
    <Box>
      <Etiqueta>{tx('Línea de tiempo', 'Timeline')}</Etiqueta>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', mt: 1.1 }}>
        {pasos.map(([l, f]) => (
          <Box key={l} sx={{ borderTop: `2px solid ${f ? C.blue : C.border}`, pt: 0.75, position: 'relative' }}>
            <Box sx={{ position: 'absolute', top: -5, left: 0, width: 8, height: 8, borderRadius: '50%', bgcolor: f ? C.blue : C.border }} />
            <Typography sx={{ fontSize: '0.74rem', fontWeight: 600, color: f ? C.text : C.muted }}>{l}</Typography>
            <Typography sx={{ fontSize: '0.74rem', color: C.muted }}>{f ? formato.format(new Date(f)) : '—'}</Typography>
          </Box>
        ))}
      </Box>
    </Box>
  );
}

export function DetalleIncidente({ incidente, onClose, onEditar }) {
  const tx = useTx();
  const i = incidente;
  const dato = (l, v) => (
    <Box>
      <Etiqueta>{l}</Etiqueta>
      <Typography sx={{ fontSize: '0.85rem', color: C.text, mt: 0.3 }}>{v}</Typography>
    </Box>
  );
  return (
    <Dialog open={Boolean(i)} onClose={onClose} maxWidth="sm" fullWidth slotProps={papelSx}>
      <DialogTitle sx={tituloSx}>
        {tx('Detalle del incidente', 'Incident details')}
        <IconButton size="small" onClick={onClose} aria-label={tx('Cerrar', 'Close')}><CloseOutlined fontSize="small" /></IconButton>
      </DialogTitle>
      {i && (
        <DialogContent dividers sx={{ borderColor: C.border }}>
          <Stack spacing={2}>
            <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
              <Typography sx={{ fontFamily: MONO, fontSize: '1.1rem', fontWeight: 800, color: C.blue }}>{i.folio}</Typography>
              <ChipPrioridad prioridad={i.prioridad} />
              <ChipEstatusInc estatus={i.estatus} />
            </Stack>
            {dato('Task', i.task ? <Box component="span" sx={{ fontFamily: MONO }}>{i.task}</Box> : '—')}
            <Box>
              <Etiqueta>{tx('Resumen', 'Summary')}</Etiqueta>
              <Typography sx={{ fontSize: '0.92rem', fontWeight: 700, color: C.text }}>{i.resumen || '—'}</Typography>
            </Box>
            {/* Los incidentes sin descripción propia guardan ahí una copia del resumen */}
            {i.descripcion && i.descripcion !== i.resumen && (
              <Box>
                <Etiqueta>{tx('Descripción', 'Description')}</Etiqueta>
                <Typography sx={{ fontSize: '0.85rem', color: C.secondary, mt: 0.3 }}>{i.descripcion}</Typography>
              </Box>
            )}
            <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 2 }}>
              {dato(tx('Ubicación', 'Location'), ubicacionDe(i, tx))}
              {dato(tx('Cliente', 'Customer'), i.cliente || '—')}
              {dato(tx('Ingeniero asignado', 'Assigned engineer'), i.ingeniero || tx('Sin asignar', 'Unassigned'))}
              {dato(tx('Mesa de apoyo', 'Desk support'), i.mesaApoyo ? `${i.mesaApoyo}${i.mesaApoyoEstatus ? ` · ${i.mesaApoyoEstatus}` : ''}` : '—')}
              {dato(tx('Distribuidor de apoyo', 'Support distributor'), i.distribuidorApoyo || '—')}
              {i.causeCode && dato('Cause code', i.causeCode)}
              {i.minutosAbierto != null && dato(tx('Tiempo abierto', 'Time open'), minutosTexto(i.minutosAbierto))}
              {i.minutosAtencion != null && dato(tx('En atención', 'In progress'), minutosTexto(i.minutosAtencion))}
            </Box>
            <LineaTiempo incidente={i} />
          </Stack>
        </DialogContent>
      )}
      <DialogActions sx={{ p: 2 }}>
        <Button onClick={() => onEditar(i)} sx={{ textTransform: 'none', color: C.navy, fontWeight: 700 }}>{tx('Editar', 'Edit')}</Button>
        <Button onClick={onClose} variant="contained" disableElevation sx={botonSx}>{tx('Cerrar', 'Close')}</Button>
      </DialogActions>
    </Dialog>
  );
}

/*
  Crear (incidente = null) o editar. Montar solo mientras está abierto.
  Mismas opciones para supervisor y distribuidor.
*/
// Opciones de técnico: los no disponibles salen deshabilitados con el motivo
// (el que ya tenía el incidente se conserva aunque hoy no esté disponible).
function tecnicosConMotivo(lista, idActual, nombreActual, disp, tx) {
  const todos = idActual && !lista.some((p) => p.id === idActual) ? [{ id: idActual, nombre: nombreActual || `ID ${idActual}` }, ...lista] : lista;
  return [...todos]
    .sort((a, b) => Number(Boolean(disp[a.id]?.motivo)) - Number(Boolean(disp[b.id]?.motivo)))
    .map((p) => {
      const motivo = p.id === idActual ? null : disp[p.id]?.motivo;
      return (
        <MenuItem key={p.id} value={p.id} disabled={Boolean(motivo)} sx={{ gap: 1.5 }}>
          {getNombreUsuario(p)}
          {disp[p.id]?.tipo === 'ICM' && <Box component="span" sx={{ px: 0.6, borderRadius: 1, bgcolor: '#FDF3E3', color: C.orangeDark, fontSize: '0.62rem', fontWeight: 700 }}>ICM</Box>}
          <Typography component="span" sx={{ ml: 'auto', fontSize: '0.7rem', color: motivo ? C.redText : C.muted }}>
            {motivo || textoCarga(disp[p.id], tx)}
          </Typography>
        </MenuItem>
      );
    });
}

export function FormularioIncidente({ incidente, tecnicos, onClose, onGuardado, onMensaje }) {
  const tx = useTx();
  const [original] = useState(() => ({
    folio: incidente?.folio || '',
    task: incidente?.task || '',
    resumen: incidente?.resumen || '',
    ubicacion: incidente?.sitio || '',
    cliente: incidente?.cliente || '',
    prioridad: incidente?.prioridad || 'P3',
    tecnicoId: incidente?.idIsm || '',
    apoyoId: incidente?.idDistribuidorApoyo || '',
    mesaId: incidente?.idMesaApoyo || '',
    estatus: incidente?.estatus || 'PENDIENTE',
  }));
  const [form, setForm] = useState(original);
  const [apoyos, setApoyos] = useState({ disponible: null, lista: [] });
  const [mesas, setMesas] = useState({ disponible: null, lista: [] });
  const [clientes, setClientes] = useState(null); // null = sin catálogo (texto libre)
  const [guardando, setGuardando] = useState(false);
  const disp = useDisponibilidad(true);

  useEffect(() => {
    let vigente = true;
    api.get('/clientes?activos=1').then(
      (res) => { if (vigente && res.data.disponible) setClientes((res.data.data || []).map((c) => c.nombre)); },
      () => {},
    );
    api.get('/incidentes/distribuidores').then(
      (res) => { if (vigente) setApoyos({ disponible: res.data.disponible, lista: res.data.data || [] }); },
      () => {},
    );
    api.get('/incidentes/mesa').then(
      (res) => { if (vigente) setMesas({ disponible: res.data.disponible, lista: res.data.data || [] }); },
      () => {},
    );
    return () => { vigente = false; };
  }, []);

  const cambiar = (campo) => (e) => setForm((f) => ({ ...f, [campo]: e.target.value }));
  // Números de Ivanti: solo dígitos
  const cambiarNumero = (campo) => (e) => setForm((f) => ({ ...f, [campo]: e.target.value.replace(/\D/g, '').slice(0, 30) }));
  const cambiarTecnico = (e) => {
    const tecnicoId = e.target.value;
    setForm((f) => ({
      ...f,
      tecnicoId,
      // Asignar o cambiar de técnico deja el incidente Pendiente hasta que el ISM lo acepte
      ...(f.estatus !== 'FINALIZADO' && { estatus: tecnicoId && tecnicoId === original.tecnicoId ? original.estatus : 'PENDIENTE' }),
    }));
  };

  const guardar = async (e) => {
    e.preventDefault();
    const cambioFolio = !incidente || form.folio !== original.folio;
    if (!form.folio.trim() || (cambioFolio && !/^\d+$/.test(form.folio.trim()))) {
      onMensaje({ tipo: 'warning', texto: tx('El número de incidente es obligatorio y solo acepta números.', 'The incident number is required and must be numeric.') });
      return;
    }
    if (!incidente && !form.task.trim()) {
      onMensaje({ tipo: 'warning', texto: tx('El número de task es obligatorio.', 'The task number is required.') });
      return;
    }
    // Al editar solo se manda lo que cambió
    const cambio = (campo) => !incidente || form[campo] !== original[campo];
    const cuerpo = {};
    if (cambio('folio')) cuerpo.folio = form.folio.trim();
    if (cambio('task')) cuerpo.task = form.task.trim();
    if (cambio('resumen') && (form.resumen.trim() || incidente)) cuerpo.resumen = form.resumen.trim();
    if (cambio('ubicacion')) cuerpo.nombreSitio = form.ubicacion.trim();
    if (cambio('cliente')) cuerpo.compania = form.cliente.trim();
    if (cambio('prioridad')) cuerpo.prioridad = form.prioridad;
    if (cambio('tecnicoId')) cuerpo.idIsmAsignado = form.tecnicoId || null;
    if (cambio('estatus') || cambio('tecnicoId')) cuerpo.estatus = form.estatus;
    if (apoyos.disponible && cambio('apoyoId')) cuerpo.idDistribuidorApoyo = form.apoyoId || null;
    if (mesas.disponible && cambio('mesaId')) cuerpo.idMesaApoyo = form.mesaId || null;

    if (incidente && Object.keys(cuerpo).length === 0) {
      onClose();
      return;
    }
    setGuardando(true);
    try {
      if (incidente) await api.put(`/incidentes/${incidente.id}`, cuerpo);
      else await api.post('/incidentes', cuerpo);
      onMensaje({
        tipo: 'success',
        texto: incidente ? tx('Incidente actualizado correctamente.', 'Incident updated.') : tx('Incidente registrado correctamente.', 'Incident created.'),
      });
      onGuardado();
      onClose();
    } catch (err) {
      setGuardando(false);
      onMensaje({ tipo: 'error', texto: err.response?.data?.message || tx('Ocurrió un error al guardar el incidente.', 'Could not save the incident.') });
    }
  };

  const texto = (campo, label, extra) => (
    <TextField fullWidth size="small" label={label} value={form[campo]} onChange={cambiar(campo)} sx={campoSx} {...extra} />
  );
  const selector = (campo, label, opciones, extra) => (
    <FormControl fullWidth size="small" disabled={extra?.disabled}>
      <InputLabel id={`inc-${campo}`}>{label}</InputLabel>
      <Select labelId={`inc-${campo}`} label={label} value={form[campo]} onChange={extra?.onChange || cambiar(campo)} renderValue={extra?.renderValue} sx={{ borderRadius: 2 }}>
        {opciones}
      </Select>
    </FormControl>
  );
  // Si la persona guardada ya no está en la lista, se conserva como opción
  const personas = (lista, id, nombre) => (
    id && !lista.some((p) => p.id === id) ? [{ id, nombre: nombre || `ID ${id}` }, ...lista] : lista
  ).map((p) => <MenuItem key={p.id} value={p.id}>{getNombreUsuario(p)}</MenuItem>);

  return (
    <Dialog open onClose={onClose} maxWidth="sm" fullWidth slotProps={papelSx}>
      <form onSubmit={guardar}>
        <DialogTitle sx={tituloSx}>
          {incidente ? tx('Editar incidente', 'Edit incident') : tx('Nuevo incidente', 'New incident')}
          <IconButton size="small" onClick={onClose} aria-label={tx('Cerrar', 'Close')}><CloseOutlined fontSize="small" /></IconButton>
        </DialogTitle>
        <DialogContent dividers sx={{ borderColor: C.border }}>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <Stack direction="row" spacing={2}>
              {texto('folio', tx('Incidente *', 'Incident *'), {
                onChange: cambiarNumero('folio'), placeholder: '123456',
                helperText: incidente && !/^\d*$/.test(original.folio) && form.folio === original.folio ? tx('Folio anterior, se conserva', 'Previous ticket, kept') : undefined,
                slotProps: { htmlInput: { inputMode: 'numeric' }, input: { sx: { fontFamily: MONO } } },
              })}
              {texto('task', incidente ? 'Task' : 'Task *', {
                onChange: cambiarNumero('task'), placeholder: '123456',
                slotProps: { htmlInput: { inputMode: 'numeric' }, input: { sx: { fontFamily: MONO } } },
              })}
            </Stack>
            {texto('resumen', tx('Resumen (opcional)', 'Summary (optional)'))}
            <Stack direction="row" spacing={2}>
              {selector('prioridad', tx('Prioridad', 'Priority'), ['P1', 'P2', 'P3', 'P4', 'P5'].map((p) => <MenuItem key={p} value={p}>{p}</MenuItem>))}
              {clientes
                ? selector('cliente', tx('Cliente', 'Customer'), [
                  <MenuItem key="ninguno" value=""><em>{tx('Sin cliente', 'No customer')}</em></MenuItem>,
                  // El cliente guardado se conserva aunque no esté (o ya no esté activo) en el catálogo
                  ...(original.cliente && !clientes.includes(original.cliente) ? [original.cliente] : []),
                  ...clientes,
                ].map((c) => (typeof c === 'string' ? <MenuItem key={c} value={c}>{c}</MenuItem> : c)))
                : texto('cliente', tx('Cliente', 'Customer'))}
            </Stack>
            {texto('ubicacion', tx('Sitio / ubicación', 'Site / location'))}
            {selector('tecnicoId', tx('Ingeniero asignado (ICM o Mesa)', 'Assigned engineer (field or desk)'), [
              <MenuItem key="ninguno" value="" disabled={form.estatus === 'FINALIZADO' && Boolean(original.tecnicoId)}><em>{tx('Sin asignar', 'Unassigned')}</em></MenuItem>,
              ...tecnicosConMotivo(tecnicos, original.tecnicoId, incidente?.ingeniero, form.estatus === 'FINALIZADO' ? {} : disp, tx),
            ], {
              onChange: cambiarTecnico,
              renderValue: (v) => (v ? getNombreUsuario(tecnicos.find((t) => t.id === v)) || incidente?.ingeniero || `ID ${v}` : <em>{tx('Sin asignar', 'Unassigned')}</em>),
            })}
            <Box>
              {selector('mesaId', tx('Mesa de apoyo (opcional)', 'Desk support (optional)'), [
                <MenuItem key="ninguno" value=""><em>{tx('Ninguno', 'None')}</em></MenuItem>,
                ...personas(mesas.lista.filter((m) => m.id !== form.tecnicoId), original.mesaId, incidente?.mesaApoyo),
              ], { disabled: !mesas.disponible })}
              {mesas.disponible === false && (
                <Typography sx={{ mt: 0.5, fontSize: '0.7rem', color: C.muted }}>
                  {tx('Disponible al correr la migración 010 en la base de datos.', 'Available once database migration 010 is applied.')}
                </Typography>
              )}
            </Box>
            <Box>
              {selector('apoyoId', tx('Distribuidor de apoyo (opcional)', 'Support distributor (optional)'), [
                <MenuItem key="ninguno" value=""><em>{tx('Ninguno', 'None')}</em></MenuItem>,
                ...personas(apoyos.lista, original.apoyoId, incidente?.distribuidorApoyo),
              ], { disabled: !apoyos.disponible })}
              {apoyos.disponible === false && (
                <Typography sx={{ mt: 0.5, fontSize: '0.7rem', color: C.muted }}>
                  {tx('Disponible al correr la migración 005 en la base de datos.', 'Available once database migration 005 is applied.')}
                </Typography>
              )}
            </Box>
            {incidente && selector('estatus', tx('Estatus', 'Status'), Object.keys(ESTATUS_INC).map((k) => (
              <MenuItem key={k} value={k}>{tx(ESTATUS_INC[k].label, ESTATUS_INC[k].en)}</MenuItem>
            )))}
          </Stack>
        </DialogContent>
        <DialogActions sx={{ p: 2 }}>
          <Button onClick={onClose} sx={{ textTransform: 'none', color: C.muted, fontWeight: 700 }}>{tx('Cancelar', 'Cancel')}</Button>
          <Button type="submit" variant="contained" disableElevation disabled={guardando} sx={botonSx}>
            {guardando ? <CircularProgress size={18} color="inherit" /> : tx('Guardar', 'Save')}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
