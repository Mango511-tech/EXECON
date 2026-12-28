import { Box, Button, CircularProgress, Dialog, Stack, TextField, Typography } from '@mui/material';
import { useEffect, useRef, useState } from 'react';

import { iniciales } from '../centro/tokens';
import useTx from '../../hooks/useTx';
import { cerrarSesion, leerUsuario, sesionRenovada, sesionVencida, suscribirSesion } from '../../auth/sesion';
import { AZUL, AZUL_OSCURO, ERROR, GRIS, MS_AVISO_ESPERA, VERDE, estiloCampo } from './estilosAcceso';

const BASE = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace(/\/+$/, '');

// El usuario y EXECON unidos por una línea de red cortada (SVG fijo, sin animación)
const ConexionCortada = ({ siglas }) => (
  <Box component="svg" aria-hidden viewBox="0 0 440 128" fill="none" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" sx={{ display: 'block', width: '100%', bgcolor: AZUL }}>
    <g stroke={VERDE}>
      <path d="M96 64H140L156 38H184" />
      <path d="M306 64H280L264 90H236" />
      <circle cx="190" cy="38" r="6" />
      <circle cx="230" cy="90" r="6" />
    </g>
    <path stroke="#6FA3BA" strokeDasharray="1 9" d="M197 48L223 80" />
    <circle cx="70" cy="64" r="26" fill="#FFFFFF" />
    <text x="70" y="70" textAnchor="middle" fill={AZUL} fontSize="17" fontWeight="600">{siglas}</text>
    <image href="/Execon_Logo_1.png" x="306" y="37" width="90" height="54" />
  </Box>
);

