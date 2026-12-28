import { ErrorOutlineOutlined, ChevronLeft, ChevronRight, EditOutlined, LinkOutlined, AutorenewOutlined } from '@mui/icons-material';
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  MenuItem,
  Select,
  Snackbar,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import dayjs from 'dayjs';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';

import api from '../../api/client';
import { C, MONO, cardSx, iniciales } from '../../components/centro/tokens';
import { Etiqueta, Kpi, Titulo } from '../../components/centro/ui';
import { usePreferences } from '../../context/PreferencesContext';
import DashboardLayout from '../../layouts/DashboardLayout';

/* ===================== Utilidades ===================== */
const DIAS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const DIAS_LARGOS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
const ISO = 'YYYY-MM-DD';

// Color de la barra según la hora de entrada (igual que en el Excel de horarios)
const COLOR_HORA = { 6: '#15679A', 7: '#B66BD3', 8: '#8D99A8', 9: '#5DAE45', 10: '#EB9466', 11: '#2BA59A', 13: '#4FAEE3', 22: '#CF6FB9' };
const colorHora = (min) => COLOR_HORA[Math.floor(min / 60)] || C.blue;

const aMin = (t) => {
  const [h, m] = String(t).split(':').map(Number);
  return h * 60 + (m || 0);
};
// Tramo en minutos; si termina antes de empezar, termina al día siguiente
const tramo = (h) => {
  const ini = aMin(h.inicio);
  let fin = aMin(h.fin);
  if (fin <= ini) fin += 1440;
  return { ini, fin };
};
const hh = (min) => {
  const m = ((min % 1440) + 1440) % 1440;
  return m % 60 ? `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}` : String(Math.floor(m / 60)).padStart(2, '0');
};
const rango = (h) => (h ? `${hh(tramo(h).ini)}–${hh(tramo(h).fin)}` : '—');
const dow = (d) => ((d.day() + 6) % 7) + 1; // 1 = lunes … 7 = domingo
const diaAnterior = (n) => (n === 1 ? 7 : n - 1);

function periodoEn(equipo, fecha) {
  return equipo?.periodos.find((p) => p.inicio <= fecha && (!p.fin || p.fin >= fecha)) || null;
}

const fechaCorta = (iso) => new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', year: 'numeric' }).format(dayjs(iso).toDate()).replace('.', '');

function mensajeError(err, porDefecto) {
  return err?.response?.data?.mensaje || err?.response?.data?.message || porDefecto;
}

// Estado de una posición en un momento dado (incluye el turno nocturno que viene del día anterior)
function estadoPosicion(pos, momento) {
  const d = dow(momento);
  const ahora = momento.hour() * 60 + momento.minute();
  const ayer = pos.horarios[diaAnterior(d)];
  if (ayer) {
    const t = tramo(ayer);
    if (t.fin > 1440 && ahora < t.fin - 1440) return { clave: 'turno', texto: 'En turno' };
  }
  const hoy = pos.horarios[d];
  if (!hoy) return { clave: 'descansa', texto: 'Descansa' };
  const t = tramo(hoy);
  if (ahora < t.ini) return { clave: 'antes', texto: `Entra ${hh(t.ini)}` };
  if (ahora >= t.fin) return { clave: 'salio', texto: 'Salió' };
  if (pos.comida) {
    const ci = aMin(pos.comida.inicio);
    const cf = aMin(pos.comida.fin);
    if (ahora >= ci && ahora < cf) return { clave: 'comida', texto: 'Comida' };
  }
  return { clave: 'turno', texto: 'En turno' };
}

const ESTADO_COLOR = {
  turno: { color: C.greenText, bg: '#E7F6EC' },
  comida: { color: C.orangeDark, bg: '#FDF3E3' },
  antes: { color: C.blue, bg: '#E8F1FB' },
  salio: { color: C.muted, bg: C.track },
  descansa: { color: C.muted, bg: C.track },
};

// Posiciones con horario que cubren una hora (0–23) de un día, contando el nocturno del día anterior
function cubrenHora(posiciones, d, hora) {
  const m = hora * 60;
  return posiciones.filter((p) => {
    const hoy = p.horarios[d];
    if (hoy) {
      const t = tramo(hoy);
      if (m >= t.ini && m < t.fin) return true;
    }
    const ayer = p.horarios[diaAnterior(d)];
    if (ayer) {
      const t = tramo(ayer);
      if (t.fin > 1440 && m + 1440 < t.fin) return true;
    }
    return false;
  });
}

// Mínimo de personas por hora dentro del horario de cada día (de la primera entrada a la última salida)
function minimoPorHora(posiciones) {
  let minimo = null;
  const franjas = {};
  for (let d = 1; d <= 7; d += 1) {
    const tramos = posiciones.map((p) => p.horarios[d]).filter(Boolean).map(tramo);
    if (!tramos.length) continue;
    const desde = Math.min(...tramos.map((t) => t.ini));
    const hasta = Math.max(...tramos.map((t) => t.fin));
    for (let m = desde; m < hasta; m += 60) {
      const hora = Math.floor(m / 60);
      const n = hora < 24
        ? cubrenHora(posiciones, d, hora).length
        : cubrenHora(posiciones, d === 7 ? 1 : d + 1, hora - 24).length;
      if (minimo == null || n < minimo) {
        minimo = n;
        Object.keys(franjas).forEach((k) => delete franjas[k]);
      }
      if (n === minimo) (franjas[d] ||= []).push(hora);
    }
  }
  if (minimo == null) return null;
  // Texto de franjas: "06–08 h, 22–06 h"
  const texto = (horas) => {
    const grupos = [];
    horas.forEach((h) => {
      const g = grupos[grupos.length - 1];
      if (g && g[1] === h) g[1] = h + 1; else grupos.push([h, h + 1]);
    });
    return grupos.map(([a, b]) => `${hh(a * 60)}–${hh(b * 60)}`).join(', ');
  };
  const dias = Object.keys(franjas).map(Number);
  const textos = dias.map((d) => texto(franjas[d]));
  const iguales = textos.every((t) => t === textos[0]);
  let foot;
  if (iguales && dias.length === 7) foot = `${textos[0]} h · todos los días`;
  else if (iguales) foot = `${textos[0]} h · ${dias.map((d) => DIAS[d - 1]).join(', ')}`;
  else foot = `${DIAS[dias[0] - 1]} ${textos[0]} h y ${dias.length - 1} ${dias.length === 2 ? 'día' : 'días'} más`;
  return { minimo, foot };
}

