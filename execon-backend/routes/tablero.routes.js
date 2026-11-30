/*
  TABLERO DEL SUPERVISOR (una petición por pestaña)

  GET /api/tablero/filtros       Catálogos para la barra de filtros (plazas e ingenieros).
  GET /api/tablero/en-vivo       Estatus actual del personal e incidentes abiertos.
  GET /api/tablero/ingenieros    Productividad y jornada por ingeniero en el periodo.
  GET /api/tablero/incidentes    Incidentes/Onsites del periodo, agrupados y en lista.
  GET /api/tablero/tendencias    Serie diaria: incidentes, MTTR, disponibilidad y horas.
  GET /api/tablero/cobertura     Turnos de hoy, personal sin turno y ausencias planeadas.

  Filtros comunes (query string, todos opcionales):
    desde, hasta  YYYY-MM-DD (por omisión: últimos 7 días; en cobertura, hoy + 13 días)
    plaza         texto exacto de la plaza del incidente
    ism           id del ingeniero
    estatus       PENDIENTE | EN ATENCION | FINALIZADO   (solo incidentes)
    prioridad     P1..P5                                 (solo incidentes)

  Todas las consultas leen tablas base (usuarios, registros_jornada, incidentes,
  planeacion_eventos, turnos, asignaciones_turno) para que los filtros sí se apliquen.

  Fechas de incidentes (migración 002):
    creado      -> creado_en
    atendido    -> inicio_atencion (cuando el ISM lo toma)
    cerrado     -> finalizado_en; para registros anteriores a la migración se usa creado_en
    duracion    -> duracion_minutos, o finalizado_en - inicio_atencion si no se guardó
*/

const express = require('express');
const pool = require('../db/pool');
const verificarToken = require('../middleware/auth');
const { permitirRoles } = require('../middleware/auth');

const router = express.Router();
router.use(verificarToken, permitirRoles('admin', 'supervisor'));

const JORNADA_MINUTOS = 9 * 60;
const MAX_DIAS = 186;

const ES_INGENIERO = `LOWER(TRIM(u.rol::text)) IN ('ism/mesa', 'ism_mesa', 'ingeniero') AND u.activo = TRUE`;

// Normaliza estatus/plaza/prioridad de incidentes una sola vez.
const CTE_INCIDENTES = `
  inc AS (
    SELECT
      i.id,
      COALESCE(i.folio, 'INC-' || i.id::text) AS folio,
      COALESCE(i.resumen, i.descripcion, 'Sin resumen') AS resumen,
      COALESCE(NULLIF(TRIM(i.plaza), ''), 'Sin plaza') AS plaza,
      COALESCE(NULLIF(TRIM(i.nombre_sitio), ''), NULLIF(TRIM(i.plaza), ''), 'Sin ubicación') AS ubicacion,
      COALESCE(NULLIF(TRIM(i.compania), ''), NULLIF(TRIM(i.cliente_nombre), ''), 'Sin compañía') AS compania,
      COALESCE(NULLIF(UPPER(TRIM(i.prioridad)), ''), 'P3') AS prioridad,
      CASE
        WHEN UPPER(TRIM(COALESCE(i.estatus, ''))) IN ('ASIGNADO', 'EN ATENCION', 'EN ATENCIÓN') THEN 'EN ATENCION'
        WHEN UPPER(TRIM(COALESCE(i.estatus, ''))) = 'FINALIZADO' THEN 'FINALIZADO'
        ELSE 'PENDIENTE'
      END AS estatus,
      COALESCE(i.creado_en, NOW()) AS creado,
      i.inicio_atencion AS atendido,
      CASE
        WHEN UPPER(TRIM(COALESCE(i.estatus, ''))) = 'FINALIZADO' THEN COALESCE(i.finalizado_en, i.creado_en, NOW())
      END AS cerrado,
      COALESCE(
        NULLIF(i.duracion_minutos, 0),
        CASE WHEN i.finalizado_en IS NOT NULL
             THEN ROUND(EXTRACT(EPOCH FROM (i.finalizado_en - COALESCE(i.inicio_atencion, i.creado_en))) / 60)::int
        END
      ) AS duracion,
      CASE WHEN i.inicio_atencion IS NOT NULL AND i.creado_en IS NOT NULL
           THEN GREATEST(0, ROUND(EXTRACT(EPOCH FROM (i.inicio_atencion - i.creado_en)) / 60))::int
      END AS respuesta,
      i.id_ism_asignado AS id_ism
    FROM public.incidentes i
  )
`;

