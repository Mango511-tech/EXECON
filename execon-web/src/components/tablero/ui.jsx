import { memo, useMemo, useState } from 'react';
import { Alert, Box, Button, Paper, Skeleton, Typography } from '@mui/material';
import { SERIE } from './constantes';

/* ===================== Contenedores ===================== */
export function Panel({ title, hint, actions, children, sx, padded = true }) {
  return (
    <Paper
      variant="outlined"
      sx={{ borderRadius: 2, overflow: 'hidden', display: 'flex', flexDirection: 'column', minWidth: 0, ...sx }}
    >
      {(title || actions) && (
        <Box
          sx={{
            px: 2,
            py: 1.25,
            display: 'flex',
            alignItems: 'center',
            gap: 1.5,
            flexWrap: 'wrap',
            borderBottom: '1px solid',
            borderColor: 'divider',
          }}
        >
          <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontSize: '0.86rem', fontWeight: 700, color: 'text.primary' }}>{title}</Typography>
            {hint && <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>{hint}</Typography>}
          </Box>
          {actions && <Box sx={{ ml: 'auto', display: 'flex', gap: 1, alignItems: 'center' }}>{actions}</Box>}
        </Box>
      )}
      <Box sx={{ p: padded ? 1.5 : 0, flex: 1, minWidth: 0 }}>{children}</Box>
    </Paper>
  );
}

/** Rejilla responsiva: `cols` = mínimo de px por columna. */
export function Rejilla({ min = 320, gap = 1.5, children, sx }) {
  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: `repeat(auto-fit, minmax(min(${min}px, 100%), 1fr))`,
        gap,
        mb: gap,
        ...sx,
      }}
    >
      {children}
    </Box>
  );
}

/* ===================== KPIs ===================== */
export const Kpi = memo(function Kpi({ label, value, sub, color, active, onClick }) {
  const clickable = Boolean(onClick);
  return (
    <Paper
      variant="outlined"
      onClick={onClick}
      sx={{
        p: 1.5,
        borderRadius: 2,
        minWidth: 0,
        cursor: clickable ? 'pointer' : 'default',
        borderColor: active ? color : 'divider',
        boxShadow: active ? `inset 0 0 0 1px ${color}` : 'none',
        borderLeft: `3px solid ${color || 'transparent'}`,
        '&:hover': clickable ? { bgcolor: 'action.hover' } : undefined,
      }}
    >
      <Typography
        noWrap
        sx={{ fontSize: '0.66rem', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'text.secondary' }}
      >
        {label}
      </Typography>
      <Typography sx={{ fontSize: '1.55rem', fontWeight: 800, lineHeight: 1.15, color: color || 'text.primary', fontVariantNumeric: 'tabular-nums' }}>
        {value ?? '—'}
      </Typography>
      {sub && (
        <Typography noWrap sx={{ fontSize: '0.7rem', color: 'text.secondary' }}>
          {sub}
        </Typography>
      )}
    </Paper>
  );
});

export function FilaKpis({ children, min = 150 }) {
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: `repeat(auto-fit, minmax(${min}px, 1fr))`, gap: 1.25, mb: 1.5 }}>
      {children}
    </Box>
  );
}

/* ===================== Etiquetas ===================== */
export function Etiqueta({ color, children }) {
  return (
    <Box
      component="span"
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 0.6,
        px: 0.9,
        py: 0.15,
        borderRadius: 10,
        fontSize: '0.7rem',
        fontWeight: 700,
        whiteSpace: 'nowrap',
        color,
        bgcolor: `${color}1A`,
      }}
    >
      <Box component="span" sx={{ width: 6, height: 6, borderRadius: '50%', bgcolor: color }} />
      {children}
    </Box>
  );
}

/* ===================== Estados de carga ===================== */
export function Cargando({ alto = 220 }) {
  return <Skeleton variant="rounded" height={alto} sx={{ borderRadius: 2 }} />;
}

export function ErrorCarga({ mensaje, onRetry }) {
  return (
    <Alert
      severity="error"
      sx={{ mb: 1.5 }}
      action={onRetry && <Button color="inherit" size="small" onClick={() => onRetry()}>Reintentar</Button>}
    >
      {mensaje}
    </Alert>
  );
}