const btnSx = { height: 30, px: 1.25, fontWeight: 600, fontSize: '0.74rem', whiteSpace: 'nowrap', '& .MuiButton-startIcon': { mr: 0.5 } };
const chipSx = (e) => ({ px: 0.9, py: 0.15, borderRadius: 10, fontSize: '0.64rem', fontWeight: 700, whiteSpace: 'nowrap', color: ESTADO_COLOR[e].color, bgcolor: ESTADO_COLOR[e].bg });
const rayado = 'repeating-linear-gradient(135deg, rgba(255,255,255,.85) 0 3px, rgba(255,255,255,.15) 3px 6px)';

function Numero({ n, color, size = 20 }) {
  return (
    <Box sx={{ width: size, height: size, flexShrink: 0, borderRadius: 1, bgcolor: color, color: '#FFFFFF', display: 'grid', placeItems: 'center', fontSize: '0.66rem', fontWeight: 800 }}>
      {n}
    </Box>
  );
}

// Color "propio" de una posición: el de su entrada más común en la semana
function colorPosicion(pos) {
  const cuenta = {};
  Object.values(pos.horarios).forEach((h) => {
    const k = Math.floor(tramo(h).ini / 60);
    cuenta[k] = (cuenta[k] || 0) + 1;
  });
  const top = Object.entries(cuenta).sort((a, b) => b[1] - a[1])[0];
  return top ? colorHora(Number(top[0]) * 60) : C.faint;
}

/* ===================== Tarjeta de acciones ===================== */
function AccionesCard({ equipo, onGenerar, onVincular, ocupado, sinLigar }) {
  const rota = Boolean(equipo?.ordenRotacion?.length);
  return (
    <Box sx={{ ...cardSx, px: 1.5, py: 1.25, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 0.9, justifyContent: 'center' }}>
      <Stack direction="row" spacing={0.75}>
        <Tooltip title={rota ? `Crea el siguiente periodo moviendo a cada persona con el orden ${equipo.ordenRotacion.join('-')}` : 'Este equipo tiene turnos fijos'}>
          <span style={{ flex: 1, minWidth: 0, display: 'flex' }}>
            <Button
              size="small" variant="contained" disableElevation onClick={onGenerar} disabled={!rota || ocupado}
              startIcon={ocupado ? <CircularProgress size={12} color="inherit" /> : <AutorenewOutlined sx={{ fontSize: 16 }} />}
              sx={{ ...btnSx, flex: 1, minWidth: 0, bgcolor: C.navy, '&:hover': { bgcolor: C.navyDark } }}
            >
              Siguiente periodo
            </Button>
          </span>
        </Tooltip>
        <Tooltip title="Liga los nombres sin usuario con el usuario que tenga el mismo nombre">
          <span style={{ display: 'flex' }}>
            <Button size="small" variant="outlined" onClick={onVincular} disabled={ocupado} startIcon={<LinkOutlined sx={{ fontSize: 16 }} />} sx={{ ...btnSx, borderColor: C.border, color: C.navy }}>
              Ligar
            </Button>
          </span>
        </Tooltip>
      </Stack>
      <Typography noWrap sx={{ fontSize: '0.7rem', fontWeight: 600, color: sinLigar ? C.orangeDark : C.greenText, px: 0.25 }}>
        {sinLigar
          ? `${sinLigar} ${sinLigar === 1 ? 'nombre' : 'nombres'} sin usuario ligado en este periodo`
          : 'Todas las personas del periodo tienen usuario'}
      </Typography>
    </Box>
  );
}

