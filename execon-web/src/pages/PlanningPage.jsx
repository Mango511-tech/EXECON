import {
  AddOutlined,
  ChevronLeft,
  ChevronRight,
  CloseOutlined,
  DownloadOutlined,
  ErrorOutlineOutlined,
} from '@mui/icons-material';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Drawer,
  FormControl,
  IconButton,
  InputLabel,
  MenuItem,
  Select,
  Snackbar,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import dayjs from 'dayjs';
import 'dayjs/locale/es-mx';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import api from '../api/client';
import { AVATAR_COLORES, C, cardSx } from '../components/centro/tokens';
import { Avatar, Buscador, Etiqueta, Kpi, Segmentos, Titulo } from '../components/centro/ui';
import { usePreferences } from '../context/PreferencesContext';
import DashboardLayout from '../layouts/DashboardLayout';

dayjs.locale('es-mx');

/* ===================== Constantes ===================== */
const EMPTY_FORM = { agente: '', tipo: 'VACACIONES', fechaInicio: '', fechaFin: '', comentario: '' };

const TIPOS = {
  VACACIONES: { label: 'Vacaciones', color: C.blue, bg: '#E8F1FB' },
  PROYECTO: { label: 'Proyecto', color: C.orange, bg: '#FDF3E3' },
};

// Ancho fijo de la columna de nombres y de las columnas de totales
const COL_NOMBRE = 190;
const COL_TOTAL = 46;

const ISO = 'YYYY-MM-DD';

/* ===================== Utilidades ===================== */
function mensajeError(err, porDefecto) {
  return err?.response?.data?.message || porDefecto;
}

function nombreAgente(a) {
  return String(a?.nombre || a?.nombreCompleto || a?.nombre_completo || '').trim();
}

// Días que un evento ocupa dentro del mes visible (índices 0..n-1)
function rangoEnMes(evento, inicioMes, finMes) {
  const ini = dayjs(String(evento.fechaInicio).slice(0, 10));
  const fin = dayjs(String(evento.fechaFin).slice(0, 10));
  const desde = ini.isBefore(inicioMes) ? inicioMes : ini;
  const hasta = fin.isAfter(finMes) ? finMes : fin;
  if (hasta.isBefore(desde)) return null;
  return { desde: desde.diff(inicioMes, 'day'), dias: hasta.diff(desde, 'day') + 1, ini, fin };
}

// Un solo color neutro: en la app los niveles (alta/media/baja) solo existen como prioridad P1–P5.
function colorCobertura(disponibles, plantilla, finDeSemana) {
  if (finDeSemana) return '#D5DBE3';
  if (!plantilla) return C.track;
  return C.blue;
}

const btnSx = { height: 30, px: 1.25, fontWeight: 600, fontSize: '0.74rem', whiteSpace: 'nowrap', '& .MuiButton-startIcon': { mr: 0.5 } };
const selectSx = { height: 30, fontSize: '0.76rem', bgcolor: '#FFFFFF', minWidth: 112, '& .MuiSelect-select': { py: 0.5 } };
const leyendaSx = { display: 'flex', alignItems: 'center', gap: 0.5, fontSize: '0.66rem', color: C.muted, whiteSpace: 'nowrap' };

/* ===================== Tarjeta de acciones ===================== */
function AccionesCard({ mes, onPrev, onNext, onHoy, onNuevo, onExportar, exportando }) {
  return (
    <Box sx={{ ...cardSx, px: 1.5, py: 1.25, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 0.9, justifyContent: 'center' }}>
      <Stack direction="row" spacing={0.75}>
        <Button
          size="small" variant="contained" disableElevation onClick={onNuevo}
          startIcon={<AddOutlined sx={{ fontSize: 16 }} />}
          sx={{ ...btnSx, flex: 1, minWidth: 0, bgcolor: C.navy, '&:hover': { bgcolor: '#002642' } }}
        >
          Registrar ausencia
        </Button>
        <Button
          size="small" variant="outlined" onClick={onExportar} disabled={exportando}
          startIcon={exportando ? <CircularProgress size={12} /> : <DownloadOutlined sx={{ fontSize: 15 }} />}
          sx={{ ...btnSx, borderColor: C.border, color: C.navy }}
        >
          Exportar Excel
        </Button>
      </Stack>
      <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
        <IconButton size="small" onClick={onPrev} sx={{ border: `1px solid ${C.border}`, borderRadius: 1.5, width: 28, height: 28 }}><ChevronLeft fontSize="small" /></IconButton>
        <Typography noWrap sx={{ flex: 1, textAlign: 'center', fontWeight: 700, fontSize: '0.86rem', color: C.text }}>{mes}</Typography>
        <IconButton size="small" onClick={onNext} sx={{ border: `1px solid ${C.border}`, borderRadius: 1.5, width: 28, height: 28 }}><ChevronRight fontSize="small" /></IconButton>
        <Button size="small" variant="outlined" onClick={onHoy} sx={{ ...btnSx, height: 28, minWidth: 0, borderColor: C.border, color: C.navy }}>Hoy</Button>
      </Stack>
    </Box>
  );
}