// Pop-up para volver a entrar sin salir de la página (todos los roles)
export default function SesionModal() {
  const tx = useTx();
  const [abierto, setAbierto] = useState(sesionVencida());
  const [contrasena, setContrasena] = useState('');
  const [ver, setVer] = useState(false);
  const [mayusculas, setMayusculas] = useState(false);
  const [error, setError] = useState(null); // { texto, enCampo }
  const [cargando, setCargando] = useState(false);
  const [esperaLarga, setEsperaLarga] = useState(false);
  const campoRef = useRef(null);
  const usuario = leerUsuario();

  useEffect(() => suscribirSesion((v) => {
    setAbierto(v);
    if (v) {
      setContrasena('');
      setVer(false);
      setMayusculas(false);
      setError(null);
    }
  }), []);

  useEffect(() => {
    if (!cargando) return undefined;
    const aviso = setTimeout(() => setEsperaLarga(true), MS_AVISO_ESPERA);
    return () => {
      clearTimeout(aviso);
      setEsperaLarga(false);
    };
  }, [cargando]);

  if (!abierto) return null;

  const revisarMayusculas = (e) => setMayusculas(Boolean(e.getModifierState?.('CapsLock')));

  const continuar = async (e) => {
    e.preventDefault();
    if (cargando) return;
    if (!contrasena) {
      setError({ enCampo: true, texto: tx('Escribe tu contraseña.', 'Enter your password.') });
      return;
    }
    setCargando(true);
    setError(null);
    try {
      let res;
      try {
        res = await fetch(`${BASE}/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ correo: String(usuario?.correo || '').trim().toLowerCase(), contrasena }),
        });
      } catch {
        throw new Error(tx('No hay conexión con el servidor. Revisa tu internet y vuelve a intentar.', 'Cannot reach the server. Check your internet and try again.'));
      }
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        setError({ enCampo: true, texto: tx('Contraseña incorrecta. Revisa y vuelve a intentar.', 'Wrong password. Check it and try again.') });
        campoRef.current?.focus();
        return;
      }
      const token = data?.token || data?.data?.token;
      if (!res.ok || !token) throw new Error(data?.message || tx('No fue posible iniciar sesión. Vuelve a intentar.', 'Could not sign in. Try again.'));
      const nuevo = data?.usuario || data?.data?.usuario;
      if (nuevo && usuario?.id && nuevo.id !== usuario.id) {
        // Otra cuenta: se empieza limpio
        sessionStorage.setItem('execon_token', token);
        sessionStorage.setItem('execon_usuario', JSON.stringify(nuevo));
        window.location.reload();
        return;
      }
      if (nuevo) sessionStorage.setItem('execon_usuario', JSON.stringify({ ...usuario, ...nuevo }));
      sesionRenovada(token);
    } catch (err) {
      setError({ enCampo: false, texto: err.message });
    } finally {
      setCargando(false);
    }
  };

  const nombre = usuario?.nombreCompleto || usuario?.correo || '';
  const indicacion = tx('Escribe tu contraseña para seguir donde estabas', 'Enter your password to pick up where you left off');

  return (
    <Dialog
      open
      aria-labelledby="sesion-titulo"
      slotProps={{
        // Fondo liso: el desenfoque pesa en equipos lentos
        backdrop: { sx: { bgcolor: 'rgba(0, 36, 54, 0.72)' } },
        paper: { sx: { width: 440, maxWidth: 'calc(100% - 32px)', m: 2, borderRadius: '10px', bgcolor: '#FFFFFF', backgroundImage: 'none' } },
      }}
    >
      <ConexionCortada siglas={iniciales(nombre)} />
      <Box component="form" onSubmit={continuar} noValidate sx={{ px: { xs: 3, sm: 5.5 }, pt: 3.75, pb: 3 }}>
        <Typography id="sesion-titulo" component="h2" sx={{ fontSize: '1.56rem', fontWeight: 700, letterSpacing: '-0.02em', lineHeight: 1.2, color: AZUL_OSCURO }}>
          {tx('Tu sesión expiró', 'Your session expired')}
        </Typography>
        <Typography sx={{ mt: 0.75, mb: 2.75, fontSize: '0.9rem', lineHeight: 1.5, color: GRIS, overflowWrap: 'anywhere' }}>
          {nombre ? `${indicacion}, ${nombre}.` : `${indicacion}.`}
        </Typography>

        {/* Para que el navegador sepa de qué cuenta es la contraseña */}
        <input type="text" name="correo" autoComplete="username" value={usuario?.correo || ''} readOnly hidden />

        <Typography component="label" htmlFor="sesion-contrasena" sx={{ display: 'block', fontSize: '0.875rem', fontWeight: 600, color: AZUL_OSCURO, mb: 0.9 }}>
          {tx('Contraseña', 'Password')}
        </Typography>
        <TextField
          id="sesion-contrasena"
          inputRef={campoRef}
          fullWidth
          autoFocus
          type={ver ? 'text' : 'password'}
          autoComplete="current-password"
          value={contrasena}
          onChange={(e) => {
            setContrasena(e.target.value);
            setError(null);
          }}
          onKeyDown={revisarMayusculas}
          onKeyUp={revisarMayusculas}
          onBlur={() => setMayusculas(false)}
          error={Boolean(error?.enCampo)}
          helperText={(error?.enCampo && error.texto) || (mayusculas && tx('Bloq Mayús está activado.', 'Caps Lock is on.'))}
          sx={estiloCampo}
          slotProps={{
            input: {
              endAdornment: (
                <Button
                  type="button"
                  size="small"
                  onClick={() => setVer((v) => !v)}
                  aria-label={ver ? tx('Ocultar contraseña', 'Hide password') : tx('Mostrar contraseña', 'Show password')}
                  sx={{ color: AZUL, fontWeight: 600, fontSize: '0.84rem', textTransform: 'none', flexShrink: 0 }}
                >
                  {ver ? tx('Ocultar', 'Hide') : tx('Mostrar', 'Show')}
                </Button>
              ),
            },
          }}
        />

        <Stack spacing={1} sx={{ mt: 2.75 }}>
          <Button
            type="submit"
            variant="contained"
            fullWidth
            disableElevation
            disabled={cargando}
            startIcon={cargando ? <CircularProgress size={18} sx={{ color: VERDE }} /> : null}
            sx={{
              height: 50,
              borderRadius: '6px',
              bgcolor: AZUL,
              color: '#FFFFFF',
              textTransform: 'none',
              fontWeight: 600,
              fontSize: '0.97rem',
              '&:hover': { bgcolor: AZUL_OSCURO },
              '&.Mui-disabled': { bgcolor: AZUL, color: '#FFFFFF' },
              '&.Mui-focusVisible': { boxShadow: `0 0 0 3px ${VERDE}` },
            }}
          >
            {cargando ? tx('Conectando con el servidor', 'Connecting to the server') : tx('Continuar', 'Continue')}
          </Button>
          <Box role="status" sx={{ fontSize: '0.875rem', lineHeight: 1.5 }}>
            {esperaLarga && <Box sx={{ color: GRIS }}>{tx('Si lleva un rato sin uso, puede tardar cerca de un minuto. No cierres la página.', 'After a while without use it can take about a minute. Do not close the page.')}</Box>}
            {error && !error.enCampo && <Box sx={{ color: ERROR }}>{error.texto}</Box>}
          </Box>
          <Button type="button" onClick={cerrarSesion} sx={{ alignSelf: 'center', color: AZUL, textTransform: 'none', fontWeight: 600, fontSize: '0.875rem' }}>
            {tx('Cerrar sesión', 'Sign out')}
          </Button>
        </Stack>
      </Box>
    </Dialog>
  );
}