/* ===================== Semana por posición ===================== */
function SemanaPosiciones({ equipo, ahora }) {
  const [desplazamiento, setDesplazamiento] = useState(0);
  const lunes = ahora.startOf('day').subtract(dow(ahora) - 1, 'day').add(desplazamiento, 'week');
  const dias = Array.from({ length: 7 }, (_, i) => lunes.add(i, 'day'));
  const hoyIso = ahora.format(ISO);

  // Eje: de la primera entrada a la última salida de la semana (en horas)
  const { desde, hasta } = useMemo(() => {
    const tramos = equipo.posiciones.flatMap((p) => Object.values(p.horarios)).map(tramo);
    if (!tramos.length) return { desde: 6, hasta: 22 };
    return { desde: Math.floor(Math.min(...tramos.map((t) => t.ini)) / 60), hasta: Math.ceil(Math.max(...tramos.map((t) => t.fin)) / 60) };
  }, [equipo]);
  const span = (hasta - desde) * 60;
  const y = (min) => `${((min - desde * 60) / span) * 100}%`;
  const marcas = [];
  for (let h = desde; h <= hasta; h += 2) marcas.push(h);

  const columnas = dias.map((fecha, i) => {
    const d = i + 1;
    const periodo = periodoEn(equipo, fecha.format(ISO));
    const posiciones = equipo.posiciones.filter((p) => p.horarios[d]).sort((a, b) => tramo(a.horarios[d]).ini - tramo(b.horarios[d]).ini || a.numero - b.numero);
    return { fecha, d, periodo, posiciones };
  });
  const minHoy = ahora.hour() * 60 + ahora.minute();
  const colAhora = (() => {
    const idx = columnas.findIndex((c) => c.fecha.format(ISO) === hoyIso);
    if (idx >= 0 && minHoy >= desde * 60 && minHoy <= hasta * 60) return { idx, min: minHoy };
    // Madrugada: la línea va en la columna del día anterior (turno 22–06)
    const ayer = columnas.findIndex((c) => c.fecha.format(ISO) === ahora.subtract(1, 'day').format(ISO));
    if (ayer >= 0 && minHoy + 1440 <= hasta * 60) return { idx: ayer, min: minHoy + 1440 };
    return null;
  })();
  const fmt = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short' });
  const leyenda = [...new Set(equipo.posiciones.flatMap((p) => Object.values(p.horarios)).map((h) => `${hh(tramo(h).ini)}–${hh(tramo(h).fin)}`))]
    .sort((a, b) => aMin(a.slice(0, 2)) - aMin(b.slice(0, 2)));

  return (
    <Box sx={{ ...cardSx, p: 1.75, minWidth: 0, minHeight: { xs: 560, lg: 0 }, display: 'flex', flexDirection: 'column' }}>
      <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', gap: 1, mb: 1, flexWrap: 'wrap' }}>
        <Titulo sub={`Cada barra es una posición; las iniciales son de quien la ocupa ese día. ${fmt.format(dias[0].toDate())} – ${fmt.format(dias[6].toDate())}`}>Semana por posición</Titulo>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <Stack direction="row" spacing={1} sx={{ display: { xs: 'none', xl: 'flex' } }}>
            {leyenda.map((l) => (
              <Stack key={l} direction="row" spacing={0.4} sx={{ alignItems: 'center' }}>
                <Box sx={{ width: 8, height: 8, borderRadius: 0.5, bgcolor: colorHora(aMin(l.slice(0, 2))) }} />
                <Typography sx={{ fontSize: '0.64rem', color: C.muted, whiteSpace: 'nowrap' }}>{l}</Typography>
              </Stack>
            ))}
            <Stack direction="row" spacing={0.4} sx={{ alignItems: 'center' }}>
              <Box sx={{ width: 8, height: 8, borderRadius: 0.5, bgcolor: C.faint, backgroundImage: rayado }} />
              <Typography sx={{ fontSize: '0.64rem', color: C.muted }}>Comida</Typography>
            </Stack>
          </Stack>
          <IconButton size="small" onClick={() => setDesplazamiento((s) => s - 1)} sx={{ border: `1px solid ${C.border}`, borderRadius: 1.5, width: 26, height: 26 }}><ChevronLeft fontSize="small" /></IconButton>
          <Button size="small" variant="outlined" onClick={() => setDesplazamiento(0)} disabled={desplazamiento === 0} sx={{ ...btnSx, height: 26, minWidth: 0, borderColor: C.border, color: C.navy }}>Esta semana</Button>
          <IconButton size="small" onClick={() => setDesplazamiento((s) => s + 1)} sx={{ border: `1px solid ${C.border}`, borderRadius: 1.5, width: 26, height: 26 }}><ChevronRight fontSize="small" /></IconButton>
        </Stack>
      </Stack>

      <Box sx={{ display: 'grid', gridTemplateColumns: `40px ${columnas.map((c) => `minmax(0, ${Math.max(c.posiciones.length, 2)}fr)`).join(' ')}`, gridTemplateRows: 'auto minmax(0, 1fr)', flex: 1, minHeight: 0 }}>
        <Box />
        {columnas.map((c) => {
          const esHoy = c.fecha.format(ISO) === hoyIso;
          return (
            <Box key={c.d} sx={{ textAlign: 'center', py: 0.4, mx: 0.25, mb: 0.5, borderRadius: 1, bgcolor: esHoy ? '#FDECEC' : 'transparent' }}>
              <Typography noWrap sx={{ fontSize: '0.74rem', fontWeight: 700, color: esHoy ? C.redText : C.text }}>
                {DIAS[c.d - 1]} {c.fecha.date()}
              </Typography>
            </Box>
          );
        })}

        {/* Eje de horas */}
        <Box sx={{ position: 'relative' }}>
          {marcas.map((h) => (
            <Typography key={h} sx={{ position: 'absolute', top: y(h * 60), right: 6, transform: 'translateY(-50%)', fontSize: '0.6rem', color: C.faint, fontFamily: MONO }}>
              {hh(h * 60)}:00
            </Typography>
          ))}
        </Box>

        {columnas.map((c, ci) => (
          <Box key={c.d} sx={{ position: 'relative', borderLeft: `1px solid ${C.border}`, px: 0.35, display: 'flex', gap: '3px' }}>
            {marcas.map((h) => (
              <Box key={h} sx={{ position: 'absolute', left: 0, right: 0, top: y(h * 60), borderTop: `1px dashed ${C.track}` }} />
            ))}
            {!c.posiciones.length && (
              <Typography sx={{ m: 'auto', fontSize: '0.66rem', color: C.faint }}>Sin turnos</Typography>
            )}
            {c.posiciones.map((p) => {
              const t = tramo(p.horarios[c.d]);
              const color = colorHora(t.ini);
              const persona = c.periodo?.asignaciones[p.id]?.nombre || null;
              const comida = p.comida ? { ini: aMin(p.comida.inicio), fin: aMin(p.comida.fin) } : null;
              return (
                <Box key={p.id} sx={{ position: 'relative', flex: 1, minWidth: 0, maxWidth: 30 }}>
                  <Tooltip
                    placement="right"
                    title={`Posición ${p.numero}${p.fija ? ' (fija)' : ''} · ${persona || 'sin persona asignada'} · ${hh(t.ini)}–${hh(t.fin)}${p.comida ? ` · comida ${p.comida.inicio}–${p.comida.fin}` : ''}`}
                  >
                    <Box sx={{
                      position: 'absolute', left: 0, right: 0, top: y(t.ini), height: `${((t.fin - t.ini) / span) * 100}%`,
                      bgcolor: color, borderRadius: '4px', overflow: 'hidden', outline: p.fija ? `1.5px solid ${C.text}` : 'none', outlineOffset: -1.5,
                    }}
                    >
                      {comida && comida.ini >= t.ini && comida.fin <= t.fin && (
                        <Box sx={{ position: 'absolute', left: 0, right: 0, top: `${((comida.ini - t.ini) / (t.fin - t.ini)) * 100}%`, height: `${((comida.fin - comida.ini) / (t.fin - t.ini)) * 100}%`, backgroundImage: rayado }} />
                      )}
                      <Typography sx={{ textAlign: 'center', color: '#FFFFFF', fontSize: '0.62rem', fontWeight: 800, lineHeight: 1.5 }}>{p.numero}</Typography>
                      {persona && (
                        <Typography sx={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)', mx: 'auto', color: '#FFFFFF', fontSize: '0.58rem', fontWeight: 700, opacity: 0.92 }}>
                          {iniciales(persona)}
                        </Typography>
                      )}
                    </Box>
                  </Tooltip>
                </Box>
              );
            })}
            {colAhora?.idx === ci && (
              <Box sx={{ position: 'absolute', left: 0, right: 0, top: y(colAhora.min), borderTop: `2px solid ${C.red}`, zIndex: 2, pointerEvents: 'none' }} />
            )}
          </Box>
        ))}
      </Box>
    </Box>
  );
}

