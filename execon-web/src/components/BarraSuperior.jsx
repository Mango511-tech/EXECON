// Barra superior del administrador: logo, buscador general, crear incidente, alertas y cuenta.
import { AddOutlined, LogoutOutlined, NotificationsNoneOutlined, SearchOutlined } from '@mui/icons-material';
import { Avatar, Badge, Box, Button, ClickAwayListener, IconButton, InputBase, Menu, MenuItem, Stack, Tooltip, Typography } from '@mui/material';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';

import api from '../api/client';
import useEnVivo from '../hooks/useEnVivo';
import useRelojLocal from '../hooks/useRelojLocal';
import useTx from '../hooks/useTx';
import { consultarIncidentes, ultimosIncidentes } from '../services/incidentesEnVivo';
import { calcularAlertas, safeText } from './centro/incidentesUtil';
import { C } from './centro/tokens';

const POR_GRUPO = 4;
const VIGENCIA_MS = 60 * 1000;
const limpiar = (v) => safeText(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const iconoSx = { color: '#D3E4EC', '&:hover': { bgcolor: 'rgba(255,255,255,.14)', color: '#FFFFFF' }, '&:focus-visible': { outline: '2px solid #8ADB65' } };

function useIncidentes() {
  const [carga, setCarga] = useState(ultimosIncidentes);
  const cargar = useCallback(() => consultarIncidentes().then(() => setCarga(ultimosIncidentes()), () => {}), []);
  useEffect(() => {
    if (Date.now() - ultimosIncidentes().hora > VIGENCIA_MS) cargar();
  }, [cargar]);
  useEnVivo(cargar, ['incidentes']);
  const datos = useRelojLocal(carga.datos, carga.hora);
  return useMemo(() => datos?.incidentes || [], [datos]);
}

function Buscador({ incidentes }) {
  const tx = useTx();
  const navigate = useNavigate();
  const [texto, setTexto] = useState('');
  const [abierto, setAbierto] = useState(false);
  const [indice, setIndice] = useState(0);
  const [catalogo, setCatalogo] = useState(null); // { ingenieros, clientes }: se pide al usar el buscador

  const alEnfocar = () => {
    setAbierto(true);
    if (catalogo) return;
    setCatalogo({ ingenieros: [], clientes: [] });
    const pedir = (ruta, clave) => api.get(ruta).then((res) => {
      const lista = res.data?.data;
      setCatalogo((c) => ({ ...c, [clave]: Array.isArray(lista) ? lista : [] }));
    }, () => {});
    pedir('/ingenieros', 'ingenieros');
    pedir('/clientes', 'clientes');
  };

  const opciones = useMemo(() => {
    const q = limpiar(texto);
    if (q.length < 2) return [];
    const tiene = (...campos) => campos.some((v) => limpiar(v).includes(q));
    const inc = incidentes.filter((i) => tiene(i.folio, i.task, i.resumen, i.sitio, i.cliente)).slice(0, POR_GRUPO)
      .map((i) => ({ id: `i${i.id}`, grupo: tx('Incidentes', 'Incidents'), titulo: i.folio, sub: [i.resumen || (i.task && `Task ${i.task}`), i.cliente].filter(Boolean).join(', '), ruta: '/distribucion-onsite', state: { incidente: i.id } }));
    const ing = (catalogo?.ingenieros || []).filter((u) => tiene(u.nombre)).slice(0, POR_GRUPO)
      .map((u) => ({ id: `u${u.id}`, grupo: tx('Ingenieros', 'Engineers'), titulo: u.nombre, ruta: '/dashboard', state: { ingeniero: u.id } }));
    const cli = (catalogo?.clientes || []).filter((c) => tiene(c.nombre)).slice(0, POR_GRUPO)
      .map((c) => ({ id: `c${c.id}`, grupo: tx('Clientes', 'Customers'), titulo: c.nombre, ruta: '/clientes', state: { clienteId: c.id } }));
    const t = texto.trim();
    return [...inc, ...ing, ...cli, {
      id: 'historial', grupo: tx('Historial', 'History'), titulo: tx(`Buscar «${t}» en todos los incidentes`, `Search “${t}” in all incidents`),
      ruta: '/distribucion-onsite?vista=historial', state: { historial: t },
    }];
  }, [texto, incidentes, catalogo, tx]);

  const activo = Math.min(indice, Math.max(0, opciones.length - 1));
  const visible = abierto && opciones.length > 0;
  const elegir = (o) => {
    setAbierto(false);
    setTexto('');
    navigate(o.ruta, { state: o.state });
  };
  const alTeclear = (e) => {
    if (e.key === 'Escape') { setAbierto(false); return; }
    if (!opciones.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setAbierto(true);
      setIndice((activo + (e.key === 'ArrowDown' ? 1 : opciones.length - 1)) % opciones.length);
    } else if (e.key === 'Enter' && visible) {
      e.preventDefault();
      elegir(opciones[activo]);
    }
  };

  return (
    <ClickAwayListener onClickAway={() => setAbierto(false)}>
      <Box sx={{ position: 'relative', flex: '0 1 420px', minWidth: 0 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, height: 34, px: 1.5, borderRadius: '6px', bgcolor: 'rgba(255,255,255,.14)', color: '#D3E4EC', '&:focus-within': { bgcolor: 'rgba(255,255,255,.22)', boxShadow: '0 0 0 2px #8ADB65' } }}>
          <SearchOutlined sx={{ fontSize: 18 }} />
          <InputBase
            value={texto} onFocus={alEnfocar} onKeyDown={alTeclear}
            onChange={(e) => { setTexto(e.target.value); setIndice(0); setAbierto(true); }}
            placeholder={tx('Buscar incidente, ingeniero o cliente', 'Search incident, engineer or customer')}
            inputProps={{
              role: 'combobox', 'aria-expanded': visible, 'aria-controls': 'buscador-opciones', 'aria-autocomplete': 'list',
              'aria-activedescendant': visible ? `op-${opciones[activo].id}` : undefined,
              'aria-label': tx('Buscar incidente, ingeniero o cliente', 'Search incident, engineer or customer'),
            }}
            sx={{ flex: 1, minWidth: 0, color: '#FFFFFF', fontSize: '0.8rem', '& input::placeholder': { color: '#D3E4EC', opacity: 1 } }}
          />
        </Box>
        {visible && (
          <Box id="buscador-opciones" role="listbox" sx={{ position: 'absolute', top: 40, left: 0, width: '100%', minWidth: 280, maxHeight: '70vh', overflow: 'auto', py: 0.75, bgcolor: '#FFFFFF', border: `1px solid ${C.border}`, borderRadius: '8px', boxShadow: '0 12px 32px rgba(0,50,75,.22)' }}>
            {opciones.map((o, i) => (
              <Box key={o.id}>
                {o.grupo !== opciones[i - 1]?.grupo && <Typography role="presentation" sx={{ px: 1.5, pt: 0.75, pb: 0.25, fontSize: '0.7rem', fontWeight: 600, color: C.muted }}>{o.grupo}</Typography>}
                <Box id={`op-${o.id}`} role="option" aria-selected={i === activo} onMouseEnter={() => setIndice(i)} onClick={() => elegir(o)}
                  sx={{ px: 1.5, py: 0.6, cursor: 'pointer', bgcolor: i === activo ? '#E1EEF4' : 'transparent' }}>
                  <Typography noWrap sx={{ fontSize: '0.8rem', fontWeight: 600, color: C.text }}>{o.titulo}</Typography>
                  {o.sub && <Typography noWrap sx={{ fontSize: '0.72rem', color: C.muted }}>{o.sub}</Typography>}
                </Box>
              </Box>
            ))}
          </Box>
        )}
      </Box>
    </ClickAwayListener>
  );
}

function Campana({ incidentes }) {
  const tx = useTx();
  const navigate = useNavigate();
  const [ancla, setAncla] = useState(null);
  const alertas = useMemo(() => calcularAlertas(incidentes, tx), [incidentes, tx]);
  const titulo = alertas.length ? tx(`Alertas: ${alertas.length}`, `Alerts: ${alertas.length}`) : tx('Sin alertas', 'No alerts');
  return (
    <>
      <Tooltip title={titulo}>
        <IconButton size="small" aria-label={titulo} aria-haspopup="menu" onClick={(e) => setAncla(e.currentTarget)} sx={iconoSx}>
          <Badge badgeContent={alertas.length} sx={{ '& .MuiBadge-badge': { bgcolor: '#C62828', color: '#FFFFFF', fontSize: '0.62rem', height: 16, minWidth: 16, px: 0.5 } }}>
            <NotificationsNoneOutlined sx={{ fontSize: 22 }} />
          </Badge>
        </IconButton>
      </Tooltip>
      <Menu anchorEl={ancla} open={Boolean(ancla)} onClose={() => setAncla(null)} slotProps={{ paper: { sx: { width: 340, maxHeight: 420, borderRadius: 2 } } }}>
        {alertas.length === 0 && <MenuItem onClick={() => setAncla(null)} sx={{ fontSize: '0.8rem', color: C.muted }}>{tx('No hay alertas en este momento.', 'There are no alerts right now.')}</MenuItem>}
        {alertas.map((a) => (
          <MenuItem key={a.key} onClick={() => { setAncla(null); navigate('/distribucion-onsite', { state: { incidente: Number(a.key.slice(1)) } }); }} sx={{ gap: 1.25, whiteSpace: 'normal', fontSize: '0.8rem' }}>
            <a.icon sx={{ fontSize: 18, color: a.color }} />{a.texto}
          </MenuItem>
        ))}
      </Menu>
    </>
  );
}

export default function BarraSuperior({ nombre, inicial, rol, onSalir, textoSalir }) {
  const tx = useTx();
  const navigate = useNavigate();
  const incidentes = useIncidentes();
  return (
    <Box component="header" sx={{ position: 'sticky', top: 0, zIndex: 1110, height: 52, flexShrink: 0, display: 'flex', alignItems: 'center', gap: { xs: 0.75, md: 1.75 }, pr: { xs: 0.5, md: 2 }, bgcolor: '#004E72', color: '#FFFFFF' }}>
      <Box component={NavLink} to="/dashboard" sx={{ width: { xs: 72, md: 235 }, flexShrink: 0, px: { xs: 0.75, md: 2.25 }, display: 'flex' }}>
        <Box component="img" src="/Execon_1.0.png" alt="EXECON Smart Solutions" sx={{ maxWidth: '100%', maxHeight: 38, objectFit: 'contain' }} />
      </Box>
      <Buscador incidentes={incidentes} />
      <Box sx={{ flex: 1 }} />
      <Button
        disableElevation variant="contained" onClick={() => navigate('/distribucion-onsite', { state: { crear: true } })} aria-label={tx('Crear incidente', 'Create incident')}
        sx={{ height: 34, minWidth: 0, px: { xs: 1, md: 1.75 }, flexShrink: 0, borderRadius: '6px', textTransform: 'none', whiteSpace: 'nowrap', fontSize: '0.8rem', fontWeight: 700, bgcolor: '#8ADB65', color: '#00324B', '&:hover': { bgcolor: '#A3E584' } }}
      >
        <AddOutlined sx={{ fontSize: 18 }} />
        <Box component="span" sx={{ display: { xs: 'none', md: 'inline' }, ml: 0.5 }}>{tx('Crear incidente', 'Create incident')}</Box>
      </Button>
      <Campana incidentes={incidentes} />
      <Stack direction="row" sx={{ alignItems: 'center', gap: { xs: 0, md: 1 }, flexShrink: 0 }}>
        <Avatar sx={{ display: { xs: 'none', md: 'flex' }, width: 32, height: 32, bgcolor: '#8ADB65', color: '#00324B', fontSize: '0.8rem', fontWeight: 700 }}>{inicial}</Avatar>
        <Box sx={{ display: { xs: 'none', lg: 'block' }, maxWidth: 170, minWidth: 0 }}>
          <Typography noWrap sx={{ fontSize: '0.78rem', fontWeight: 600, lineHeight: 1.25 }}>{nombre}</Typography>
          <Typography noWrap sx={{ fontSize: '0.68rem', lineHeight: 1.25, color: '#C3DBE6' }}>{rol}</Typography>
        </Box>
        <Tooltip title={textoSalir}>
          <IconButton size="small" onClick={onSalir} aria-label={textoSalir} sx={iconoSx}><LogoutOutlined sx={{ fontSize: 18 }} /></IconButton>
        </Tooltip>
      </Stack>
    </Box>
  );
}