/* ===================== Calendario ===================== */
function Calendario({ agentes, eventos, dias, inicioMes, finMes, hoyIdx, cobertura, plantilla, cargando, locale, selector }) {
  const [busqueda, setBusqueda] = useState('');
  const [tipo, setTipo] = useState('');

  const n = dias.length;
  const plantillaGrid = `${COL_NOMBRE}px repeat(${n}, minmax(0, 1fr)) ${COL_TOTAL}px ${COL_TOTAL}px ${COL_TOTAL + 6}px`;
  const fmtCorto = useMemo(() => new Intl.DateTimeFormat(locale, { day: '2-digit', month: 'short' }), [locale]);
  const fmtDia = useMemo(() => new Intl.DateTimeFormat(locale, { weekday: 'short' }), [locale]);

  const filas = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return agentes
      .filter((a) => !q || nombreAgente(a).toLowerCase().includes(q))
      .map((a, idx) => {
        const propios = eventos
          .filter((e) => Number(e.agenteId) === Number(a.id) && (!tipo || e.tipo === tipo))
          .map((e) => ({ ...e, rango: rangoEnMes(e, inicioMes, finMes) }))
          .filter((e) => e.rango);
        const vac = propios.filter((e) => e.tipo === 'VACACIONES').reduce((s, e) => s + e.rango.dias, 0);
        const proy = propios.filter((e) => e.tipo === 'PROYECTO').reduce((s, e) => s + e.rango.dias, 0);
        const fueraHoy = hoyIdx != null && propios.find((e) => hoyIdx >= e.rango.desde && hoyIdx < e.rango.desde + e.rango.dias);
        return { agente: a, color: AVATAR_COLORES[idx % AVATAR_COLORES.length], eventos: propios, vac, proy, fueraHoy };
      })
      .filter((f) => !tipo || f.eventos.length > 0);
  }, [agentes, eventos, busqueda, tipo, inicioMes, finMes, hoyIdx]);

  const th = { fontSize: '0.6rem', fontWeight: 700, letterSpacing: '0.05em', color: C.muted, textTransform: 'uppercase', textAlign: 'center' };
  const fondoDia = (d, i) => {
    const fin = d.day() === 0 || d.day() === 6;
    return { bgcolor: i === hoyIdx ? '#FDECEC' : fin ? '#F8FAFC' : 'transparent', borderLeft: `1px solid ${C.track}` };
  };

  return (
    <Box sx={{ ...cardSx, display: 'flex', flexDirection: 'column', minHeight: { xs: 480, lg: 0 }, flex: { lg: 1 }, overflow: 'hidden' }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', px: 2, py: 1.25, flexWrap: 'wrap', rowGap: 1 }}>
        <Titulo>Disponibilidad del mes</Titulo>
        {selector}
        <Box sx={{ flex: 1 }} />
        <Stack direction="row" spacing={1.5} sx={{ display: { xs: 'none', md: 'flex' } }}>
          <Box sx={leyendaSx}><Box sx={{ width: 10, height: 8, borderRadius: 0.5, bgcolor: C.blue }} />Vacaciones</Box>
          <Box sx={leyendaSx}><Box sx={{ width: 10, height: 8, borderRadius: 0.5, bgcolor: C.orange }} />Proyecto</Box>
        </Stack>
        <Select size="small" value={tipo} displayEmpty onChange={(e) => setTipo(e.target.value)} sx={selectSx}>
          <MenuItem value="">Tipo: todos</MenuItem>
          <MenuItem value="VACACIONES">Vacaciones</MenuItem>
          <MenuItem value="PROYECTO">Proyecto</MenuItem>
        </Select>
        <Buscador valor={busqueda} onChange={setBusqueda} placeholder="Buscar ISM/MESA" ancho={170} />
      </Stack>

      <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
        <Box sx={{ minWidth: 1000 }}>
          {/* Encabezado de días */}
          <Box sx={{ display: 'grid', gridTemplateColumns: plantillaGrid, alignItems: 'center', position: 'sticky', top: 0, zIndex: 3, bgcolor: C.soft, borderTop: `1px solid ${C.border}`, borderBottom: `1px solid ${C.border}`, py: 0.5 }}>
            <Typography sx={{ ...th, textAlign: 'left', pl: 2 }}>ISM / MESA</Typography>
            {dias.map((d, i) => {
              const finSemana = d.day() === 0 || d.day() === 6;
              return (
                <Box key={i} sx={{ textAlign: 'center', lineHeight: 1.1, color: i === hoyIdx ? C.redText : finSemana ? C.faint : C.text, bgcolor: i === hoyIdx ? '#FDECEC' : 'transparent', borderRadius: 1 }}>
                  <Typography sx={{ fontSize: '0.68rem', fontWeight: 700, color: 'inherit' }}>{d.date()}</Typography>
                  <Typography sx={{ fontSize: '0.54rem', fontWeight: 600, color: 'inherit', textTransform: 'uppercase' }}>{fmtDia.format(d.toDate()).replace('.', '').slice(0, 2)}</Typography>
                </Box>
              );
            })}
            <Typography sx={th}>Vac.</Typography>
            <Typography sx={th}>Proy.</Typography>
            <Typography sx={th}>Total</Typography>
          </Box>

          {/* Cobertura por día */}
          <Box sx={{ display: 'grid', gridTemplateColumns: plantillaGrid, alignItems: 'end', bgcolor: '#FBFCFD', borderBottom: `1px solid ${C.border}`, position: 'sticky', top: 37, zIndex: 2, height: 44 }}>
            <Box sx={{ pl: 2, alignSelf: 'center' }}>
              <Typography sx={{ fontSize: '0.72rem', fontWeight: 700, color: C.secondary }}>Disponibles</Typography>
              <Typography sx={{ fontSize: '0.6rem', color: C.faint }}>de {plantilla} ISM/MESA</Typography>
            </Box>
            {cobertura.map((c, i) => {
              const d = dias[i];
              const finSemana = d.day() === 0 || d.day() === 6;
              const alto = plantilla ? Math.max(3, (c / plantilla) * 24) : 0;
              return (
                <Tooltip key={i} title={`${fmtCorto.format(d.toDate())}: ${c} de ${plantilla} disponibles`}>
                  <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', height: '100%', pb: 0.5 }}>
                    <Typography sx={{ fontSize: '0.56rem', color: C.muted, lineHeight: 1.2 }}>{c}</Typography>
                    <Box sx={{ width: '55%', maxWidth: 14, height: alto, borderRadius: '2px 2px 0 0', bgcolor: colorCobertura(c, plantilla, finSemana) }} />
                  </Box>
                </Tooltip>
              );
            })}
            <Box /><Box /><Box />
          </Box>

          {cargando && (
            <Box sx={{ display: 'grid', placeItems: 'center', py: 6 }}><CircularProgress size={26} /></Box>
          )}
          {!cargando && filas.length === 0 && (
            <Typography sx={{ textAlign: 'center', py: 6, fontSize: '0.82rem', color: C.muted }}>
              {agentes.length === 0 ? 'No hay ISM/MESA activos registrados.' : 'Nadie coincide con el filtro.'}
            </Typography>
          )}

          {/* Una fila por ingeniero: días de fondo + barras de ausencia en la misma rejilla */}
          {!cargando && filas.map((f) => (
            <Box key={f.agente.id} sx={{ display: 'grid', gridTemplateColumns: plantillaGrid, gridTemplateRows: '38px', borderBottom: `1px solid ${C.track}`, '&:hover': { bgcolor: '#FBFCFD' } }}>
              <Stack direction="row" spacing={1} sx={{ gridColumn: 1, gridRow: 1, alignItems: 'center', pl: 2, minWidth: 0 }}>
                <Avatar nombre={nombreAgente(f.agente)} color={f.color} size={24} />
                <Box sx={{ minWidth: 0 }}>
                  <Typography noWrap sx={{ fontSize: '0.76rem', fontWeight: 600, color: C.text }}>{nombreAgente(f.agente)}</Typography>
                  {f.fueraHoy && (
                    <Typography noWrap sx={{ fontSize: '0.6rem', color: TIPOS[f.fueraHoy.tipo].color, fontWeight: 600 }}>
                      Fuera hoy · {TIPOS[f.fueraHoy.tipo].label.toLowerCase()}
                    </Typography>
                  )}
                </Box>
              </Stack>
              {dias.map((d, i) => (
                <Box key={i} sx={{ gridColumn: i + 2, gridRow: 1, ...fondoDia(d, i) }} />
              ))}
              {hoyIdx != null && (
                <Box sx={{ gridColumn: hoyIdx + 2, gridRow: 1, justifySelf: 'center', width: 2, bgcolor: C.red, opacity: 0.7, zIndex: 0 }} />
              )}
              {f.eventos.map((e) => {
                const t = TIPOS[e.tipo] || TIPOS.VACACIONES;
                return (
                  <Tooltip
                    key={e.id}
                    title={`${t.label} · ${fmtCorto.format(e.rango.ini.toDate())} – ${fmtCorto.format(e.rango.fin.toDate())}${e.comentario ? ` · ${e.comentario}` : ''}`}
                  >
                    <Box
                      sx={{
                        gridColumn: `${e.rango.desde + 2} / span ${e.rango.dias}`, gridRow: 1, alignSelf: 'center', zIndex: 1,
                        mx: '2px', height: 20, borderRadius: 1, bgcolor: t.color, color: '#FFFFFF', px: 0.75,
                        display: 'flex', alignItems: 'center', overflow: 'hidden', boxShadow: '0 1px 2px rgba(15,23,42,.15)',
                      }}
                    >
                      <Typography noWrap sx={{ fontSize: '0.62rem', fontWeight: 700, color: '#FFFFFF' }}>
                        {e.rango.dias >= 3 ? t.label : ''}
                      </Typography>
                    </Box>
                  </Tooltip>
                );
              })}
              <Typography sx={{ gridColumn: n + 2, gridRow: 1, alignSelf: 'center', textAlign: 'center', fontSize: '0.74rem', color: f.vac ? C.text : C.faint }}>{f.vac || '–'}</Typography>
              <Typography sx={{ gridColumn: n + 3, gridRow: 1, alignSelf: 'center', textAlign: 'center', fontSize: '0.74rem', color: f.proy ? C.text : C.faint }}>{f.proy || '–'}</Typography>
              <Box sx={{ gridColumn: n + 4, gridRow: 1, alignSelf: 'center', justifySelf: 'center' }}>
                <Box sx={{ px: 0.9, py: 0.1, borderRadius: 999, fontSize: '0.68rem', fontWeight: 700, bgcolor: f.vac + f.proy ? '#E8F1FB' : C.track, color: f.vac + f.proy ? C.blue : C.faint }}>
                  {f.vac + f.proy}
                </Box>
              </Box>
            </Box>
          ))}
        </Box>
      </Box>
    </Box>
  );
}