/* ===================== Quién tiene cada posición (hoy) ===================== */
function PanelHoy({ equipo, periodo, ahora }) {
  const d = dow(ahora);
  return (
    <Box sx={{ ...cardSx, p: 1.75, minWidth: 0, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
      <Titulo sub={periodo ? `Periodo ${periodo.inicio.slice(8)}/${periodo.inicio.slice(5, 7)}${periodo.fin ? ` – ${periodo.fin.slice(8)}/${periodo.fin.slice(5, 7)}` : ''} · hoy ${DIAS_LARGOS[d - 1]}` : 'Sin periodo vigente'}>
        Quién tiene cada posición
      </Titulo>
      <Box sx={{ mt: 1, overflowY: 'auto', flex: 1, minHeight: 0 }}>
        {equipo.posiciones.map((p) => {
          const a = periodo?.asignaciones[p.id];
          const e = estadoPosicion(p, ahora);
          const h = p.horarios[d];
          return (
            <Stack key={p.id} direction="row" spacing={1} sx={{ alignItems: 'center', py: 0.7, borderBottom: `1px solid ${C.track}` }}>
              <Numero n={p.numero} color={colorPosicion(p)} />
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Stack direction="row" spacing={0.5} sx={{ alignItems: 'baseline' }}>
                  <Typography noWrap sx={{ fontSize: '0.78rem', fontWeight: 600, color: a?.nombre ? C.text : C.faint }}>{a?.nombre || 'Sin asignar'}</Typography>
                  {p.fija && <Typography sx={{ fontSize: '0.56rem', fontWeight: 800, color: C.muted }}>FIJA</Typography>}
                </Stack>
                <Typography noWrap sx={{ fontSize: '0.66rem', color: C.muted }}>
                  {h ? `Hoy ${rango(h)}` : 'Hoy descansa'}{p.comida && h ? ` · comida ${hh(aMin(p.comida.inicio))}–${hh(aMin(p.comida.fin))}` : ''}
                </Typography>
              </Box>
              <Box sx={chipSx(e.clave)}>{e.texto}</Box>
            </Stack>
          );
        })}
      </Box>
    </Box>
  );
}

/* ===================== Rotación por periodo ===================== */
function TablaRotacion({ equipo, hoyIso, onEditarCelda, onEditarPeriodo, onGenerar, ocupado }) {
  const actual = periodoEn(equipo, hoyIso);
  const d = dow(dayjs(hoyIso));
  const rota = Boolean(equipo.ordenRotacion?.length);
  const fmt = (iso) => (iso ? new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short' }).format(dayjs(iso).toDate()).replace('.', '') : 'sin fin');
  const celdaSx = { px: 1.25, py: 0.85, fontSize: '0.76rem', borderBottom: `1px solid ${C.track}`, whiteSpace: 'nowrap' };
  const stickyIzq = { position: 'sticky', left: 0, zIndex: 1, bgcolor: '#FFFFFF' };

  return (
    <Box sx={{ ...cardSx, p: 1.75, minWidth: 0, display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1 }}>
      <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', gap: 1, mb: 1.25, flexWrap: 'wrap' }}>
        <Titulo sub={rota ? `Quién cubre cada posición en cada periodo. Orden de rotación ${equipo.ordenRotacion.join('-')}; clic en un nombre o en un periodo para cambiarlo` : 'Turnos fijos: clic en un nombre para cambiarlo'}>
          Rotación por periodo
        </Titulo>
        {rota && (
          <Button size="small" variant="contained" disableElevation onClick={onGenerar} disabled={ocupado} sx={{ ...btnSx, bgcolor: C.navy, '&:hover': { bgcolor: C.navyDark } }}>
            Generar horario
          </Button>
        )}
      </Stack>
      <Box sx={{ overflow: 'auto', flex: 1, minHeight: 0, border: `1px solid ${C.border}`, borderRadius: 2 }}>
        <Box component="table" sx={{ borderCollapse: 'separate', borderSpacing: 0, minWidth: '100%' }}>
          <Box component="thead">
            <Box component="tr">
              {['Posición', `Horario ${DIAS[d - 1].toLowerCase()}`, 'Comida'].map((t, i) => (
                <Box component="th" key={t} sx={{ ...celdaSx, ...(i === 0 && stickyIzq), position: 'sticky', top: 0, zIndex: i === 0 ? 3 : 2, bgcolor: C.soft, textAlign: 'left' }}>
                  <Etiqueta>{t}</Etiqueta>
                </Box>
              ))}
              {equipo.periodos.map((p) => {
                const esActual = actual?.id === p.id;
                return (
                  <Box
                    component="th" key={p.id} onClick={() => onEditarPeriodo(p)} title="Cambiar fechas o eliminar el periodo"
                    sx={{ ...celdaSx, position: 'sticky', top: 0, zIndex: 2, textAlign: 'left', cursor: 'pointer', bgcolor: esActual ? '#E8F1FB' : C.soft, '&:hover': { bgcolor: '#DCE9F7' } }}
                  >
                    <Etiqueta color={esActual ? C.blue : C.muted}>{fmt(p.inicio)} – {fmt(p.fin)}{esActual ? ' · actual' : ''}</Etiqueta>
                  </Box>
                );
              })}
            </Box>
          </Box>
          <Box component="tbody">
            {equipo.posiciones.map((pos) => (
              <Box component="tr" key={pos.id}>
                <Box component="td" sx={{ ...celdaSx, ...stickyIzq }}>
                  <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
                    <Numero n={pos.numero} color={colorPosicion(pos)} />
                    {pos.fija && <Box sx={{ px: 0.75, borderRadius: 1, bgcolor: '#E7F6EC', color: C.greenText, fontSize: '0.62rem', fontWeight: 700 }}>Fija</Box>}
                  </Stack>
                </Box>
                <Box component="td" sx={{ ...celdaSx, fontFamily: MONO, fontSize: '0.72rem', color: pos.horarios[d] ? C.text : C.faint }}>{rango(pos.horarios[d])}</Box>
                <Box component="td" sx={{ ...celdaSx, fontFamily: MONO, fontSize: '0.72rem', color: C.muted }}>
                  {pos.comida ? `${hh(aMin(pos.comida.inicio))}–${hh(aMin(pos.comida.fin))}` : '—'}
                </Box>
                {equipo.periodos.map((p) => {
                  const a = p.asignaciones[pos.id];
                  const esActual = actual?.id === p.id;
                  return (
                    <Box
                      component="td" key={p.id} onClick={() => onEditarCelda(p, pos)}
                      sx={{ ...celdaSx, cursor: 'pointer', bgcolor: esActual ? '#F3F8FD' : 'transparent', fontWeight: esActual ? 700 : 400, color: a?.nombre ? C.text : C.faint, '&:hover': { bgcolor: '#EAF2FB' }, '&:hover .lapiz': { color: C.blue } }}
                    >
                      <Stack direction="row" spacing={0.6} sx={{ alignItems: 'center' }}>
                        <Tooltip title={a && !a.idUsuario ? 'Sin usuario ligado: clic para elegir el usuario' : ''}>
                          <Box component="span" sx={a && !a.idUsuario ? { borderBottom: `1px dotted ${C.orange}` } : undefined}>
                            {a?.nombre || 'Sin asignar'}
                          </Box>
                        </Tooltip>
                        <Tooltip title="Editar">
                          <EditOutlined className="lapiz" sx={{ fontSize: 14, color: C.faint, flexShrink: 0 }} />
                        </Tooltip>
                      </Stack>
                    </Box>
                  );
                })}
              </Box>
            ))}
          </Box>
        </Box>
      </Box>
    </Box>
  );
}

/* ===================== Actividades por canal ===================== */
function Actividades({ equipo, actividades, ahora }) {
  const hoyD = dow(ahora);
  const [dia, setDia] = useState(hoyD);
  const periodo = periodoEn(equipo, ahora.subtract(hoyD - dia, 'day').format(ISO)) || periodoEn(equipo, ahora.format(ISO));
  const porId = useMemo(() => new Map(equipo.posiciones.map((p) => [p.id, p])), [equipo]);
  const lista = useMemo(() => actividades.filter((a) => a.idEquipo === equipo.id), [actividades, equipo.id]);
  const canales = [...new Set(lista.map((a) => a.canal))];
  // Junta franjas seguidas del mismo canal con la misma posición (p. ej. Logged 08–13 practicante)
  const delDia = useMemo(() => {
    const salida = [];
    lista.filter((a) => a.dia === dia).forEach((a) => {
      const prev = salida[salida.length - 1];
      if (prev && prev.canal === a.canal && prev.idPosicion === a.idPosicion && prev.responsable === a.responsable && prev.fin === a.inicio) {
        salida[salida.length - 1] = { ...prev, fin: a.fin };
      } else salida.push(a);
    });
    return salida;
  }, [lista, dia]);
  const desde = 6 * 60;
  const span = 24 * 60;
  const x = (min) => `${(((min < desde ? min + 1440 : min) - desde) / span) * 100}%`;
  const minAhora = ahora.hour() * 60 + ahora.minute();

  // Quién atiende cada canal en este momento (hoja de hoy o, en la madrugada, la franja nocturna de ayer)
  const ahoraPorCanal = canales.map((canal) => {
    const candidatos = lista.filter((a) => a.canal === canal);
    const act = candidatos.find((a) => {
      const t = tramo(a);
      return (a.dia === hoyD && minAhora >= t.ini && minAhora < t.fin)
        || (a.dia === diaAnterior(hoyD) && t.fin > 1440 && minAhora + 1440 < t.fin);
    });
    return { canal, act };
  });
  const periodoHoy = periodoEn(equipo, ahora.format(ISO));
  const persona = (act, per) => (act?.idPosicion ? per?.asignaciones[act.idPosicion]?.nombre || 'Sin asignar' : act?.responsable || null);

  if (!lista.length) {
    return (
      <Box sx={{ ...cardSx, p: 4, textAlign: 'center' }}>
        <Typography sx={{ fontWeight: 700, color: C.text }}>Este equipo no tiene hoja de actividades</Typography>
        <Typography sx={{ fontSize: '0.8rem', color: C.muted, mt: 0.5 }}>Las actividades (correo, WhatsApp, Logged) se registran para la mesa de servicio.</Typography>
      </Box>
    );
  }

  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1fr) 320px' }, gap: 1.25, flex: 1, minHeight: 0 }}>
      <Box sx={{ ...cardSx, p: 1.75, minWidth: 0 }}>
        <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', gap: 1, mb: 1.5, flexWrap: 'wrap' }}>
          <Titulo sub="Qué posición atiende cada canal por franja (de la hoja de actividades). Pasa el cursor para ver el nombre">
            Actividades por canal · {DIAS_LARGOS[dia - 1]}
          </Titulo>
          <Stack direction="row" sx={{ border: `1px solid ${C.border}`, borderRadius: 1.5, p: '2px', bgcolor: C.soft }}>
            {DIAS.map((n, i) => (
              <Box
                key={n} component="button" type="button" onClick={() => setDia(i + 1)}
                sx={{ border: 0, font: 'inherit', cursor: 'pointer', px: 1.1, py: 0.35, borderRadius: 1, fontSize: '0.72rem', fontWeight: dia === i + 1 ? 700 : 500, color: dia === i + 1 ? C.navy : C.muted, bgcolor: dia === i + 1 ? '#FFFFFF' : 'transparent', boxShadow: dia === i + 1 ? '0 1px 2px rgba(15,23,42,.1)' : 'none' }}
              >
                {n}
              </Box>
            ))}
          </Stack>
        </Stack>

        <Box sx={{ display: 'grid', gridTemplateColumns: '150px minmax(0, 1fr)', rowGap: 1, alignItems: 'center' }}>
          {canales.map((canal) => (
            <Box key={canal} sx={{ display: 'contents' }}>
              <Typography noWrap sx={{ fontSize: '0.78rem', fontWeight: 600, color: C.text, pr: 1 }}>{canal}</Typography>
              <Box sx={{ position: 'relative', height: 26, bgcolor: C.soft, borderRadius: 1 }}>
                {delDia.filter((a) => a.canal === canal).map((a) => {
                  const t = tramo(a);
                  const pos = a.idPosicion ? porId.get(a.idPosicion) : null;
                  const color = pos?.horarios[dia] ? colorHora(tramo(pos.horarios[dia]).ini) : pos ? colorPosicion(pos) : '#A8B3C2';
                  const quien = persona(a, periodo);
                  return (
                    <Tooltip key={a.id} title={`${canal} · ${hh(t.ini)}–${hh(t.fin)} · ${pos ? `posición ${pos.numero} · ${quien}` : quien}`}>
                      <Box sx={{ position: 'absolute', top: 0, bottom: 0, left: x(t.ini), width: `calc(${((t.fin - t.ini) / span) * 100}% - 2px)`, bgcolor: color, borderRadius: 1, display: 'grid', placeItems: 'center', overflow: 'hidden' }}>
                        <Typography noWrap sx={{ color: '#FFFFFF', fontSize: '0.66rem', fontWeight: 700, px: 0.5 }}>{pos ? pos.numero : 'Pract.'}</Typography>
                      </Box>
                    </Tooltip>
                  );
                })}
                {dia === hoyD && (
                  <Box sx={{ position: 'absolute', top: -3, bottom: -3, left: x(minAhora), borderLeft: `2px solid ${C.red}`, zIndex: 1 }} />
                )}
              </Box>
            </Box>
          ))}
          <Box />
          <Box sx={{ position: 'relative', height: 14 }}>
            {[6, 9, 12, 15, 18, 21, 24, 27, 30].map((h) => (
              <Typography key={h} sx={{ position: 'absolute', left: h === 30 ? '100%' : x((h % 24) * 60), transform: h === 30 ? 'translateX(-100%)' : h === 6 ? 'none' : 'translateX(-50%)', fontSize: '0.6rem', color: C.faint, fontFamily: MONO }}>
                {hh((h % 24) * 60)}:00
              </Typography>
            ))}
          </Box>
        </Box>
      </Box>

      <Box sx={{ ...cardSx, p: 1.75, minWidth: 0 }}>
        <Titulo sub={`Hoy ${DIAS_LARGOS[hoyD - 1]} · ${ahora.format('HH:mm')}`}>Quién atiende ahora</Titulo>
        <Box sx={{ mt: 1 }}>
          {ahoraPorCanal.map(({ canal, act }) => {
            const pos = act?.idPosicion ? porId.get(act.idPosicion) : null;
            return (
              <Stack key={canal} direction="row" spacing={1} sx={{ alignItems: 'center', py: 0.8, borderBottom: `1px solid ${C.track}` }}>
                {pos ? <Numero n={pos.numero} color={colorPosicion(pos)} /> : <Box sx={{ width: 20, height: 20, borderRadius: 1, bgcolor: act ? '#A8B3C2' : C.track }} />}
                <Box sx={{ minWidth: 0, flex: 1 }}>
                  <Typography noWrap sx={{ fontSize: '0.76rem', fontWeight: 600, color: C.text }}>{canal}</Typography>
                  <Typography noWrap sx={{ fontSize: '0.66rem', color: C.muted }}>
                    {act ? `${persona(act, periodoHoy)} · ${hh(tramo(act).ini)}–${hh(tramo(act).fin)}` : 'Nadie asignado a esta hora'}
                  </Typography>
                </Box>
              </Stack>
            );
          })}
        </Box>
      </Box>
    </Box>
  );
}

/* ===================== Diálogos ===================== */
// Se monta con key, así el estado inicial sale de la celda elegida
function DialogoCelda({ celda, usuarios, onClose, onGuardar, guardando }) {
  const a = celda.periodo.asignaciones[celda.posicion.id];
  const [valor, setValor] = useState(() => (a?.idUsuario ? usuarios.find((x) => x.id === a.idUsuario) || null : null));
  const [texto, setTexto] = useState(a?.nombre || '');
  const guardar = () => {
    if (valor && typeof valor === 'object' && valor.nombre === texto) onGuardar({ idUsuario: valor.id });
    else onGuardar({ idUsuario: null, nombre: texto.trim() });
  };
  return (
    <Dialog open onClose={onClose} maxWidth="xs" fullWidth slotProps={{ paper: { sx: { borderRadius: 3 } } }}>
      <DialogTitle sx={{ fontSize: '1rem', fontWeight: 700 }}>Posición {celda.posicion.numero} · {fechaCorta(celda.periodo.inicio)} – {celda.periodo.fin ? fechaCorta(celda.periodo.fin) : 'sin fin'}</DialogTitle>
      <DialogContent>
        {a?.nombreOriginal && a.nombreOriginal !== a.nombre && (
          <Typography sx={{ fontSize: '0.74rem', color: C.muted, mb: 1 }}>Nombre original: {a.nombreOriginal}</Typography>
        )}
        <Autocomplete
          freeSolo options={usuarios} value={valor} inputValue={texto}
          getOptionLabel={(o) => (typeof o === 'string' ? o : o.nombre)}
          isOptionEqualToValue={(o, v) => o.id === v.id}
          onChange={(_, v) => { setValor(v); setTexto(v ? (typeof v === 'string' ? v : v.nombre) : ''); }}
          onInputChange={(_, v) => setTexto(v)}
          renderInput={(params) => <TextField {...params} autoFocus label="Persona" helperText="Elige un usuario o escribe un nombre. Vacío = sin asignar." sx={{ mt: 1 }} />}
        />
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} sx={{ color: C.muted }}>Cancelar</Button>
        <Button variant="contained" disableElevation onClick={guardar} disabled={guardando} sx={{ bgcolor: C.navy }}>Guardar</Button>
      </DialogActions>
    </Dialog>
  );
}