/* ===================== Utilidades ===================== */

const esFecha = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !Number.isNaN(new Date(`${v}T00:00:00Z`).getTime());

function sumarDias(fecha, dias) {
  const d = new Date(`${fecha}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

function hoyLocal() {
  // Fecha local del servidor (Monterrey), no UTC.
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

/**
 * Lee y valida los filtros. Devuelve null y responde 400 si son inválidos.
 * defaultDesde/defaultHasta son desplazamientos en días respecto a hoy.
 */
function leerFiltros(req, res, { defaultDesde = -6, defaultHasta = 0 } = {}) {
  const hoy = hoyLocal();
  let desde = esFecha(req.query.desde) ? req.query.desde : sumarDias(hoy, defaultDesde);
  let hasta = esFecha(req.query.hasta) ? req.query.hasta : sumarDias(hoy, defaultHasta);
  if (hasta < desde) [desde, hasta] = [hasta, desde];

  const dias = Math.round((new Date(`${hasta}T00:00:00Z`) - new Date(`${desde}T00:00:00Z`)) / 86400000) + 1;
  if (dias > MAX_DIAS) {
    res.status(400).json({ success: false, message: `El periodo no puede superar ${MAX_DIAS} días.` });
    return null;
  }

  const plaza = String(req.query.plaza || '').trim() || null;
  const ismNum = Number(req.query.ism);
  const ism = Number.isSafeInteger(ismNum) && ismNum > 0 ? ismNum : null;
  const estatusRaw = String(req.query.estatus || '').trim().toUpperCase();
  const estatus = ['PENDIENTE', 'EN ATENCION', 'FINALIZADO'].includes(estatusRaw) ? estatusRaw : null;
  const prioridadRaw = String(req.query.prioridad || '').trim().toUpperCase();
  const prioridad = /^P[1-5]$/.test(prioridadRaw) ? prioridadRaw : null;

  return { desde, hasta, dias, plaza, ism, estatus, prioridad, hoy };
}

function manejar(nombre, fn) {
  return async (req, res) => {
    try {
      await fn(req, res);
    } catch (error) {
      console.error(`Error en tablero/${nombre}:`, error);
      if (!res.headersSent) {
        res.status(500).json({ success: false, message: 'No fue posible obtener la información del tablero.' });
      }
    }
  };
}

const n = (v) => Number(v) || 0;

/* ===================== Filtros ===================== */

router.get('/filtros', manejar('filtros', async (req, res) => {
  const [plazas, ingenieros] = await Promise.all([
    pool.query(`
      SELECT DISTINCT TRIM(plaza) AS plaza
      FROM public.incidentes
      WHERE plaza IS NOT NULL AND TRIM(plaza) <> ''
      ORDER BY 1
      LIMIT 300
    `),
    pool.query(`
      SELECT u.id, u.nombre_completo AS nombre
      FROM public.usuarios u
      WHERE ${ES_INGENIERO}
      ORDER BY u.nombre_completo
    `),
  ]);

  res.json({
    success: true,
    data: {
      plazas: plazas.rows.map((r) => r.plaza),
      ingenieros: ingenieros.rows,
    },
  });
}));

/* ===================== En vivo ===================== */

router.get('/en-vivo', manejar('en-vivo', async (req, res) => {
  const f = leerFiltros(req, res);
  if (!f) return;

  const [personal, contadores, pendientes] = await Promise.all([
    pool.query(
      `
      WITH ${CTE_INCIDENTES}
      SELECT
        u.id,
        u.nombre_completo AS nombre,
        CASE
          WHEN pe.tipo = 'VACACIONES' THEN 'vacaciones'
          WHEN rj.estatus IS NULL AND pe.tipo = 'PROYECTO' THEN 'proyecto'
          ELSE COALESCE(rj.estatus, 'sin_reportar')
        END AS estatus,
        rj.estatus_actual AS actividad,
        TO_CHAR(rj.hora_entrada, 'HH24:MI') AS entrada,
        TO_CHAR(rj.hora_salida, 'HH24:MI') AS salida,
        CASE WHEN rj.actualizado_en IS NULL THEN NULL
             ELSE GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (NOW() - rj.actualizado_en)) / 60))::int
        END AS "minutosEnEstatus",
        abierto.folio AS "incidenteFolio",
        abierto.resumen AS "incidenteResumen",
        abierto.prioridad AS "incidentePrioridad",
        COALESCE(abierto.total, 0)::int AS "incidentesAbiertos"
      FROM public.usuarios u
      LEFT JOIN public.registros_jornada rj
        ON rj.id_ingeniero = u.id AND rj.fecha = CURRENT_DATE
      LEFT JOIN LATERAL (
        SELECT p.tipo
        FROM public.planeacion_eventos p
        WHERE p.id_usuario = u.id AND CURRENT_DATE BETWEEN p.fecha_inicio AND p.fecha_fin
        ORDER BY (p.tipo = 'VACACIONES') DESC
        LIMIT 1
      ) pe ON TRUE
      LEFT JOIN LATERAL (
        SELECT inc.folio, inc.resumen, inc.prioridad, COUNT(*) OVER () AS total
        FROM inc
        WHERE inc.id_ism = u.id AND inc.estatus = 'EN ATENCION'
          AND ($1::text IS NULL OR inc.plaza = $1)
        ORDER BY inc.prioridad, inc.creado
        LIMIT 1
      ) abierto ON TRUE
      WHERE ${ES_INGENIERO}
        AND ($2::int IS NULL OR u.id = $2)
      ORDER BY u.nombre_completo
      `,
      [f.plaza, f.ism],
    ),
    pool.query(
      `
      WITH ${CTE_INCIDENTES}
      SELECT
        COUNT(*) FILTER (WHERE estatus = 'PENDIENTE')::int AS pendientes,
        COUNT(*) FILTER (WHERE estatus = 'EN ATENCION')::int AS "enAtencion",
        COUNT(*) FILTER (WHERE estatus <> 'FINALIZADO' AND prioridad IN ('P1', 'P2'))::int AS "criticosAbiertos",
        COUNT(*) FILTER (WHERE creado::date = CURRENT_DATE)::int AS "creadosHoy",
        COUNT(*) FILTER (WHERE cerrado::date = CURRENT_DATE)::int AS "finalizadosHoy"
      FROM inc
      WHERE ($1::text IS NULL OR plaza = $1)
      `,
      [f.plaza],
    ),
    pool.query(
      `
      WITH ${CTE_INCIDENTES}
      SELECT
        id, folio, resumen, plaza, ubicacion, prioridad,
        GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (NOW() - creado)) / 60))::int AS "minutosEspera"
      FROM inc
      WHERE estatus = 'PENDIENTE' AND ($1::text IS NULL OR plaza = $1)
      ORDER BY prioridad, creado
      LIMIT 15
      `,
      [f.plaza],
    ),
  ]);

  const resumen = { mesa: 0, campo: 0, comida: 0, proyecto: 0, sin_reportar: 0, vacaciones: 0 };
  personal.rows.forEach((r) => {
    if (r.estatus in resumen) resumen[r.estatus] += 1;
  });
  const total = personal.rows.length;
  const disponibles = total - resumen.vacaciones;
  const activos = disponibles - resumen.sin_reportar;

  res.json({
    success: true,
    actualizado: new Date().toISOString(),
    data: {
      resumen: {
        ...resumen,
        total,
        activos,
        disponibilidad: disponibles > 0 ? Math.round((activos / disponibles) * 100) : 0,
      },
      incidentes: contadores.rows[0],
      pendientes: pendientes.rows,
      personal: personal.rows,
    },
  });
}));

/* ===================== Ingenieros ===================== */

router.get('/ingenieros', manejar('ingenieros', async (req, res) => {
  const f = leerFiltros(req, res);
  if (!f) return;

  const result = await pool.query(
    `
    WITH ${CTE_INCIDENTES},
    ing AS (
      SELECT u.id, u.nombre_completo FROM public.usuarios u
      WHERE ${ES_INGENIERO} AND ($4::int IS NULL OR u.id = $4)
    ),
    carga AS (
      -- Asignados: creados en el periodo. Finalizados y tiempos: cerrados en el periodo.
      SELECT id_ism AS id,
        COUNT(*) FILTER (WHERE creado::date BETWEEN $1::date AND $2::date)::int AS asignados,
        COUNT(*) FILTER (WHERE cerrado::date BETWEEN $1::date AND $2::date)::int AS finalizados,
        COUNT(*) FILTER (WHERE estatus = 'EN ATENCION')::int AS "enAtencion",
        COUNT(*) FILTER (WHERE creado::date BETWEEN $1::date AND $2::date AND prioridad IN ('P1', 'P2'))::int AS criticos,
        ROUND(AVG(duracion) FILTER (WHERE cerrado::date BETWEEN $1::date AND $2::date))::int AS mttr,
        ROUND(AVG(respuesta) FILTER (WHERE creado::date BETWEEN $1::date AND $2::date))::int AS respuesta
      FROM inc
      WHERE (creado::date BETWEEN $1::date AND $2::date
             OR cerrado::date BETWEEN $1::date AND $2::date
             OR estatus = 'EN ATENCION')
        AND ($3::text IS NULL OR plaza = $3)
        AND id_ism IS NOT NULL
      GROUP BY id_ism
    ),
    jornada AS (
      SELECT rj.id_ingeniero AS id,
        COUNT(*) FILTER (WHERE rj.hora_entrada IS NOT NULL)::int AS "diasReportados",
        COALESCE(SUM(
          CASE WHEN rj.hora_entrada IS NULL THEN 0
               ELSE GREATEST(0, EXTRACT(EPOCH FROM (
                 COALESCE(rj.hora_salida, CASE WHEN rj.fecha = CURRENT_DATE THEN LOCALTIME ELSE rj.hora_entrada END)
                 - rj.hora_entrada)) / 60)
          END), 0)::int AS minutos,
        COUNT(*) FILTER (
          WHERE rj.hora_entrada IS NOT NULL AND rj.hora_salida IS NOT NULL
            AND EXTRACT(EPOCH FROM (rj.hora_salida - rj.hora_entrada)) / 60 >= ${JORNADA_MINUTOS}
        )::int AS "diasCompletos",
        ROUND(AVG(EXTRACT(EPOCH FROM (rj.hora_fin_comida - rj.hora_inicio_comida)) / 60)
          FILTER (WHERE rj.hora_fin_comida > rj.hora_inicio_comida))::int AS "comidaPromedio",
        TO_CHAR(AVG(rj.hora_entrada - TIME '00:00') FILTER (WHERE rj.hora_entrada IS NOT NULL), 'HH24:MI') AS "entradaPromedio"
      FROM public.registros_jornada rj
      WHERE rj.fecha BETWEEN $1::date AND $2::date
      GROUP BY rj.id_ingeniero
    ),
    habiles AS (
      SELECT COUNT(*)::int AS dias
      FROM generate_series($1::date, $2::date, INTERVAL '1 day') d
      WHERE EXTRACT(ISODOW FROM d) < 6
    )
    SELECT
      ing.id,
      ing.nombre_completo AS nombre,
      COALESCE(carga.asignados, 0) AS asignados,
      COALESCE(carga.finalizados, 0) AS finalizados,
      COALESCE(carga."enAtencion", 0) AS "enAtencion",
      COALESCE(carga.criticos, 0) AS criticos,
      carga.mttr,
      carga.respuesta,
      COALESCE(jornada."diasReportados", 0) AS "diasReportados",
      COALESCE(jornada.minutos, 0) AS minutos,
      COALESCE(jornada."diasCompletos", 0) AS "diasCompletos",
      jornada."comidaPromedio",
      jornada."entradaPromedio",
      habiles.dias AS "diasHabiles"
    FROM ing
    CROSS JOIN habiles
    LEFT JOIN carga ON carga.id = ing.id
    LEFT JOIN jornada ON jornada.id = ing.id
    ORDER BY COALESCE(carga.asignados, 0) DESC, ing.nombre_completo
    `,
    [f.desde, f.hasta, f.plaza, f.ism],
  );

  const filas = result.rows;
  const totales = filas.reduce(
    (acc, r) => {
      acc.asignados += n(r.asignados);
      acc.finalizados += n(r.finalizados);
      acc.minutos += n(r.minutos);
      acc.diasReportados += n(r.diasReportados);
      acc.diasCompletos += n(r.diasCompletos);
      return acc;
    },
    { asignados: 0, finalizados: 0, minutos: 0, diasReportados: 0, diasCompletos: 0 },
  );

  res.json({
    success: true,
    periodo: { desde: f.desde, hasta: f.hasta },
    jornadaMinutos: JORNADA_MINUTOS,
    data: { totales, ingenieros: filas },
  });
}));

/* ===================== Incidentes / Onsites ===================== */

router.get('/incidentes', manejar('incidentes', async (req, res) => {
  const f = leerFiltros(req, res);
  if (!f) return;

  const params = [f.desde, f.hasta, f.plaza, f.ism, f.estatus, f.prioridad];
  const filtro = `
    creado::date BETWEEN $1::date AND $2::date
    AND ($3::text IS NULL OR plaza = $3)
    AND ($4::int IS NULL OR id_ism = $4)
    AND ($5::text IS NULL OR estatus = $5)
    AND ($6::text IS NULL OR prioridad = $6)
  `;

  const result = await pool.query(
    `
    WITH ${CTE_INCIDENTES},
    f AS (SELECT * FROM inc WHERE ${filtro})
    SELECT json_build_object(
      'kpis', (
        SELECT json_build_object(
          'total', COUNT(*),
          'pendientes', COUNT(*) FILTER (WHERE estatus = 'PENDIENTE'),
          'enAtencion', COUNT(*) FILTER (WHERE estatus = 'EN ATENCION'),
          'finalizados', COUNT(*) FILTER (WHERE estatus = 'FINALIZADO'),
          'criticos', COUNT(*) FILTER (WHERE prioridad IN ('P1', 'P2')),
          'sinAsignar', COUNT(*) FILTER (WHERE id_ism IS NULL AND estatus <> 'FINALIZADO'),
          'mttr', ROUND(AVG(duracion) FILTER (WHERE estatus = 'FINALIZADO')),
          'respuesta', ROUND(AVG(respuesta))
        ) FROM f
      ),
      'porPrioridad', (
        SELECT COALESCE(json_agg(x ORDER BY x.prioridad), '[]') FROM (
          SELECT prioridad,
            COUNT(*) AS total,
            COUNT(*) FILTER (WHERE estatus = 'FINALIZADO') AS finalizados,
            ROUND(AVG(duracion) FILTER (WHERE estatus = 'FINALIZADO')) AS mttr
          FROM f GROUP BY prioridad
        ) x
      ),
      'porPlaza', (
        SELECT COALESCE(json_agg(x ORDER BY x.total DESC), '[]') FROM (
          SELECT plaza, COUNT(*) AS total,
            COUNT(*) FILTER (WHERE estatus <> 'FINALIZADO') AS abiertos
          FROM f GROUP BY plaza ORDER BY COUNT(*) DESC LIMIT 10
        ) x
      ),
      'porCompania', (
        SELECT COALESCE(json_agg(x ORDER BY x.total DESC), '[]') FROM (
          SELECT compania, COUNT(*) AS total
          FROM f GROUP BY compania ORDER BY COUNT(*) DESC LIMIT 8
        ) x
      ),
      'lista', (
        SELECT COALESCE(json_agg(x ORDER BY x.creado DESC), '[]') FROM (
          SELECT f.id, f.folio, f.resumen, f.plaza, f.ubicacion, f.compania, f.prioridad, f.estatus,
            f.creado, TO_CHAR(f.creado, 'YYYY-MM-DD HH24:MI') AS fecha,
            f.duracion, f.respuesta, TO_CHAR(f.cerrado, 'YYYY-MM-DD HH24:MI') AS cierre,
            u.nombre_completo AS ism
          FROM f LEFT JOIN public.usuarios u ON u.id = f.id_ism
          ORDER BY f.creado DESC
          LIMIT 300
        ) x
      )
    ) AS data
    `,
    params,
  );

  res.json({
    success: true,
    periodo: { desde: f.desde, hasta: f.hasta },
    data: result.rows[0].data,
  });
}));

/* ===================== Tendencias ===================== */

router.get('/tendencias', manejar('tendencias', async (req, res) => {
  const f = leerFiltros(req, res, { defaultDesde: -29 });
  if (!f) return;

  const result = await pool.query(
    `
    WITH ${CTE_INCIDENTES},
    d AS (SELECT gs::date AS dia FROM generate_series($1::date, $2::date, INTERVAL '1 day') gs),
    plantilla AS (SELECT COUNT(*)::int AS total FROM public.usuarios u WHERE ${ES_INGENIERO}),
    ic AS (
      SELECT creado::date AS dia,
        COUNT(*)::int AS creados,
        COUNT(*) FILTER (WHERE prioridad IN ('P1', 'P2'))::int AS criticos,
        ROUND(AVG(respuesta))::int AS respuesta
      FROM inc
      WHERE creado::date BETWEEN $1::date AND $2::date
        AND ($3::text IS NULL OR plaza = $3)
        AND ($4::int IS NULL OR id_ism = $4)
      GROUP BY 1
    ),
    fc AS (
      SELECT cerrado::date AS dia,
        COUNT(*)::int AS finalizados,
        ROUND(AVG(duracion))::int AS mttr
      FROM inc
      WHERE cerrado::date BETWEEN $1::date AND $2::date
        AND ($3::text IS NULL OR plaza = $3)
        AND ($4::int IS NULL OR id_ism = $4)
      GROUP BY 1
    ),
    jr AS (
      SELECT rj.fecha AS dia,
        COUNT(*) FILTER (WHERE rj.hora_entrada IS NOT NULL)::int AS reportados,
        ROUND(AVG(EXTRACT(EPOCH FROM (rj.hora_salida - rj.hora_entrada)) / 60)
          FILTER (WHERE rj.hora_salida > rj.hora_entrada))::int AS "minutosPromedio"
      FROM public.registros_jornada rj
      JOIN public.usuarios u ON u.id = rj.id_ingeniero
      WHERE rj.fecha BETWEEN $1::date AND $2::date
        AND ${ES_INGENIERO}
        AND ($4::int IS NULL OR rj.id_ingeniero = $4)
      GROUP BY rj.fecha
    ),
    pl AS (
      SELECT d.dia,
        COUNT(p.id) FILTER (WHERE p.tipo = 'VACACIONES')::int AS vacaciones,
        COUNT(p.id) FILTER (WHERE p.tipo = 'PROYECTO')::int AS proyecto
      FROM d
      LEFT JOIN public.planeacion_eventos p
        ON d.dia BETWEEN p.fecha_inicio AND p.fecha_fin
       AND ($4::int IS NULL OR p.id_usuario = $4)
      GROUP BY d.dia
    )
    SELECT
      TO_CHAR(d.dia, 'YYYY-MM-DD') AS fecha,
      EXTRACT(ISODOW FROM d.dia)::int AS "diaSemana",
      COALESCE(ic.creados, 0) AS creados,
      COALESCE(fc.finalizados, 0) AS finalizados,
      COALESCE(ic.criticos, 0) AS criticos,
      fc.mttr,
      ic.respuesta,
      COALESCE(jr.reportados, 0) AS reportados,
      jr."minutosPromedio",
      pl.vacaciones,
      pl.proyecto,
      CASE WHEN (CASE WHEN $4::int IS NULL THEN plantilla.total ELSE 1 END) - pl.vacaciones > 0
           THEN LEAST(100, ROUND(100.0 * COALESCE(jr.reportados, 0)
                / ((CASE WHEN $4::int IS NULL THEN plantilla.total ELSE 1 END) - pl.vacaciones)))::int
           ELSE NULL
      END AS disponibilidad
    FROM d
    CROSS JOIN plantilla
    LEFT JOIN ic ON ic.dia = d.dia
    LEFT JOIN fc ON fc.dia = d.dia
    LEFT JOIN jr ON jr.dia = d.dia
    LEFT JOIN pl ON pl.dia = d.dia
    ORDER BY d.dia
    `,
    [f.desde, f.hasta, f.plaza, f.ism],
  );

  res.json({
    success: true,
    periodo: { desde: f.desde, hasta: f.hasta },
    data: { serie: result.rows },
  });
}));

/* ===================== Cobertura ===================== */

router.get('/cobertura', manejar('cobertura', async (req, res) => {
  const f = leerFiltros(req, res, { defaultDesde: 0, defaultHasta: 13 });
  if (!f) return;

  const [turnos, sinTurno, ausencias, diaria] = await Promise.all([
    pool.query(
      `
      SELECT
        t.id, t.nombre,
        TO_CHAR(t.hora_inicio, 'HH24:MI') AS inicio,
        TO_CHAR(t.hora_fin, 'HH24:MI') AS fin,
        COUNT(a.id)::int AS asignados,
        COUNT(a.id) FILTER (WHERE rj.hora_entrada IS NOT NULL)::int AS presentes,
        COALESCE(
          json_agg(json_build_object(
            'id', u.id,
            'nombre', u.nombre_completo,
            'estatus', COALESCE(rj.estatus, 'sin_reportar'),
            'entrada', TO_CHAR(rj.hora_entrada, 'HH24:MI')
          ) ORDER BY u.nombre_completo) FILTER (WHERE a.id IS NOT NULL),
          '[]'
        ) AS ingenieros
      FROM public.turnos t
      LEFT JOIN public.asignaciones_turno a
        ON a.id_turno = t.id
       AND NOT COALESCE(a.cancelada, FALSE)
       AND a.fecha_inicio <= CURRENT_DATE
       AND COALESCE(a.fecha_fin, 'infinity'::date) >= CURRENT_DATE
      LEFT JOIN public.usuarios u ON u.id = a.id_ingeniero
      LEFT JOIN public.registros_jornada rj
        ON rj.id_ingeniero = a.id_ingeniero AND rj.fecha = CURRENT_DATE
      WHERE COALESCE(t.activo, TRUE)
        AND EXTRACT(ISODOW FROM CURRENT_DATE)::int = ANY(t.dias_semana)
      GROUP BY t.id, t.nombre, t.hora_inicio, t.hora_fin
      ORDER BY t.hora_inicio, t.nombre
      `,
    ),
    pool.query(
      `
      SELECT u.id, u.nombre_completo AS nombre
      FROM public.usuarios u
      WHERE ${ES_INGENIERO}
        AND NOT EXISTS (
          SELECT 1 FROM public.asignaciones_turno a
          WHERE a.id_ingeniero = u.id
            AND NOT COALESCE(a.cancelada, FALSE)
            AND a.fecha_inicio <= CURRENT_DATE
            AND COALESCE(a.fecha_fin, 'infinity'::date) >= CURRENT_DATE
        )
      ORDER BY u.nombre_completo
      `,
    ),
    pool.query(
      `
      SELECT p.id, u.nombre_completo AS nombre, p.tipo,
        TO_CHAR(p.fecha_inicio, 'YYYY-MM-DD') AS "fechaInicio",
        TO_CHAR(p.fecha_fin, 'YYYY-MM-DD') AS "fechaFin",
        (LEAST(p.fecha_fin, $2::date) - GREATEST(p.fecha_inicio, $1::date) + 1)::int AS "diasEnPeriodo",
        COALESCE(p.comentario, '') AS comentario
      FROM public.planeacion_eventos p
      JOIN public.usuarios u ON u.id = p.id_usuario
      WHERE p.fecha_inicio <= $2::date AND p.fecha_fin >= $1::date
        AND ($3::int IS NULL OR p.id_usuario = $3)
      ORDER BY p.fecha_inicio, u.nombre_completo
      `,
      [f.desde, f.hasta, f.ism],
    ),
    pool.query(
      `
      WITH d AS (SELECT gs::date AS dia FROM generate_series($1::date, $2::date, INTERVAL '1 day') gs),
      plantilla AS (SELECT COUNT(*)::int AS total FROM public.usuarios u WHERE ${ES_INGENIERO})
      SELECT
        TO_CHAR(d.dia, 'YYYY-MM-DD') AS fecha,
        EXTRACT(ISODOW FROM d.dia)::int AS "diaSemana",
        plantilla.total,
        COUNT(p.id) FILTER (WHERE p.tipo = 'VACACIONES')::int AS vacaciones,
        COUNT(p.id) FILTER (WHERE p.tipo = 'PROYECTO')::int AS proyecto
      FROM d
      CROSS JOIN plantilla
      LEFT JOIN public.planeacion_eventos p
        ON d.dia BETWEEN p.fecha_inicio AND p.fecha_fin
      GROUP BY d.dia, plantilla.total
      ORDER BY d.dia
      `,
      [f.desde, f.hasta],
    ),
  ]);

  res.json({
    success: true,
    periodo: { desde: f.desde, hasta: f.hasta },
    data: {
      turnos: turnos.rows,
      sinTurno: sinTurno.rows,
      ausencias: ausencias.rows,
      diaria: diaria.rows.map((r) => ({
        ...r,
        disponibles: Math.max(0, n(r.total) - n(r.vacaciones) - n(r.proyecto)),
      })),
    },
  });
}));

module.exports = router;
