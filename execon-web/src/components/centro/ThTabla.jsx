// Encabezado de tabla con menú ligero: ordenar y filtrar por los valores de la columna.
import { ArrowDownward, ArrowUpward, FilterAltOutlined, UnfoldMore } from '@mui/icons-material';
import { Box, Divider, ListSubheader, Menu, MenuItem } from '@mui/material';
import { useState } from 'react';

import useTx from '../../hooks/useTx';
import { C } from './tokens';

export default function ThTabla({ col, tabla, sx, children }) {
  const tx = useTx();
  const [anchor, setAnchor] = useState(null);
  if (!col?.valor) return <Box component="th" sx={sx}>{children}</Box>;

  const ordenada = tabla.orden?.clave === col.clave ? tabla.orden.dir : 0;
  const filtro = tabla.filtros[col.clave];
  const activo = ordenada !== 0 || filtro != null;
  const elegir = (fn) => { fn(); setAnchor(null); };
  const Icono = ordenada === 1 ? ArrowUpward : ordenada === -1 ? ArrowDownward : filtro != null ? FilterAltOutlined : UnfoldMore;

  return (
    <Box component="th" sx={sx} aria-sort={ordenada === 1 ? 'ascending' : ordenada === -1 ? 'descending' : undefined}>
      <Box
        component="button" type="button" onClick={(e) => setAnchor(e.currentTarget)}
        title={tx('Ordenar o filtrar', 'Sort or filter')}
        sx={{ all: 'unset', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 0.3, color: activo ? C.navy : 'inherit', '&:hover': { color: C.navy }, '&:focus-visible': { outline: `2px solid ${C.blue}`, borderRadius: 0.5 } }}
      >
        {children}
        <Icono sx={{ fontSize: 12, opacity: activo ? 1 : 0.45 }} />
      </Box>
      <Menu anchorEl={anchor} open={Boolean(anchor)} onClose={() => setAnchor(null)} slotProps={{ paper: { sx: { maxHeight: 340, minWidth: 190 } } }}>
        <MenuItem dense selected={ordenada === 1} onClick={() => elegir(() => tabla.setOrden({ clave: col.clave, dir: 1 }))} sx={{ fontSize: '0.78rem', gap: 1 }}>
          <ArrowUpward sx={{ fontSize: 15 }} />{tx('Orden ascendente', 'Sort ascending')}
        </MenuItem>
        <MenuItem dense selected={ordenada === -1} onClick={() => elegir(() => tabla.setOrden({ clave: col.clave, dir: -1 }))} sx={{ fontSize: '0.78rem', gap: 1 }}>
          <ArrowDownward sx={{ fontSize: 15 }} />{tx('Orden descendente', 'Sort descending')}
        </MenuItem>
        {ordenada !== 0 && (
          <MenuItem dense onClick={() => elegir(() => tabla.setOrden(null))} sx={{ fontSize: '0.78rem', color: C.muted }}>{tx('Quitar orden', 'Clear sort')}</MenuItem>
        )}
        {col.filtrable && [
          <Divider key="d" />,
          <ListSubheader key="h" sx={{ lineHeight: '28px', fontSize: '0.66rem', fontWeight: 700 }}>{tx('Filtrar', 'Filter')}</ListSubheader>,
          <MenuItem key="todos" dense selected={filtro == null} onClick={() => elegir(() => tabla.setFiltro(col.clave, null))} sx={{ fontSize: '0.78rem' }}>
            <em>{tx('Todos', 'All')}</em>
          </MenuItem>,
          ...(tabla.opciones[col.clave] || []).map((v) => (
            <MenuItem key={`v-${v}`} dense selected={filtro === v} onClick={() => elegir(() => tabla.setFiltro(col.clave, v))} sx={{ fontSize: '0.78rem' }}>{v}</MenuItem>
          )),
        ]}
      </Menu>
    </Box>
  );
}