function DialogoPeriodo({ periodo, onClose, onGuardar, onEliminar, guardando }) {
  const [inicio, setInicio] = useState(periodo.inicio);
  const [fin, setFin] = useState(periodo.fin || '');
  const [confirmar, setConfirmar] = useState(false);
  return (
    <Dialog open onClose={onClose} maxWidth="xs" fullWidth slotProps={{ paper: { sx: { borderRadius: 3 } } }}>
      <DialogTitle sx={{ fontSize: '1rem', fontWeight: 700 }}>Periodo de rotación</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          <TextField type="date" label="Inicio" value={inicio} onChange={(e) => setInicio(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} />
          <TextField type="date" label="Fin" value={fin} onChange={(e) => setFin(e.target.value)} helperText="Vacío = sin fecha de término" slotProps={{ inputLabel: { shrink: true } }} />
          {confirmar && <Alert severity="warning" sx={{ fontSize: '0.78rem' }}>Se borrará el periodo y quién ocupaba cada posición en él. Presiona Eliminar otra vez para confirmar.</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2, justifyContent: 'space-between' }}>
        <Button color="error" disabled={guardando} onClick={() => (confirmar ? onEliminar() : setConfirmar(true))}>Eliminar</Button>
        <Stack direction="row" spacing={1}>
          <Button onClick={onClose} sx={{ color: C.muted }}>Cancelar</Button>
          <Button variant="contained" disableElevation disabled={guardando || !inicio} onClick={() => onGuardar({ fechaInicio: inicio, fechaFin: fin || null })} sx={{ bgcolor: C.navy }}>Guardar</Button>
        </Stack>
      </DialogActions>
    </Dialog>
  );
}

