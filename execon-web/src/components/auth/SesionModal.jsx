import { LockOutlined } from '@mui/icons-material';
import { Alert, Box, Button, CircularProgress, Dialog, DialogContent, Stack, TextField, Typography } from '@mui/material';
import { useEffect, useState } from 'react';

import { C } from '../centro/tokens';
import useTx from '../../hooks/useTx';
import { MIN_INACTIVIDAD, cerrarSesion, leerUsuario, sesionRenovada, sesionVencida, suscribirSesion } from '../../auth/sesion';

const BASE = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace(/\/+$/, '');

// Pop-up para volver a entrar sin salir de la página (todos los roles)
export default function SesionModal() {
  const tx = useTx();
  const [abierto, setAbierto] = useState(sesionVencida());
  const [contrasena, setContrasena] = useState('');
  const [error, setError] = useState('');
  const [cargando, setCargando] = useState(false);
  const usuario = leerUsuario();

  useEffect(() => suscribirSesion((v) => {
    setAbierto(v);
    if (v) {
      setContrasena('');
      setError('');
    }
  }), []);

  if (!abierto) return null;

  const continuar = async (e) => {
    e.preventDefault();
    if (!contrasena) return;
    setCargando(true);
    setError('');
    try {
      const res = await fetch(`${BASE}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ correo: String(usuario?.correo || '').trim().toLowerCase(), contrasena }),
      });
      const data = await res.json().catch(() => ({}));
      const token = data?.token || data?.data?.token;
      if (!res.ok || !token) throw new Error(data?.message || tx('Contraseña incorrecta.', 'Wrong password.'));
      const nuevo = data?.usuario || data?.data?.usuario;
      if (nuevo && usuario?.id && nuevo.id !== usuario.id) {
        // Otra cuenta: se empieza limpio
        localStorage.setItem('execon_token', token);
        localStorage.setItem('execon_usuario', JSON.stringify(nuevo));
        window.location.reload();
        return;
      }
      if (nuevo) localStorage.setItem('execon_usuario', JSON.stringify({ ...usuario, ...nuevo }));
      sesionRenovada(token);
    } catch (err) {
      setError(err.message || tx('No fue posible iniciar sesión.', 'Could not sign in.'));
    } finally {
      setCargando(false);
    }
  };

  return (
    <Dialog open maxWidth="xs" fullWidth disableEscapeKeyDown slotProps={{ backdrop: { sx: { backdropFilter: 'blur(3px)', bgcolor: 'rgba(0, 25, 45, 0.45)' } } }}>
      <DialogContent sx={{ p: 3 }}>
        <Box component="form" onSubmit={continuar}>
          <Stack spacing={2}>
            <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center' }}>
              <Box sx={{ width: 38, height: 38, borderRadius: '50%', bgcolor: '#E8EEF5', display: 'grid', placeItems: 'center' }}>
                <LockOutlined sx={{ fontSize: 20, color: C.navy }} />
              </Box>
              <Box>
                <Typography sx={{ fontWeight: 700, fontSize: '1rem', color: C.text }}>{tx('Tu sesión expiró', 'Your session expired')}</Typography>
                <Typography sx={{ fontSize: '0.78rem', color: C.muted }}>
                  {tx(`Por seguridad se cierra tras ${MIN_INACTIVIDAD} min sin actividad. Escribe tu contraseña para seguir donde estabas.`,
                    `For security it closes after ${MIN_INACTIVIDAD} min of inactivity. Enter your password to continue where you were.`)}
                </Typography>
              </Box>
            </Stack>
            <TextField size="small" label={tx('Correo', 'Email')} value={usuario?.correo || ''} disabled fullWidth />
            <TextField
              size="small" type="password" label={tx('Contraseña', 'Password')} value={contrasena} autoFocus fullWidth
              onChange={(e) => setContrasena(e.target.value)} autoComplete="current-password"
            />
            {error && <Alert severity="error" sx={{ py: 0, fontSize: '0.8rem' }}>{error}</Alert>}
            <Stack direction="row" spacing={1} sx={{ justifyContent: 'space-between', pt: 0.5 }}>
              <Button onClick={cerrarSesion} sx={{ textTransform: 'none', color: C.muted, fontWeight: 600 }}>{tx('Cerrar sesión', 'Sign out')}</Button>
              <Button type="submit" variant="contained" disableElevation disabled={cargando || !contrasena} sx={{ textTransform: 'none', fontWeight: 700, bgcolor: C.navy, '&:hover': { bgcolor: '#002642' } }}>
                {cargando ? <CircularProgress size={18} color="inherit" /> : tx('Continuar', 'Continue')}
              </Button>
            </Stack>
          </Stack>
        </Box>
      </DialogContent>
    </Dialog>
  );
}