export function Vacio({ texto = 'Sin información para los filtros seleccionados.' }) {
  return (
    <Typography sx={{ py: 3, textAlign: 'center', fontSize: '0.8rem', color: 'text.secondary' }}>{texto}</Typography>
  );
}

/* ===================== Tabla ligera ===================== */
/**
 * Tabla HTML simple con orden por columna y paginado incremental.
 * Sustituye a DataGrid en el tablero (mucho menos JS y memoria).
 * columns: [{ field, header, align, render(row), sortValue(row), width }]
 */
export function TablaDatos({ rows, columns, rowKey = 'id', pageSize = 25, maxHeight = 420, emptyText, initialSort }) {
  const [sort, setSort] = useState(initialSort || null);
  const [limit, setLimit] = useState(pageSize);

  const sorted = useMemo(() => {
    if (!sort) return rows;
    const col = columns.find((c) => c.field === sort.field);
    const getter = col?.sortValue || ((r) => r[sort.field]);
    const dir = sort.dir === 'asc' ? 1 : -1;
    return [...rows].sort((a, b) => {
      const va = getter(a);
      const vb = getter(b);
      if (va === vb) return 0;
      if (va === null || va === undefined || va === '') return 1;
      if (vb === null || vb === undefined || vb === '') return -1;
      return (typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb), 'es')) * dir;
    });
  }, [rows, columns, sort]);

  if (!rows.length) return <Vacio texto={emptyText} />;

  const toggle = (field) =>
    setSort((prev) => (prev?.field === field ? { field, dir: prev.dir === 'asc' ? 'desc' : 'asc' } : { field, dir: 'desc' }));

  return (
    <Box>
      <Box sx={{ maxHeight, overflow: 'auto' }}>
        <Box
          component="table"
          sx={{
            width: '100%',
            borderCollapse: 'collapse',
            fontSize: '0.8rem',
            '& th, & td': { px: 1.25, py: 0.85, borderBottom: '1px solid', borderColor: 'divider', textAlign: 'left' },
            '& th': {
              position: 'sticky',
              top: 0,
              zIndex: 1,
              cursor: 'pointer',
              userSelect: 'none',
              whiteSpace: 'nowrap',
              fontSize: '0.68rem !important',
            },
            '& tbody tr:hover': { bgcolor: 'action.hover' },
            '& td': { color: 'text.primary' },
          }}
        >
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c.field} onClick={() => toggle(c.field)} style={{ textAlign: c.align || 'left', width: c.width }}>
                  {c.header}
                  {sort?.field === c.field ? (sort.dir === 'asc' ? ' ▲' : ' ▼') : ''}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.slice(0, limit).map((row) => (
              <tr key={row[rowKey]}>
                {columns.map((c) => (
                  <td key={c.field} style={{ textAlign: c.align || 'left' }}>
                    {c.render ? c.render(row) : row[c.field] ?? '—'}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </Box>
      </Box>
      {sorted.length > limit && (
        <Box sx={{ p: 1, textAlign: 'center', borderTop: '1px solid', borderColor: 'divider' }}>
          <Button size="small" onClick={() => setLimit((l) => l + pageSize)}>
            Mostrar más ({sorted.length - limit} restantes)
          </Button>
        </Box>
      )}
    </Box>
  );
}

/* ===================== Barra horizontal simple (sin ECharts) ===================== */
/** Para rankings cortos: más ligero que una gráfica. */
export function BarrasSimples({ items, color = SERIE.azul, formato = (v) => v }) {
  if (!items.length) return <Vacio />;
  const max = Math.max(1, ...items.map((i) => Number(i.value) || 0));
  return (
    <Box sx={{ display: 'grid', gap: 0.9 }}>
      {items.map((i) => (
        <Box key={i.label}>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.76rem', mb: 0.3 }}>
            <Typography noWrap sx={{ fontSize: 'inherit', color: 'text.primary', pr: 1 }}>{i.label}</Typography>
            <Typography sx={{ fontSize: 'inherit', fontWeight: 700, color: 'text.primary' }}>{formato(i.value)}</Typography>
          </Box>
          <Box sx={{ height: 6, borderRadius: 3, bgcolor: 'action.hover', overflow: 'hidden' }}>
            <Box sx={{ height: '100%', width: `${(Number(i.value) / max) * 100}%`, bgcolor: i.color || color, borderRadius: 3 }} />
          </Box>
        </Box>
      ))}
    </Box>
  );
}