/* ===================== Página ===================== */
function TurnosPage({ tipo }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const vista = ['rotacion', 'actividades'].includes(searchParams.get('vista')) ? searchParams.get('vista') : 'semana';
  const { preferences } = usePreferences();
  const locale = preferences?.idioma === 'en-US' ? 'en-US' : 'es-MX';

  const [datos, setDatos] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [sinMigracion, setSinMigracion] = useState(false);
  const [recarga, setRecarga] = useState(0);
  const [ahora, setAhora] = useState(() => dayjs());
  const [mensaje, setMensaje] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const [celda, setCelda] = useState(null);
  const [periodoEdit, setPeriodoEdit] = useState(null);

  useEffect(() => {
    let vigente = true;
    api.get('/rotacion', { params: { tipo } }).then(
      (res) => {
        if (!vigente) return;
        setDatos(res.data);
        setError('');
        setSinMigracion(false);
        setCargando(false);
      },
      (err) => {
        if (!vigente) return;
        setSinMigracion(Boolean(err?.response?.data?.sinMigracion));
        setError(mensajeError(err, 'No fue posible cargar los turnos por posición.'));
        setCargando(false);
      },
    );
    return () => { vigente = false; };
  }, [recarga, tipo]);

  // La línea de "ahora" y los estados se actualizan cada minuto (sin pedir datos)
  useEffect(() => {
    const id = setInterval(() => setAhora(dayjs()), 60000);
    return () => clearInterval(id);
  }, []);

  const equipos = useMemo(() => datos?.equipos || [], [datos]);
  const idEquipo = Number(searchParams.get('equipo')) || equipos[0]?.id;
  const sinEquipos = !cargando && !error && datos && !equipos.length;
  const equipo = equipos.find((e) => e.id === idEquipo) || equipos[0] || null;

  const setParam = (clave, valor) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (valor == null) next.delete(clave); else next.set(clave, String(valor));
      return next;
    }, { replace: true });
  };

  const hoyIso = ahora.format(ISO);
  const periodo = equipo ? periodoEn(equipo, hoyIso) : null;

  const k = useMemo(() => {
    if (!equipo) return null;
    const estados = equipo.posiciones.map((p) => ({ p, e: estadoPosicion(p, ahora) }));
    const enTurno = estados.filter((x) => x.e.clave === 'turno' || x.e.clave === 'comida');
    const enComida = estados.filter((x) => x.e.clave === 'comida');
    const d = dow(ahora);
    const conHorarioHoy = equipo.posiciones.filter((p) => p.horarios[d] || (p.horarios[diaAnterior(d)] && tramo(p.horarios[diaAnterior(d)]).fin > 1440)).length;
    const porHora = Array.from({ length: 24 }, (_, h) => cubrenHora(equipo.posiciones, d, h).length);
    const sinPersona = equipo.posiciones.filter((p) => !periodo?.asignaciones[p.id]?.nombre);
    const sinLigar = periodo ? Object.values(periodo.asignaciones).filter((a) => a.nombre && !a.idUsuario).length : 0;
    const fijas = equipo.posiciones.filter((p) => p.fija);
    const minimo = minimoPorHora(equipo.posiciones);
    return { enTurno, enComida, conHorarioHoy, porHora, sinPersona, sinLigar, fijas, minimo };
  }, [equipo, periodo, ahora]);

  const fmtCorto = (iso) => new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(dayjs(iso).toDate()).replace('.', '');

  const generar = async () => {
    if (!equipo) return;
    setOcupado(true);
    try {
      await api.post(`/rotacion/equipos/${equipo.id}/periodos`, {});
      setMensaje({ severity: 'success', text: 'Periodo generado con el orden de rotación.' });
      setRecarga((r) => r + 1);
    } catch (err) {
      setMensaje({ severity: 'error', text: mensajeError(err, 'No fue posible generar el periodo.') });
    } finally {
      setOcupado(false);
    }
  };

  const vincular = async () => {
    setOcupado(true);
    try {
      const res = await api.post('/rotacion/vincular');
      const n = res.data?.vinculados || 0;
      setMensaje({ severity: n ? 'success' : 'info', text: n ? `${n} ${n === 1 ? 'nombre ligado' : 'nombres ligados'} con su usuario.` : 'No se encontraron usuarios con esos nombres. Puedes elegirlos a mano en Rotación.' });
      setRecarga((r) => r + 1);
    } catch (err) {
      setMensaje({ severity: 'error', text: mensajeError(err, 'No fue posible ligar los usuarios.') });
    } finally {
      setOcupado(false);
    }
  };

  const guardarCelda = async (cuerpo) => {
    setOcupado(true);
    try {
      await api.put(`/rotacion/periodos/${celda.periodo.id}/posiciones/${celda.posicion.id}`, cuerpo);
      setCelda(null);
      setRecarga((r) => r + 1);
    } catch (err) {
      setMensaje({ severity: 'error', text: mensajeError(err, 'No fue posible guardar.') });
    } finally {
      setOcupado(false);
    }
  };

  const guardarPeriodo = async (cuerpo) => {
    setOcupado(true);
    try {
      await api.put(`/rotacion/periodos/${periodoEdit.id}`, cuerpo);
      setPeriodoEdit(null);
      setRecarga((r) => r + 1);
    } catch (err) {
      setMensaje({ severity: 'error', text: mensajeError(err, 'No fue posible guardar el periodo.') });
    } finally {
      setOcupado(false);
    }
  };

  const eliminarPeriodo = async () => {
    setOcupado(true);
    try {
      await api.delete(`/rotacion/periodos/${periodoEdit.id}`);
      setPeriodoEdit(null);
      setMensaje({ severity: 'success', text: 'Periodo eliminado.' });
      setRecarga((r) => r + 1);
    } catch (err) {
      setMensaje({ severity: 'error', text: mensajeError(err, 'No fue posible eliminar el periodo.') });
    } finally {
      setOcupado(false);
    }
  };

  const onEditarCelda = useCallback((p, pos) => setCelda({ periodo: p, posicion: pos }), []);

  const tabSx = (activa) => ({
    px: 0.25, pb: 0.75, mr: 3, border: 0, bgcolor: 'transparent', cursor: 'pointer', font: 'inherit',
    fontSize: '0.84rem', fontWeight: activa ? 700 : 500, color: activa ? C.navy : C.muted,
    borderBottom: `2px solid ${activa ? C.navy : 'transparent'}`,
  });

  const diasParaRotar = periodo?.fin ? dayjs(periodo.fin).add(1, 'day').diff(ahora.startOf('day'), 'day') : null;
  const minimoColor = k?.minimo ? (k.minimo.minimo === 0 ? C.red : k.minimo.minimo === 1 ? C.orange : C.green) : C.faint;

  return (
    <DashboardLayout>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, height: { lg: 'calc(100vh - 32px - var(--x-barra, 0px))' }, minHeight: { lg: 620 } }}>
        <Box sx={{ display: 'flex', alignItems: 'flex-end', borderBottom: `1px solid ${C.border}`, flexShrink: 0 }}>
          <Box component="button" type="button" onClick={() => setParam('vista', null)} sx={tabSx(vista === 'semana')}>Semana</Box>
          <Box component="button" type="button" onClick={() => setParam('vista', 'rotacion')} sx={tabSx(vista === 'rotacion')}>Rotación</Box>
          <Box component="button" type="button" onClick={() => setParam('vista', 'actividades')} sx={tabSx(vista === 'actividades')}>Actividades</Box>
          <Box sx={{ flex: 1 }} />
          {equipos.length > 0 && (
            <Select
              size="small" value={equipo?.id || ''} onChange={(e) => setParam('equipo', e.target.value)}
              sx={{ mb: 0.75, height: 30, fontSize: '0.78rem', bgcolor: '#FFFFFF', minWidth: 190, '& .MuiSelect-select': { py: 0.5 } }}
              renderValue={(v) => `Equipo: ${equipos.find((e) => e.id === v)?.nombre || ''}`}
            >
              {equipos.map((e) => <MenuItem key={e.id} value={e.id} sx={{ fontSize: '0.8rem' }}>{e.nombre}</MenuItem>)}
            </Select>
          )}
        </Box>

        {error && (
          <Alert severity={sinMigracion ? 'warning' : 'error'} icon={<ErrorOutlineOutlined />} sx={{ borderRadius: 2, flexShrink: 0 }}>
            {error}
          </Alert>
        )}
        {cargando && <Box sx={{ p: 6, display: 'grid', placeItems: 'center' }}><CircularProgress size={26} /></Box>}
        {sinEquipos && (
          <Box sx={{ ...cardSx, p: 6, display: 'grid', placeItems: 'center', textAlign: 'center', gap: 0.75 }}>
            <Typography sx={{ fontSize: '0.95rem', fontWeight: 700, color: C.text }}>
              {tipo === 'campo' ? 'Aún no hay turnos de ingenieros de campo registrados' : 'Aún no hay turnos de ingenieros de mesa registrados'}
            </Typography>
            <Typography sx={{ fontSize: '0.8rem', color: C.muted }}>Cuando se carguen sus equipos y posiciones, aquí aparecerán la semana, la rotación y las actividades.</Typography>
          </Box>
        )}

        {equipo && k && (
          <>
            <Box className="tira-kpi" sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', md: 'repeat(3, minmax(0, 1fr))', lg: 'repeat(5, minmax(0, 1fr)) minmax(0, 1.6fr)' }, gap: 1.25, flexShrink: 0 }}>
              <Kpi
                label="En turno ahora" value={k.enTurno.length} extra={`/ ${k.conHorarioHoy}`} color={C.green}
                serie={k.porHora} serieTitulo="Posiciones en turno por hora · hoy"
                foot={k.enComida.length ? `${k.enComida.length} en comida (posición ${k.enComida.map((x) => x.p.numero).join(', ')})` : 'Nadie en comida'}
              />
              <Kpi
                label="Periodo actual" value={periodo ? fmtCorto(periodo.inicio) : '—'} extra={periodo?.fin ? `– ${fmtCorto(periodo.fin)}` : null} color={C.blue}
                foot={!periodo ? 'Sin periodo vigente' : !equipo.ordenRotacion ? 'Turnos fijos' : diasParaRotar != null ? `Rota en ${diasParaRotar} ${diasParaRotar === 1 ? 'día' : 'días'} (${fmtCorto(dayjs(periodo.fin).add(1, 'day').format(ISO))})` : 'Sin fecha de término'}
              />
              <Kpi
                label="Posiciones" value={equipo.posiciones.length} color={C.purple}
                foot={equipo.ordenRotacion
                  ? `${equipo.posiciones.length - k.fijas.length} rotativas · ${k.fijas.length} ${k.fijas.length === 1 ? 'fija' : 'fijas'}${k.fijas.length ? ` (${k.fijas.map((p) => p.numero).join(' y ')})` : ''}`
                  : 'Todas fijas'}
              />
              <Kpi
                label="Mínimo por hora" value={k.minimo ? k.minimo.minimo : '—'} extra={k.minimo ? (k.minimo.minimo === 1 ? 'persona' : 'personas') : null} color={minimoColor}
                foot={k.minimo ? k.minimo.foot : 'Sin horarios'} footColor={!k.minimo ? C.muted : k.minimo.minimo === 0 ? C.redText : k.minimo.minimo === 1 ? C.orangeDark : C.muted}
              />
              <Kpi
                label="Sin persona" value={k.sinPersona.length} color={k.sinPersona.length ? C.orange : C.green}
                foot={!periodo ? 'Sin periodo vigente' : k.sinPersona.length ? `Posición ${k.sinPersona.map((p) => p.numero).join(', ')}` : 'Todas tienen persona este periodo'}
                footColor={k.sinPersona.length ? C.orangeDark : C.greenText}
              />
              <AccionesCard equipo={equipo} onGenerar={generar} onVincular={vincular} ocupado={ocupado} sinLigar={k.sinLigar} />
            </Box>

            {vista === 'semana' && (
              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1fr) 300px', xl: 'minmax(0, 1fr) 330px' }, gap: 1.25, flex: 1, minHeight: 0 }}>
                <SemanaPosiciones key={equipo.id} equipo={equipo} ahora={ahora} />
                <PanelHoy equipo={equipo} periodo={periodo} ahora={ahora} />
              </Box>
            )}
            {vista === 'rotacion' && (
              <TablaRotacion equipo={equipo} hoyIso={hoyIso} onEditarCelda={onEditarCelda} onEditarPeriodo={setPeriodoEdit} onGenerar={generar} ocupado={ocupado} />
            )}
            {vista === 'actividades' && (
              <Actividades key={equipo.id} equipo={equipo} actividades={datos.actividades} ahora={ahora} />
            )}
          </>
        )}
      </Box>

      {celda && (
        <DialogoCelda key={`${celda.periodo.id}-${celda.posicion.id}`} celda={celda} usuarios={datos?.usuarios || []} onClose={() => setCelda(null)} onGuardar={guardarCelda} guardando={ocupado} />
      )}
      {periodoEdit && (
        <DialogoPeriodo key={periodoEdit.id} periodo={periodoEdit} onClose={() => setPeriodoEdit(null)} onGuardar={guardarPeriodo} onEliminar={eliminarPeriodo} guardando={ocupado} />
      )}

      <Snackbar open={Boolean(mensaje)} autoHideDuration={3500} onClose={() => setMensaje(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}>
        {mensaje ? <Alert severity={mensaje.severity} onClose={() => setMensaje(null)} sx={{ fontSize: '0.8rem' }}>{mensaje.text}</Alert> : <span />}
      </Snackbar>
    </DashboardLayout>
  );
}

// Ingenieros de mesa o de campo: cada grupo tiene sus propios equipos; al cambiar de grupo la vista empieza de cero
export default function TurnosRuta() {
  const { tipo: tipoRuta } = useParams();
  const tipo = tipoRuta === 'campo' ? 'campo' : 'mesa';
  return <TurnosPage key={tipo} tipo={tipo} />;
}
