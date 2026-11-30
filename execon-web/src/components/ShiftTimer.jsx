import { memo, useEffect, useState } from 'react';
import { LinearProgress, Typography } from '@mui/material';

const JORNADA_SEGUNDOS = 9 * 3600;

function formatSeconds(totalSecs) {
  const h = Math.floor(totalSecs / 3600);
  const m = Math.floor((totalSecs % 3600) / 60);
  const s = totalSecs % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/**
 * Contador de jornada aislado: solo este componente se vuelve a dibujar cada segundo,
 * no toda la pantalla del ISM (tablas, tarjetas y diálogos).
 */
function ShiftTimer({ startMs, active }) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!startMs || !active) return undefined;
    const id = setInterval(() => {
      if (!document.hidden) setNow(Date.now());
    }, 1000);
    return () => clearInterval(id);
  }, [startMs, active]);

  const seconds = startMs && active ? Math.max(0, Math.floor((now - startMs) / 1000)) : 0;
  const percent = Math.min(100, Math.round((seconds / JORNADA_SEGUNDOS) * 100));

  return (
    <>
      <Typography sx={{ fontSize: '0.78rem', fontWeight: 800, color: '#173B66', fontVariantNumeric: 'tabular-nums' }}>
        {formatSeconds(seconds)} / 09:00:00
      </Typography>
      <LinearProgress
        variant="determinate"
        value={percent}
        sx={{
          width: { xs: 84, sm: 120 },
          height: 5,
          borderRadius: 4,
          bgcolor: '#E2E8F0',
          '& .MuiLinearProgress-bar': { bgcolor: '#0F9D58', transition: 'none' },
        }}
      />
      <Typography sx={{ fontSize: '0.72rem', fontWeight: 800, color: 'text.secondary' }}>{percent}%</Typography>
    </>
  );
}

export default memo(ShiftTimer);
