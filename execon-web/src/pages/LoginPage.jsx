import {
  Alert,
  Box,
  Button,
  Checkbox,
  CircularProgress,
  FormControlLabel,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../api/client';

const AZUL = '#004E72';
const AZUL_OSCURO = '#00324B';
const VERDE = '#8ADB65';
const GRIS = '#4A6472';
const ERROR = '#B3261E';

const CLAVE_CORREO = 'execon_correo_recordado';
// Render apaga el servidor tras un rato sin uso; pasado este tiempo se avisa de la espera
const MS_AVISO_ESPERA = 4000;

const estiloCampo = {
  '& .MuiInputBase-root': { bgcolor: '#FFFFFF', color: AZUL_OSCURO, borderRadius: '6px', height: 48, fontSize: '0.94rem' },
  '& .MuiInputBase-input::placeholder': { color: '#5B7482', opacity: 1 },
  '& input:-webkit-autofill': { WebkitBoxShadow: '0 0 0 100px #FFFFFF inset', WebkitTextFillColor: AZUL_OSCURO },
  '& fieldset': { borderColor: '#9DB6C2 !important', borderWidth: '1.5px !important' },
  '& .MuiInputBase-root:hover:not(.Mui-error) fieldset': { borderColor: `${AZUL} !important` },
  '& .Mui-focused:not(.Mui-error)': { boxShadow: `0 0 0 3px ${VERDE}66` },
  '& .Mui-focused:not(.Mui-error) fieldset': { borderColor: `${AZUL} !important` },
  '& .Mui-error fieldset': { borderColor: `${ERROR} !important` },
  '& .MuiFormHelperText-root': { mx: 0, mt: 1, fontSize: '0.85rem', color: GRIS },
  '& .MuiFormHelperText-root.Mui-error': { color: ERROR },
};

const Etiqueta = ({ htmlFor, children }) => (
  <Typography component="label" htmlFor={htmlFor} sx={{ display: 'block', fontSize: '0.875rem', fontWeight: 600, color: AZUL_OSCURO, mb: 0.9 }}>
    {children}
  </Typography>
);

// Red dibujada en SVG: sin fotos ni animación para no cargar equipos lentos
const PanelRed = () => (
  <Box aria-hidden sx={{ display: { xs: 'none', md: 'grid' }, placeItems: 'center', bgcolor: AZUL, overflow: 'hidden', position: 'relative' }}>
    <Box
      component="svg"
      viewBox="0 0 766 768"
      preserveAspectRatio="xMidYMid slice"
      fill="none"
      strokeWidth="3"
      strokeLinejoin="round"
      strokeLinecap="round"
      sx={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
    >
      <g stroke="#3C7F9D">
        <path d="M263 384H150L92 284H0" />
        <path d="M190 384L132 484H60" />
        <path d="M325 312L267 212H170L112 112V112" />
        <path d="M296 262H226L190 200" />
        <path d="M345 312L403 212V212L346 113H250L185 0" />
        <path d="M445 456L503 556H610L668 656" />
        <path d="M425 456L367 556L425 656H520L585 768" />
        <path d="M474 506H560L610 420" />
        <path d="M503 384H640L698 284H766" />
      </g>
      <g stroke={VERDE}>
        <path d="M440 312L498 212H590L648 112H766" />
        <path d="M325 456L267 556H160L102 656H0" />
      </g>
      <g fill={AZUL} stroke="#3C7F9D">
        <circle cx="60" cy="484" r="8" />
        <circle cx="112" cy="112" r="8" />
        <circle cx="190" cy="200" r="8" />
        <circle cx="250" cy="113" r="8" />
        <circle cx="668" cy="656" r="8" />
        <circle cx="610" cy="420" r="8" />
        <circle cx="425" cy="656" r="8" />
        <circle cx="698" cy="284" r="8" />
        <circle cx="92" cy="284" r="8" />
      </g>
      <g fill={VERDE} stroke={AZUL}>
        <circle cx="648" cy="112" r="10" />
        <circle cx="102" cy="656" r="10" />
      </g>
      <image href="/Execon_Logo_1.png" x="263" y="312" width="240" height="144" />
    </Box>
  </Box>
);

export default function LoginPage() {
  const navigate = useNavigate();

  const [correo, setCorreo] = useState(() => localStorage.getItem(CLAVE_CORREO) || '');
  const [recordar, setRecordar] = useState(() => Boolean(localStorage.getItem(CLAVE_CORREO)));
  const [contrasena, setContrasena] = useState('');
  const [verContrasena, setVerContrasena] = useState(false);
  const [mayusculas, setMayusculas] = useState(false);
  const [cargando, setCargando] = useState(false);
  const [esperaLarga, setEsperaLarga] = useState(false);
  const [errores, setErrores] = useState({});

  useEffect(() => {
    if (!cargando) return undefined;
    const aviso = setTimeout(() => setEsperaLarga(true), MS_AVISO_ESPERA);
    return () => {
      clearTimeout(aviso);
      setEsperaLarga(false);
    };
  }, [cargando]);

  const revisarMayusculas = (e) => setMayusculas(Boolean(e.getModifierState?.('CapsLock')));

  const handleSubmit = async (e) => {
    e.preventDefault();
    const faltan = {
      ...(!correo.trim() && { correo: 'Escribe tu correo.' }),
      ...(!contrasena.trim() && { contrasena: 'Escribe tu contraseña.' }),
    };
    setErrores(faltan);
    if (Object.keys(faltan).length) return;

    setCargando(true);

    try {
      const correoLimpio = correo.trim().toLowerCase();
      const res = await api.post('/auth/login', { correo: correoLimpio, contrasena });

      const token = res.data?.token || res.data?.data?.token;
      const usuario = res.data?.usuario || res.data?.data?.usuario || res.data?.user;

      if (!token) {
        throw new Error('Respuesta inválida del servidor: falta token.');
      }

      if (recordar) localStorage.setItem(CLAVE_CORREO, correoLimpio);
      else localStorage.removeItem(CLAVE_CORREO);

      sessionStorage.setItem('execon_token', token);
      sessionStorage.setItem('execon_usuario', JSON.stringify(usuario || {}));

      // "/" lleva a la vista general según el rol (RedireccionInicial en App.jsx)
      navigate('/', { replace: true });
    } catch (err) {
      if (err.response?.status === 401) {
        setErrores({ contrasena: 'Correo o contraseña incorrectos. Revisa y vuelve a intentar.' });
      } else if (err.request && !err.response) {
        setErrores({ general: 'No hay conexión con el servidor. Revisa tu internet y vuelve a intentar.' });
      } else {
        setErrores({ general: err.response?.data?.message || err.message || 'No fue posible iniciar sesión. Vuelve a intentar.' });
      }
    } finally {
      setCargando(false);
    }
  };

  return (
    <Box sx={{ minHeight: '100vh', display: 'grid', gridTemplateColumns: { xs: '1fr', md: '44fr 56fr' }, bgcolor: '#FFFFFF' }}>
      <Box
        component="main"
        sx={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 4, width: '100%', maxWidth: 520, mx: 'auto', px: { xs: 3, sm: 7 }, py: { xs: 4, md: 6 } }}
      >
        <Box component="img" src="/Execon_Logo.png" alt="EXECON Smart Solutions" sx={{ display: 'block', width: 292, maxWidth: '100%' }} />

        <Box component="form" onSubmit={handleSubmit} noValidate>
          <Typography component="h1" sx={{ fontSize: '1.875rem', fontWeight: 700, color: AZUL_OSCURO, letterSpacing: '-0.02em', lineHeight: 1.2, mb: 2.5 }}>
            Iniciar sesión
          </Typography>

          {errores.general && (
            <Alert severity="error" onClose={() => setErrores({})} sx={{ mb: 2.5 }}>
              {errores.general}
            </Alert>
          )}

          <Stack spacing={2.5}>
            <Box>
              <Etiqueta htmlFor="login-correo">Correo electrónico</Etiqueta>
              <TextField
                id="login-correo"
                fullWidth
                type="email"
                autoComplete="username"
                autoFocus={!correo}
                placeholder="usuario@execon.mx"
                value={correo}
                onChange={(e) => setCorreo(e.target.value)}
                disabled={cargando}
                error={Boolean(errores.correo)}
                helperText={errores.correo}
                sx={estiloCampo}
              />
            </Box>

            <Box>
              <Etiqueta htmlFor="login-contrasena">Contraseña</Etiqueta>
              <TextField
                id="login-contrasena"
                fullWidth
                type={verContrasena ? 'text' : 'password'}
                autoComplete="current-password"
                autoFocus={Boolean(correo)}
                value={contrasena}
                onChange={(e) => setContrasena(e.target.value)}
                onKeyDown={revisarMayusculas}
                onKeyUp={revisarMayusculas}
                onBlur={() => setMayusculas(false)}
                disabled={cargando}
                error={Boolean(errores.contrasena)}
                helperText={errores.contrasena || (mayusculas && 'Bloq Mayús está activado.')}
                sx={estiloCampo}
                slotProps={{
                  input: {
                    endAdornment: (
                      <Button
                        type="button"
                        size="small"
                        onClick={() => setVerContrasena((v) => !v)}
                        aria-label={verContrasena ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                        sx={{ color: AZUL, fontWeight: 600, fontSize: '0.84rem', textTransform: 'none', flexShrink: 0 }}
                      >
                        {verContrasena ? 'Ocultar' : 'Mostrar'}
                      </Button>
                    ),
                  },
                }}
              />
            </Box>

            <FormControlLabel
              control={
                <Checkbox
                  size="small"
                  checked={recordar}
                  onChange={(e) => setRecordar(e.target.checked)}
                  sx={{ color: '#5B7482', '&.Mui-checked': { color: AZUL } }}
                />
              }
              label="Recordar mi correo"
              sx={{ alignSelf: 'flex-start', ml: '-9px !important', '& .MuiFormControlLabel-label': { fontSize: '0.875rem', color: AZUL_OSCURO } }}
            />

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
              {cargando ? 'Conectando con el servidor' : 'Iniciar sesión'}
            </Button>
          </Stack>

          <Typography role="status" sx={{ mt: 1.25, minHeight: 42, fontSize: '0.875rem', lineHeight: 1.5, color: GRIS }}>
            {esperaLarga && 'Si lleva un rato sin uso, puede tardar cerca de un minuto. No cierres la página.'}
          </Typography>
        </Box>

        <Typography sx={{ fontSize: '0.875rem', lineHeight: 1.5, color: GRIS }}>
          ¿Olvidaste tu contraseña? Pide una nueva a tu supervisor.
        </Typography>
      </Box>

      <PanelRed />
    </Box>
  );
}