/* ===================== Calendario mensual ===================== */
const primerNombre = (nombre) => String(nombre || '').trim().split(/\s+/)[0] || '—';
const esFinDeSemana = (d) => d.day() === 0 || d.day() === 6;

function CalendarioMes({ dias, hoyIdx, fueraPorDia, cobertura, plantilla, cargando, diaSel, onElegir, locale, selector }) {
  const [busqueda, setBusqueda] = useState('');
  const q = busqueda.trim().toLowerCase();
  const huecos = (dias[0].day() + 6) % 7; // días del mes anterior en la primera semana (lunes a domingo)
  const semanas = Math.ceil((huecos + dias.length) / 7);
  const fmtLargo = useMemo(() => new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' }), [locale]);
  const fmtSemana = useMemo(() => new Intl.DateTimeFormat(locale, { weekday: 'short' }), [locale]);

  return (
    <Box sx={{ ...cardSx, display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: { xs: 560, lg: 0 }, overflow: 'hidden' }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', px: 2, py: 1.25, flexWrap: 'wrap', rowGap: 1 }}>
        <Titulo>Disponibilidad del mes</Titulo>
        {selector}
        <Box sx={{ flex: 1 }} />
        <Stack direction="row" spacing={1.5} sx={{ display: { xs: 'none', md: 'flex' } }}>
          <Box sx={leyendaSx}><Box sx={{ width: 10, height: 8, borderRadius: 0.5, bgcolor: C.blue }} />Vacaciones</Box>
          <Box sx={leyendaSx}><Box sx={{ width: 10, height: 8, borderRadius: 0.5, bgcolor: C.orange }} />Proyecto</Box>
        </Stack>
        <Buscador valor={busqueda} onChange={setBusqueda} placeholder="Buscar ISM/MESA" ancho={160} />
      </Stack>

      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', bgcolor: C.soft, borderTop: `1px solid ${C.border}`, borderBottom: `1px solid ${C.border}`, flexShrink: 0 }}>
        {Array.from({ length: 7 }, (_, i) => (
          <Typography key={i} sx={{ py: 0.5, textAlign: 'center', fontSize: '0.62rem', fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase', color: i > 4 ? C.faint : C.muted }}>
            {fmtSemana.format(dias[0].add(i - huecos, 'day').toDate()).replace('.', '')}
          </Typography>
        ))}
      </Box>

      {cargando ? (
        <Box sx={{ display: 'grid', placeItems: 'center', flex: 1, py: 6 }}><CircularProgress size={26} /></Box>
      ) : (
        <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto', display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gridTemplateRows: `repeat(${semanas}, minmax(74px, 1fr))` }}>
          {Array.from({ length: semanas * 7 }, (_, celda) => {
            const i = celda - huecos;
            const bordes = { borderRight: (celda + 1) % 7 ? `1px solid ${C.track}` : 0, borderBottom: `1px solid ${C.track}` };
            if (i < 0 || i >= dias.length) {
              return (
                <Box key={celda} sx={{ ...bordes, p: 0.75, bgcolor: '#FBFCFD' }}>
                  <Typography sx={{ fontSize: '0.74rem', color: '#CBD5E1' }}>{dias[0].add(i, 'day').date()}</Typography>
                </Box>
              );
            }
            const d = dias[i];
            const finde = esFinDeSemana(d);
            const elegido = i === diaSel;
            const fuera = fueraPorDia[i].filter((f) => !q || f.nombre.toLowerCase().includes(q));
            return (
              <Box
                key={celda} component="button" type="button" onClick={() => onElegir(i)} aria-pressed={elegido}
                aria-label={`${fmtLargo.format(d.toDate())}: ${finde ? '' : `${cobertura[i]} de ${plantilla} disponibles, `}${fueraPorDia[i].length} fuera`}
                sx={{
                  ...bordes, borderTop: 0, borderLeft: 0, font: 'inherit', textAlign: 'left', cursor: 'pointer', p: 0.75, minWidth: 0, overflow: 'hidden',
                  display: 'flex', flexDirection: 'column', gap: '3px', bgcolor: finde ? '#F4F6F9' : '#FFFFFF',
                  boxShadow: elegido ? `inset 0 0 0 2px ${C.navy}` : 'none',
                  '&:hover': { bgcolor: finde ? '#EEF2F6' : C.soft }, '&:focus-visible': { outline: `2px solid ${C.blue}`, outlineOffset: -2 },
                }}
              >
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', height: 20, flexShrink: 0 }}>
                  <Box sx={{ minWidth: 20, height: 20, borderRadius: '50%', display: 'grid', placeItems: 'center', fontSize: '0.76rem', fontWeight: 700, bgcolor: i === hoyIdx ? C.red : 'transparent', color: i === hoyIdx ? '#FFFFFF' : finde ? C.muted : C.text }}>
                    {d.date()}
                  </Box>
                  {!finde && <Typography noWrap sx={{ fontSize: '0.66rem', color: C.muted }}><b>{cobertura[i]}</b> de {plantilla}</Typography>}
                </Box>
                {!finde && (
                  <Box sx={{ width: '100%', height: 4, borderRadius: 2, bgcolor: C.track, flexShrink: 0, overflow: 'hidden' }}>
                    <Box sx={{ height: '100%', width: plantilla ? `${(cobertura[i] / plantilla) * 100}%` : 0, bgcolor: C.blue }} />
                  </Box>
                )}
                {fuera.slice(0, 2).map((f) => {
                  const t = TIPOS[f.tipo] || TIPOS.VACACIONES;
                  return (
                    <Typography key={f.id} noWrap title={`${f.nombre} · ${t.label}`} sx={{ width: '100%', flexShrink: 0, px: 0.6, borderRadius: 0.75, bgcolor: t.bg, color: f.tipo === 'PROYECTO' ? '#B45309' : t.color, fontSize: '0.64rem', fontWeight: 600, lineHeight: '16px' }}>
                      {primerNombre(f.nombre)} · {t.label}
                    </Typography>
                  );
                })}
                {fuera.length > 2 && <Typography sx={{ fontSize: '0.62rem', fontWeight: 600, color: C.muted, lineHeight: 1.1 }}>+{fuera.length - 2} más</Typography>}
              </Box>
            );
          })}
        </Box>
      )}
    </Box>
  );
}

function FilaAusencia({ f, locale }) {
  const t = TIPOS[f.tipo] || TIPOS.VACACIONES;
  const fmt = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' });
  const total = f.fin.diff(f.ini, 'day') + 1;
  const rango = total === 1 ? fmt.format(f.ini.toDate()) : `${fmt.format(f.ini.toDate())} – ${fmt.format(f.fin.toDate())}`;
  return (
    <Stack direction="row" spacing={1} sx={{ alignItems: 'center', py: 0.7, borderBottom: `1px solid ${C.track}` }}>
      <Avatar nombre={f.nombre} color={f.color} size={26} />
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Typography noWrap title={f.nombre} sx={{ fontSize: '0.78rem', fontWeight: 600, color: C.text }}>{f.nombre}</Typography>
        <Typography noWrap title={f.comentario || undefined} sx={{ fontSize: '0.68rem', color: C.muted }}>{rango} · {total} {total === 1 ? 'día' : 'días'}</Typography>
      </Box>
      <Box component="span" sx={{ px: 0.9, py: 0.2, borderRadius: 999, fontSize: '0.64rem', fontWeight: 700, whiteSpace: 'nowrap', bgcolor: t.bg, color: f.tipo === 'PROYECTO' ? '#B45309' : t.color }}>{t.label}</Box>
    </Stack>
  );
}

function PanelDia({ dia, disponibles, plantilla, fuera, proximas, onRegistrar, locale }) {
  const texto = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' }).format(dia.toDate());
  return (
    <Box sx={{ ...cardSx, px: 2, py: 1.5, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
      <Etiqueta>Día seleccionado</Etiqueta>
      <Typography sx={{ mt: 0.3, fontSize: '1rem', fontWeight: 700, color: C.text }}>{texto.charAt(0).toUpperCase() + texto.slice(1)}</Typography>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'baseline', mt: 1 }}>
        <Typography sx={{ fontSize: '2.1rem', fontWeight: 800, color: C.text, lineHeight: 1 }}>{disponibles}</Typography>
        <Typography sx={{ fontSize: '0.78rem', color: C.muted }}>de {plantilla} ISM/MESA disponibles</Typography>
      </Stack>
      <Box sx={{ mt: 0.9, height: 7, borderRadius: 4, bgcolor: C.track, overflow: 'hidden', flexShrink: 0 }}>
        <Box sx={{ height: '100%', width: plantilla ? `${(disponibles / plantilla) * 100}%` : 0, bgcolor: C.blue }} />
      </Box>
      <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto', mt: 1.5 }}>
        <Typography sx={{ fontSize: '0.76rem', fontWeight: 700, color: C.secondary }}>Fuera este día ({fuera.length})</Typography>
        {fuera.length === 0 && <Typography sx={{ py: 0.75, fontSize: '0.76rem', color: C.muted }}>Todos disponibles.</Typography>}
        {fuera.map((f) => <FilaAusencia key={f.id} f={f} locale={locale} />)}
        <Typography sx={{ mt: 1.75, fontSize: '0.76rem', fontWeight: 700, color: C.secondary }}>Próximas ausencias</Typography>
        {proximas.length === 0 && <Typography sx={{ py: 0.75, fontSize: '0.76rem', color: C.muted }}>Ninguna más este mes.</Typography>}
        {proximas.map((f) => <FilaAusencia key={f.id} f={f} locale={locale} />)}
      </Box>
      <Button size="small" variant="outlined" onClick={onRegistrar} startIcon={<AddOutlined sx={{ fontSize: 16 }} />} sx={{ ...btnSx, mt: 1.25, height: 34, flexShrink: 0, borderColor: C.border, color: C.navy }}>
        Registrar ausencia para este día
      </Button>
    </Box>
  );
}

/* ===================== Resumen por periodo ===================== */
function ResumenPeriodo({ onMensaje }) {
  const [inicio, setInicio] = useState(() => dayjs().startOf('month').format(ISO));
  const [fin, setFin] = useState(() => dayjs().endOf('month').format(ISO));
  const [consulta, setConsulta] = useState(() => ({ inicio: dayjs().startOf('month').format(ISO), fin: dayjs().endOf('month').format(ISO) }));
  const [filas, setFilas] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [exportando, setExportando] = useState(false);

  useEffect(() => {
    let vigente = true;
    api.get('/planeacion/resumen', { params: consulta }).then(
      (res) => { if (vigente) { setFilas(Array.isArray(res.data?.data) ? res.data.data : []); setCargando(false); } },
      (err) => { if (vigente) { setFilas([]); setCargando(false); onMensaje({ severity: 'error', text: mensajeError(err, 'No fue posible obtener el resumen de planeación.') }); } },
    );
    return () => { vigente = false; };
  }, [consulta, onMensaje]);

  const aplicar = () => {
    if (!inicio || !fin || fin < inicio) {
      onMensaje({ severity: 'error', text: 'Selecciona un periodo válido.' });
      return;
    }
    setCargando(true);
    setConsulta({ inicio, fin });
  };

  const exportar = async () => {
    setExportando(true);
    try {
      await descargarExcel(consulta.inicio, consulta.fin);
    } catch (err) {
      onMensaje({ severity: 'error', text: err.message });
    } finally {
      setExportando(false);
    }
  };

  const th = { fontSize: '0.62rem', fontWeight: 700, letterSpacing: '0.05em', color: C.muted, textTransform: 'uppercase', textAlign: 'left', px: 2, py: 0.9, bgcolor: C.soft, borderBottom: `1px solid ${C.border}`, position: 'sticky', top: 0 };
  const td = { px: 2, py: 0.8, fontSize: '0.8rem', color: C.secondary, borderBottom: `1px solid ${C.track}` };
  const fechaSx = { width: 160, '& .MuiOutlinedInput-root': { height: 30, fontSize: '0.78rem', bgcolor: '#FFFFFF' } };

  return (
    <Box sx={{ ...cardSx, display: 'flex', flexDirection: 'column', flex: { lg: 1 }, minHeight: { xs: 420, lg: 0 }, overflow: 'hidden' }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', px: 2, py: 1.25, flexWrap: 'wrap', rowGap: 1 }}>
        <Titulo sub="Días de vacaciones y proyecto de cada ISM/MESA en el periodo">Resumen por periodo</Titulo>
        <Box sx={{ flex: 1 }} />
        <TextField type="date" size="small" value={inicio} onChange={(e) => setInicio(e.target.value)} sx={fechaSx} />
        <Typography sx={{ color: C.faint, fontSize: '0.8rem' }}>a</Typography>
        <TextField type="date" size="small" value={fin} onChange={(e) => setFin(e.target.value)} sx={fechaSx} />
        <Button size="small" variant="outlined" onClick={aplicar} sx={{ ...btnSx, borderColor: C.border, color: C.navy }}>Aplicar</Button>
        <Button
          size="small" variant="contained" disableElevation onClick={exportar} disabled={exportando}
          startIcon={exportando ? <CircularProgress size={12} color="inherit" /> : <DownloadOutlined sx={{ fontSize: 15 }} />}
          sx={{ ...btnSx, bgcolor: '#0E9F6E', '&:hover': { bgcolor: '#067A55' } }}
        >
          Exportar a Excel
        </Button>
      </Stack>
      <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
        <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              <Box component="th" sx={th}>ISM / MESA</Box>
              <Box component="th" sx={{ ...th, textAlign: 'center' }}>Días vacaciones</Box>
              <Box component="th" sx={{ ...th, textAlign: 'center' }}>Días en proyecto</Box>
              <Box component="th" sx={{ ...th, textAlign: 'center' }}>Total días fuera</Box>
            </tr>
          </thead>
          <tbody>
            {!cargando && filas.map((r, idx) => (
              <tr key={r.id}>
                <Box component="td" sx={td}>
                  <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center' }}>
                    <Avatar nombre={r.nombre} color={AVATAR_COLORES[idx % AVATAR_COLORES.length]} size={26} />
                    <Typography sx={{ fontSize: '0.8rem', fontWeight: 600, color: C.text }}>{r.nombre}</Typography>
                  </Stack>
                </Box>
                <Box component="td" sx={{ ...td, textAlign: 'center' }}>{r.vacaciones}</Box>
                <Box component="td" sx={{ ...td, textAlign: 'center' }}>{r.proyecto}</Box>
                <Box component="td" sx={{ ...td, textAlign: 'center' }}>
                  <Box component="span" sx={{ px: 1, py: 0.2, borderRadius: 999, fontSize: '0.7rem', fontWeight: 700, bgcolor: r.total ? '#E8F1FB' : C.track, color: r.total ? C.blue : C.faint }}>
                    {r.total} {Number(r.total) === 1 ? 'día' : 'días'}
                  </Box>
                </Box>
              </tr>
            ))}
          </tbody>
        </Box>
        {cargando && <Box sx={{ display: 'grid', placeItems: 'center', py: 6 }}><CircularProgress size={26} /></Box>}
        {!cargando && filas.length === 0 && (
          <Typography sx={{ textAlign: 'center', py: 6, fontSize: '0.82rem', color: C.muted }}>No hay información para este periodo.</Typography>
        )}
      </Box>
    </Box>
  );
}

async function descargarExcel(inicio, fin) {
  try {
    const res = await api.get('/planeacion/exportar', { params: { inicio, fin }, responseType: 'blob' });
    const disposition = res.headers?.['content-disposition'];
    const nombre = disposition?.match(/filename="?([^"]+)"?/i)?.[1] || `planeacion_${inicio}_${fin}.xlsx`;
    const url = URL.createObjectURL(res.data);
    const link = document.createElement('a');
    link.href = url;
    link.download = nombre;
    link.click();
    URL.revokeObjectURL(url);
  } catch {
    throw new Error('No fue posible exportar la planeación a Excel.');
  }
}

/* ===================== Panel lateral: registrar ausencia ===================== */
function PanelRegistro({ abierto, onClose, agentes, onGuardado, onMensaje, fecha }) {
  const [form, setForm] = useState({ ...EMPTY_FORM, fechaInicio: fecha, fechaFin: fecha });
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const cambiar = (campo) => (e) => setForm((f) => ({ ...f, [campo]: e.target.value }));

  const guardar = async (e) => {
    e.preventDefault();
    if (!form.agente || !form.fechaInicio || !form.fechaFin) {
      setError('Completa ISM/MESA, fecha de inicio y fecha de fin.');
      return;
    }
    if (form.fechaFin < form.fechaInicio) {
      setError('La fecha de fin no puede ser anterior a la fecha de inicio.');
      return;
    }
    setGuardando(true);
    setError('');
    try {
      const res = await api.post('/planeacion', {
        agenteId: Number(form.agente),
        tipo: form.tipo,
        fechaInicio: form.fechaInicio,
        fechaFin: form.fechaFin,
        comentario: form.comentario.trim(),
      });
      onMensaje({ severity: 'success', text: res.data?.message || 'Planeación registrada correctamente.' });
      setForm(EMPTY_FORM);
      onGuardado();
      onClose();
    } catch (err) {
      setError(mensajeError(err, 'No fue posible guardar el registro de planeación.'));
    } finally {
      setGuardando(false);
    }
  };

  const tipoBtn = (clave) => ({
    flex: 1, border: 0, cursor: 'pointer', font: 'inherit', height: 32, borderRadius: 1.5, fontSize: '0.8rem', fontWeight: 700,
    bgcolor: form.tipo === clave ? '#FFFFFF' : 'transparent', color: form.tipo === clave ? TIPOS[clave].color : C.muted,
    boxShadow: form.tipo === clave ? '0 1px 2px rgba(15,23,42,.12)' : 'none',
  });

  return (
    <Drawer anchor="right" open={abierto} onClose={onClose} slotProps={{ paper: { sx: { width: { xs: '100%', sm: 380 } } } }}>
      <Box component="form" onSubmit={guardar} sx={{ p: 2.5, display: 'flex', flexDirection: 'column', gap: 2, height: '100%' }}>
        <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
          <Titulo sub="Vacaciones o asignación a proyecto">Registrar ausencia</Titulo>
          <IconButton size="small" onClick={onClose}><CloseOutlined fontSize="small" /></IconButton>
        </Stack>
        {error && <Alert severity="error" sx={{ fontSize: '0.78rem' }}>{error}</Alert>}
        <FormControl size="small" fullWidth>
          <InputLabel id="agente-label">ISM / MESA</InputLabel>
          <Select labelId="agente-label" label="ISM / MESA" value={form.agente} onChange={cambiar('agente')}>
            {agentes.map((a) => <MenuItem key={a.id} value={a.id}>{nombreAgente(a)}</MenuItem>)}
          </Select>
        </FormControl>
        <Stack direction="row" sx={{ bgcolor: '#F1F4F8', borderRadius: 2, p: 0.4 }}>
          {Object.keys(TIPOS).map((k) => (
            <Box key={k} component="button" type="button" onClick={() => setForm((f) => ({ ...f, tipo: k }))} sx={tipoBtn(k)}>{TIPOS[k].label}</Box>
          ))}
        </Stack>
        <Stack direction="row" spacing={1.5}>
          <TextField type="date" size="small" label="Fecha inicio" value={form.fechaInicio} onChange={cambiar('fechaInicio')} fullWidth slotProps={{ inputLabel: { shrink: true } }} />
          <TextField type="date" size="small" label="Fecha fin" value={form.fechaFin} onChange={cambiar('fechaFin')} fullWidth slotProps={{ inputLabel: { shrink: true } }} />
        </Stack>
        <TextField size="small" label="Comentario" placeholder="Motivo o referencia del periodo" value={form.comentario} onChange={cambiar('comentario')} multiline rows={3} fullWidth />
        <Box sx={{ flex: 1 }} />
        <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
          <Button onClick={onClose} sx={{ textTransform: 'none', color: C.muted, fontWeight: 700 }}>Cancelar</Button>
          <Button type="submit" variant="contained" disableElevation disabled={guardando}
            sx={{ bgcolor: C.navy, textTransform: 'none', fontWeight: 700, '&:hover': { bgcolor: '#002642' } }}>
            {guardando ? <CircularProgress size={18} color="inherit" /> : 'Guardar registro'}
          </Button>
        </Stack>
      </Box>
    </Drawer>
  );
}

/* ===================== Página ===================== */
function PlanningPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const vista = searchParams.get('vista') === 'resumen' ? 'resumen' : 'calendario';
  const { preferences } = usePreferences();
  const locale = preferences?.idioma === 'en-US' ? 'en-US' : 'es-MX';

  const [agentes, setAgentes] = useState([]);
  const [eventos, setEventos] = useState([]);
  const [cargandoAgentes, setCargandoAgentes] = useState(true);
  const [cargandoEventos, setCargandoEventos] = useState(true);
  const [errorCarga, setErrorCarga] = useState('');
  const [mes, setMes] = useState(() => dayjs().startOf('month'));
  const [panel, setPanel] = useState({ abierto: false, n: 0, fecha: '' }); // n cambia en cada apertura para empezar el formulario limpio
  const [modo, setModo] = useState('mes'); // mes | persona
  const [diaElegido, setDiaElegido] = useState(null); // índice del día · null = hoy (o el día 1 en otro mes)
  const [exportando, setExportando] = useState(false);
  const [mensaje, setMensaje] = useState(null);
  const [recarga, setRecarga] = useState(0);

  const inicioMes = mes;
  const finMes = useMemo(() => mes.endOf('month').startOf('day'), [mes]);
  const dias = useMemo(() => Array.from({ length: mes.daysInMonth() }, (_, i) => mes.add(i, 'day')), [mes]);
  const hoy = dayjs().startOf('day');
  const hoyIdx = hoy.isSame(mes, 'month') ? hoy.date() - 1 : null;

  useEffect(() => {
    let vigente = true;
    api.get('/ingenieros').then(
      (res) => {
        if (!vigente) return;
        const lista = Array.isArray(res.data?.data) ? res.data.data : [];
        setAgentes([...lista].sort((a, b) => nombreAgente(a).localeCompare(nombreAgente(b))));
        setCargandoAgentes(false);
      },
      (err) => {
        if (!vigente) return;
        setCargandoAgentes(false);
        setErrorCarga(mensajeError(err, 'No fue posible cargar los ISM/MESA.'));
      },
    );
    return () => { vigente = false; };
  }, []);

  useEffect(() => {
    let vigente = true;
    api.get('/planeacion', { params: { inicio: mes.format(ISO), fin: mes.endOf('month').format(ISO) } }).then(
      (res) => {
        if (!vigente) return;
        setEventos(Array.isArray(res.data?.data) ? res.data.data : []);
        setCargandoEventos(false);
      },
      (err) => {
        if (!vigente) return;
        setEventos([]);
        setCargandoEventos(false);
        setErrorCarga(mensajeError(err, 'No fue posible cargar los registros de planeación.'));
      },
    );
    return () => { vigente = false; };
  }, [mes, recarga]);

  const cambiarMes = (nuevo) => {
    setDiaElegido(null);
    // El mismo mes no vuelve a pedir datos
    if (nuevo.isSame(mes, 'month')) return;
    setCargandoEventos(true);
    setMes(nuevo.startOf('month'));
  };

  const setVista = (v) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (v === 'resumen') next.set('vista', 'resumen'); else next.delete('vista');
      return next;
    }, { replace: true });
  };

  // Ausencias por día del mes (solo ISM/MESA activos que aparecen en el calendario)
  const idsAgentes = useMemo(() => new Set(agentes.map((a) => Number(a.id))), [agentes]);
  const porDia = useMemo(() => {
    const vac = dias.map(() => new Set());
    const proy = dias.map(() => new Set());
    eventos.forEach((e) => {
      if (!idsAgentes.has(Number(e.agenteId))) return;
      const r = rangoEnMes(e, inicioMes, finMes);
      if (!r) return;
      for (let i = r.desde; i < r.desde + r.dias; i += 1) (e.tipo === 'PROYECTO' ? proy : vac)[i].add(Number(e.agenteId));
    });
    return dias.map((_, i) => ({ vac: vac[i].size, proy: proy[i].size, fuera: new Set([...vac[i], ...proy[i]]).size }));
  }, [eventos, dias, idsAgentes, inicioMes, finMes]);

  // Ausencias del mes con nombre, color y los días que cubren
  const ausencias = useMemo(() => eventos.flatMap((e) => {
    const idx = agentes.findIndex((a) => Number(a.id) === Number(e.agenteId));
    const rango = idx < 0 ? null : rangoEnMes(e, inicioMes, finMes);
    if (!rango) return [];
    return [{ id: e.id, tipo: e.tipo, comentario: e.comentario, nombre: nombreAgente(agentes[idx]), color: AVATAR_COLORES[idx % AVATAR_COLORES.length], desde: rango.desde, hasta: rango.desde + rango.dias - 1, ini: rango.ini, fin: rango.fin }];
  }), [eventos, agentes, inicioMes, finMes]);
  const fueraPorDia = useMemo(() => dias.map((_, i) => ausencias.filter((a) => a.desde <= i && i <= a.hasta)), [dias, ausencias]);
  const diaSel = Math.min(diaElegido ?? hoyIdx ?? 0, dias.length - 1);
  const proximas = useMemo(() => ausencias.filter((a) => a.desde > diaSel).sort((a, b) => a.desde - b.desde), [ausencias, diaSel]);

  const plantilla = agentes.length;
  const cobertura = porDia.map((d) => Math.max(0, plantilla - d.fuera));

  // Indicadores
  const k = useMemo(() => {
    const fueraHoy = hoyIdx != null ? porDia[hoyIdx].fuera : null;
    const nombresHoy = hoyIdx != null
      ? eventos.filter((e) => { const r = rangoEnMes(e, inicioMes, finMes); return r && hoyIdx >= r.desde && hoyIdx < r.desde + r.dias; })
        .map((e) => e.agente?.split(' ')[0]).filter(Boolean)
      : [];
    const diasVac = porDia.reduce((s, d) => s + d.vac, 0);
    const diasProy = porDia.reduce((s, d) => s + d.proy, 0);
    const personasVac = new Set(eventos.filter((e) => e.tipo === 'VACACIONES' && idsAgentes.has(Number(e.agenteId))).map((e) => Number(e.agenteId))).size;
    // Semana actual (o la primera del mes si se ve otro mes)
    const base = hoyIdx != null ? hoyIdx : 0;
    const semana = porDia.slice(Math.max(0, base - ((dias[base].day() + 6) % 7)), Math.max(0, base - ((dias[base].day() + 6) % 7)) + 7);
    const proyectoSemana = Math.max(0, ...semana.map((d) => d.proy));
    // Día hábil del mes con menos disponibles
    let minimo = null;
    dias.forEach((d, i) => {
      if (esFinDeSemana(d)) return;
      if (minimo == null || cobertura[i] < minimo.valor) minimo = { valor: cobertura[i], dia: d };
    });
    return { fueraHoy, nombresHoy, diasVac, diasProy, personasVac, proyectoSemana, minimo };
  }, [porDia, hoyIdx, eventos, idsAgentes, inicioMes, finMes, dias, cobertura]);

  const fmtDiaMes = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short' });
  const textoMes = `${new Intl.DateTimeFormat(locale, { month: 'long' }).format(mes.toDate())} ${mes.year()}`;
  const nombreMes = textoMes.charAt(0).toUpperCase() + textoMes.slice(1);
  const hastaHoy = (serie) => (hoyIdx != null ? serie.slice(0, hoyIdx + 1) : serie);
  const colorMinimo = k.minimo ? C.navy : C.faint;

  const exportarMes = async () => {
    setExportando(true);
    try {
      await descargarExcel(mes.format(ISO), mes.endOf('month').format(ISO));
    } catch (err) {
      setMensaje({ severity: 'error', text: err.message });
    } finally {
      setExportando(false);
    }
  };

  const abrirPanel = (fecha = '') => setPanel((ant) => ({ abierto: true, n: ant.n + 1, fecha }));
  const selector = <Segmentos valor={modo} onChange={setModo} opciones={[['mes', 'Mes'], ['persona', 'Por persona']]} />;
  const onMensaje = useCallback((m) => setMensaje(m), []);

  const tabSx = (activa) => ({
    px: 0.25, pb: 0.75, mr: 3, border: 0, bgcolor: 'transparent', cursor: 'pointer', font: 'inherit',
    fontSize: '0.84rem', fontWeight: activa ? 700 : 500, color: activa ? C.navy : C.muted,
    borderBottom: `2px solid ${activa ? C.navy : 'transparent'}`,
  });

  return (
    <DashboardLayout>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, height: { lg: 'calc(100vh - 32px)' }, minHeight: { lg: 620 } }}>
        <Box sx={{ display: 'flex', borderBottom: `1px solid ${C.border}`, flexShrink: 0 }}>
          <Box component="button" type="button" onClick={() => setVista('calendario')} sx={tabSx(vista === 'calendario')}>Calendario</Box>
          <Box component="button" type="button" onClick={() => setVista('resumen')} sx={tabSx(vista === 'resumen')}>Resumen por periodo</Box>
        </Box>

        {errorCarga && (
          <Alert severity="error" icon={<ErrorOutlineOutlined />} onClose={() => setErrorCarga('')} sx={{ borderRadius: 2, flexShrink: 0 }}>
            {errorCarga}
          </Alert>
        )}

        {vista === 'resumen' ? (
          <ResumenPeriodo onMensaje={onMensaje} />
        ) : (
          <>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', md: 'repeat(3, minmax(0, 1fr))', lg: 'repeat(5, minmax(0, 1fr)) minmax(0, 1.9fr)' }, gap: 1.25, flexShrink: 0 }}>
              <Kpi
                label="Fuera hoy" value={k.fueraHoy ?? '—'} extra={k.fueraHoy != null ? `/ ${plantilla}` : null} color={C.blue}
                serie={hastaHoy(porDia.map((d) => d.fuera))} serieTitulo="Fuera por día · este mes"
                foot={k.fueraHoy == null ? 'Viendo otro mes' : k.nombresHoy.length ? k.nombresHoy.join(', ') : 'Todos disponibles'}
              />
              <Kpi
                label="Vacaciones" value={k.diasVac} extra="días" color={C.blue}
                serie={porDia.map((d) => d.vac)} serieTitulo="En vacaciones por día · este mes"
                foot={`${k.personasVac} ${k.personasVac === 1 ? 'persona' : 'personas'} · en el mes`}
              />
              <Kpi
                label="En proyecto" value={k.proyectoSemana} color={C.orange}
                serie={porDia.map((d) => d.proy)} serieTitulo="En proyecto por día · este mes"
                foot={hoyIdx != null ? 'Esta semana' : 'Primera semana del mes'}
              />
              <Kpi
                label="Menos disponibles" value={k.minimo ? k.minimo.valor : '—'} extra={k.minimo ? `/ ${plantilla}` : null} color={colorMinimo === C.brandGreen ? C.green : colorMinimo}
                serie={cobertura} serieTitulo="Disponibles por día · este mes"
                foot={k.minimo ? fmtDiaMes.format(k.minimo.dia.toDate()) : 'Sin días hábiles'}
                footColor={colorMinimo === C.red ? C.redText : C.muted}
              />
              <Kpi
                label="Días fuera" value={k.diasVac + k.diasProy} color={C.purple}
                serie={porDia.map((d) => d.fuera)} serieTitulo="Personas fuera por día · este mes"
                foot="Vacaciones + proyecto · mes"
              />
              <AccionesCard
                mes={nombreMes}
                onPrev={() => cambiarMes(mes.subtract(1, 'month'))}
                onNext={() => cambiarMes(mes.add(1, 'month'))}
                onHoy={() => cambiarMes(dayjs())}
                onNuevo={() => abrirPanel()}
                onExportar={exportarMes}
                exportando={exportando}
              />
            </Box>

            {modo === 'persona' ? (
              <Calendario
                agentes={agentes} eventos={eventos} dias={dias} inicioMes={inicioMes} finMes={finMes}
                hoyIdx={hoyIdx} cobertura={cobertura} plantilla={plantilla}
                cargando={cargandoAgentes || cargandoEventos} locale={locale} selector={selector}
              />
            ) : (
              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1fr) 290px', xl: 'minmax(0, 1fr) 340px' }, gap: 1.5, flex: { lg: 1 }, minHeight: { lg: 0 } }}>
                <CalendarioMes
                  dias={dias} hoyIdx={hoyIdx} fueraPorDia={fueraPorDia} cobertura={cobertura} plantilla={plantilla}
                  cargando={cargandoAgentes || cargandoEventos} diaSel={diaSel} onElegir={setDiaElegido} locale={locale} selector={selector}
                />
                <PanelDia
                  dia={dias[diaSel]} disponibles={cobertura[diaSel]} plantilla={plantilla} fuera={fueraPorDia[diaSel]} proximas={proximas}
                  onRegistrar={() => abrirPanel(dias[diaSel].format(ISO))} locale={locale}
                />
              </Box>
            )}
          </>
        )}
      </Box>

      <PanelRegistro
        key={panel.n}
        fecha={panel.fecha}
        abierto={panel.abierto}
        onClose={() => setPanel((ant) => ({ ...ant, abierto: false }))}
        agentes={agentes}
        onGuardado={() => { setCargandoEventos(true); setRecarga((r) => r + 1); }}
        onMensaje={onMensaje}
      />

      <Snackbar open={Boolean(mensaje)} autoHideDuration={3500} onClose={() => setMensaje(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}>
        {mensaje ? <Alert severity={mensaje.severity} onClose={() => setMensaje(null)} sx={{ fontSize: '0.8rem' }}>{mensaje.text}</Alert> : <span />}
      </Snackbar>
    </DashboardLayout>
  );
}

export default PlanningPage;
