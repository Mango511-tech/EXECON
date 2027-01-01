import { Box, Switch, Typography } from '@mui/material';
import { useCallback, useEffect, useState } from 'react';

import api from '../../api/client';
import useEnVivo from '../../hooks/useEnVivo';
import useTx from '../../hooks/useTx';
import { C } from './tokens';

// Interruptor del reparto automático (asigna ICM y Mesa de apoyo) y lo que está en espera.
// No se muestra mientras falte la migración 011.
export default function RepartoAutomatico({ onMensaje }) {
  const tx = useTx();
  const [estado, setEstado] = useState(null);
  const [guardando, setGuardando] = useState(false);

  const cargar = useCallback(() => (
    api.get('/incidentes/reparto').then((res) => setEstado(res.data), () => {})
  ), []);
  useEffect(() => { cargar(); }, [cargar]);
  useEnVivo(cargar);

  if (!estado?.disponible) return null;

  const cambiar = async (e) => {
    const activo = e.target.checked;
    setGuardando(true);
    try {
      const res = await api.put('/incidentes/reparto', { activo });
      setEstado(res.data);
      onMensaje({
        tipo: 'success',
        texto: activo
          ? tx('Reparto automático activo para los incidentes nuevos.', 'Automatic assignment is on for new incidents.')
          : tx('Reparto automático apagado.', 'Automatic assignment is off.'),
      });
    } catch (err) {
      onMensaje({ tipo: 'error', texto: err.response?.data?.message || tx('No fue posible cambiar el reparto automático.', 'Could not change automatic assignment.') });
    } finally {
      setGuardando(false);
    }
  };

  const espera = [
    estado.sinIcm > 0 && tx(`${estado.sinIcm} en espera de ICM`, `${estado.sinIcm} waiting for ICM`),
    estado.sinMesa > 0 && tx(`${estado.sinMesa} sin Mesa de apoyo`, `${estado.sinMesa} without desk support`),
  ].filter(Boolean).join(' · ');

  return (
    <Box sx={{ ml: 'auto', display: 'flex', alignItems: 'center', gap: 1, pb: 0.25 }}>
      {estado.activo && espera && (
        <Typography role="status" sx={{ fontSize: '0.74rem', fontWeight: 700, color: C.redText }}>{espera}</Typography>
      )}
      <Typography component="label" htmlFor="reparto-automatico" sx={{ fontSize: '0.78rem', fontWeight: 600, color: C.navy, cursor: 'pointer' }}>
        {tx('Reparto automático', 'Automatic assignment')}
      </Typography>
      <Switch id="reparto-automatico" size="small" checked={estado.activo} disabled={guardando} onChange={cambiar} />
    </Box>
  );
}
