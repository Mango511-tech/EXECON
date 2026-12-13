const express = require('express');
const pool = require('../db/pool');
const verificarToken = require('../middleware/auth');
const { permitirRoles } = require('../middleware/auth');
const { ACTIVIDADES } = require('../db/jornada');
const { sqlApoyo } = require('../db/apoyo');
const { sqlMesa } = require('../db/mesa');
const { SQL_TASK, SQL_CAUSE_CODE } = require('../db/ivanti');

const router = express.Router();
const JORNADA_MINUTOS = 9 * 60;

/* GET /api/jornada/mia
   Entrada y estatus guardados en la BD: sobreviven a refrescar la página o cambiar de navegador. */
router.get('/mia', verificarToken, permitirRoles('ISM/MESA', 'ICM', 'supervisor', 'admin', 'distribuidor'), async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT estatus, estatus_actual AS etiqueta,
              CASE WHEN hora_entrada IS NULL THEN NULL
                   ELSE (EXTRACT(EPOCH FROM ((fecha + hora_entrada) AT TIME ZONE current_setting('TimeZone'))) * 1000)::bigint
              END AS "entradaMs",
              hora_salida IS NOT NULL AS "cerrada"
         FROM public.registros_jornada
        WHERE id_ingeniero = $1 AND fecha = CURRENT_DATE`,
      [req.usuario.id]
    );
    const fila = result.rows[0];
    return res.json({
      success: true,
      data: fila
        ? { estatus: fila.estatus, etiqueta: fila.etiqueta, entradaMs: fila.entradaMs ? Number(fila.entradaMs) : null, cerrada: fila.cerrada }
        : { estatus: 'sin_reportar', etiqueta: 'Offline', entradaMs: null, cerrada: false },
      opciones: Object.keys(ACTIVIDADES),
    });
  } catch (error) {
    console.error('Error al consultar mi jornada:', error);
    return res.status(500).json({ success: false, message: 'No fue posible consultar tu jornada.' });
  }
});

/* GET /api/jornada/mi-dia
   Todo lo que necesita la pantalla del ISM/MESA, solo con sus propios datos:
   jornada, incidentes (abiertos y cerrados de 30 días), cola abierta, turno de hoy,
   cambios de estatus de hoy y resumen de 7 días. */
const SIN_TABLA = (error) => {
  if (error.code === '42P01') return { rows: [] }; // falta la migración 003 o 004
  throw error;
};
const hhmm = (t) => (t ? String(t).slice(0, 5) : null);

const SQL_INCIDENTE = `
  SELECT i.id,
         COALESCE(NULLIF(TRIM(i.folio), ''), 'INC-' || i.id) AS folio,
         COALESCE(NULLIF(TRIM(i.resumen), ''), NULLIF(TRIM(i.descripcion), ''), 'Sin resumen') AS resumen,
         i.descripcion,
         ${SQL_TASK} AS task,
         ${SQL_CAUSE_CODE} AS "causeCode",
         COALESCE(NULLIF(UPPER(TRIM(i.prioridad)), ''), 'P3') AS prioridad,
         NULLIF(TRIM(i.nombre_sitio), '') AS sitio,
         NULLIF(TRIM(i.plaza), '') AS plaza,
         NULLIF(TRIM(COALESCE(i.compania, i.cliente_nombre)), '') AS cliente,
         e.estatus,
         TO_CHAR(i.creado_en, 'YYYY-MM-DD"T"HH24:MI') AS creado,
         TO_CHAR(i.inicio_atencion, 'YYYY-MM-DD"T"HH24:MI') AS atencion,
         TO_CHAR(i.finalizado_en, 'YYYY-MM-DD"T"HH24:MI') AS finalizado,
         CASE WHEN e.estatus = 'FINALIZADO' THEN i.duracion_minutos END AS "duracionMin",
         CASE WHEN e.estatus <> 'FINALIZADO' THEN GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (NOW() - i.creado_en)) / 60))::int END AS "minutosAbierto",
         CASE WHEN e.estatus = 'EN ATENCION' THEN GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (NOW() - i.inicio_atencion)) / 60))::int END AS "minutosAtencion",
         ism.nombre_completo AS ingeniero,
         cre.nombre_completo AS "creadoPor"`;
const FROM_INCIDENTE = `
    FROM public.incidentes i
    CROSS JOIN LATERAL (SELECT CASE
      WHEN UPPER(TRIM(COALESCE(i.estatus, ''))) = 'FINALIZADO' THEN 'FINALIZADO'
      WHEN UPPER(TRIM(COALESCE(i.estatus, ''))) IN ('EN ATENCION', 'EN ATENCIÓN', 'ASIGNADO') THEN 'EN ATENCION'
      ELSE 'PENDIENTE' END AS estatus) e
    LEFT JOIN public.usuarios ism ON ism.id = i.id_ism_asignado
    LEFT JOIN public.usuarios cre ON cre.id = i.creado_por`;

router.get('/mi-dia', verificarToken, permitirRoles('ISM/MESA', 'ICM'), async (req, res) => {
  try {
    const yo = [req.usuario.id];
    const apoyo = await sqlApoyo();
    const mesa = await sqlMesa();
    const [jornada, incidentes, cola, semana, tramos, posicion, turno, plan] = await Promise.all([
      pool.query(
        `SELECT estatus, estatus_actual AS etiqueta,
                (EXTRACT(EPOCH FROM ((fecha + hora_entrada) AT TIME ZONE current_setting('TimeZone'))) * 1000)::float8 AS "entradaMs",
                (EXTRACT(EPOCH FROM ((fecha + hora_salida) AT TIME ZONE current_setting('TimeZone'))) * 1000)::float8 AS "salidaMs"
           FROM public.registros_jornada
          WHERE id_ingeniero = $1 AND fecha = CURRENT_DATE`, yo),
      pool.query(
        `${SQL_INCIDENTE}, ${apoyo.columnas}, ${mesa.columnas},
                CASE WHEN i.id_ism_asignado = $1 THEN 'asignado' ELSE 'apoyo' END AS "miRol"
           ${FROM_INCIDENTE} ${apoyo.join} ${mesa.join}
          WHERE ${mesa.mio('$1')}
            AND (e.estatus <> 'FINALIZADO' OR COALESCE(i.finalizado_en, i.creado_en) >= CURRENT_DATE - 30)
          ORDER BY (e.estatus = 'FINALIZADO'), (i.inicio_atencion IS NULL), i.finalizado_en DESC NULLS LAST, i.prioridad, i.creado_en
          LIMIT 200`, yo),
      pool.query(
        `${SQL_INCIDENTE}, ${mesa.columnas} ${FROM_INCIDENTE} ${mesa.join}
          WHERE e.estatus <> 'FINALIZADO' AND NOT COALESCE(${mesa.mio('$1')}, FALSE)
          ORDER BY (e.estatus = 'EN ATENCION'), i.prioridad, i.creado_en
          LIMIT 200`, yo),
      pool.query(
        `SELECT TO_CHAR(d, 'YYYY-MM-DD') AS fecha, COUNT(i.id)::int AS cerrados, ROUND(AVG(i.duracion_minutos))::int AS duracion
           FROM generate_series(CURRENT_DATE - 6, CURRENT_DATE, INTERVAL '1 day') d
           LEFT JOIN public.incidentes i
             ON ${mesa.mio('$1')} AND UPPER(TRIM(i.estatus)) = 'FINALIZADO' AND i.finalizado_en::date = d::date
          GROUP BY d ORDER BY d`, yo),
      pool.query(
        // to_jsonb: la columna actividad (migración 009) puede no existir todavía
        `SELECT h.estatus, to_jsonb(h) ->> 'actividad' AS actividad, (EXTRACT(EPOCH FROM h.desde) * 1000)::float8 AS "desdeMs"
           FROM public.historial_estatus h
          WHERE h.id_ingeniero = $1 AND h.desde >= CURRENT_DATE
          ORDER BY h.desde, h.id`, yo).catch(SIN_TABLA),
      pool.query(
        `SELECT p.id, p.numero, eq.nombre AS equipo, p.comida_inicio, p.comida_fin, h.hora_inicio, h.hora_fin
           FROM public.rotacion_asignaciones a
           JOIN public.rotacion_periodos per ON per.id = a.id_periodo
            AND CURRENT_DATE BETWEEN per.fecha_inicio AND COALESCE(per.fecha_fin, CURRENT_DATE)
           JOIN public.posiciones_turno p ON p.id = a.id_posicion
           JOIN public.equipos_turno eq ON eq.id = p.id_equipo AND eq.activo
           LEFT JOIN public.posicion_horarios h ON h.id_posicion = p.id AND h.dia_semana = EXTRACT(ISODOW FROM CURRENT_DATE)
          WHERE a.id_usuario = $1
          ORDER BY (h.id IS NULL), per.fecha_inicio DESC
          LIMIT 1`, yo).catch(SIN_TABLA),
      pool.query(
        `SELECT t.nombre, t.hora_inicio, t.hora_fin, EXTRACT(ISODOW FROM CURRENT_DATE)::int = ANY (t.dias_semana) AS "trabajaHoy"
           FROM public.asignaciones_turno a
           JOIN public.turnos t ON t.id = a.id_turno
          WHERE a.id_ingeniero = $1 AND COALESCE(a.cancelada, FALSE) = FALSE
            AND CURRENT_DATE BETWEEN a.fecha_inicio AND COALESCE(a.fecha_fin, CURRENT_DATE)
          ORDER BY a.fecha_inicio DESC, a.id DESC
          LIMIT 1`, yo),
      pool.query(
        `SELECT tipo FROM public.planeacion_eventos
          WHERE id_usuario = $1 AND CURRENT_DATE BETWEEN fecha_inicio AND fecha_fin
          ORDER BY (tipo = 'VACACIONES') DESC
          LIMIT 1`, yo),
    ]);

    const p = posicion.rows[0];
    const t = turno.rows[0];
    let miTurno = null;
    if (p) {
      const actividades = p.hora_inicio
        ? (await pool.query(
          `SELECT canal, hora_inicio, hora_fin FROM public.actividades_turno
            WHERE id_posicion = $1 AND dia_semana = EXTRACT(ISODOW FROM CURRENT_DATE)
            ORDER BY hora_inicio, orden_canal`, [p.id])).rows
        : [];
      miTurno = {
        nombre: p.equipo,
        posicion: p.numero,
        inicio: hhmm(p.hora_inicio),
        fin: hhmm(p.hora_fin),
        comidaInicio: hhmm(p.comida_inicio),
        comidaFin: hhmm(p.comida_fin),
        actividades: actividades.map((a) => ({ canal: a.canal, inicio: hhmm(a.hora_inicio), fin: hhmm(a.hora_fin) })),
      };
    } else if (t) {
      miTurno = {
        nombre: t.nombre,
        posicion: null,
        inicio: t.trabajaHoy ? hhmm(t.hora_inicio) : null,
        fin: t.trabajaHoy ? hhmm(t.hora_fin) : null,
        comidaInicio: null,
        comidaFin: null,
        actividades: [],
      };
    }

    return res.json({
      success: true,
      data: {
        jornada: jornada.rows[0] || { estatus: 'sin_reportar', etiqueta: 'Offline', entradaMs: null, salidaMs: null },
        plan: plan.rows[0]?.tipo || null, // vacaciones o proyecto puestos por el supervisor en Planeación
        jornadaMinutos: JORNADA_MINUTOS,
        ahoraMs: Date.now(),
        incidentes: incidentes.rows,
        cola: cola.rows,
        semana: semana.rows,
        tramos: tramos.rows,
        turno: miTurno,
      },
    });
  } catch (error) {
    console.error('Error en /api/jornada/mi-dia:', error);
    return res.status(500).json({ success: false, message: 'No fue posible consultar tu día.' });
  }
});

/* GET /api/jornada/mis-tareas?desde=YYYY-MM-DD&hasta=YYYY-MM-DD
   Histórico de mis tareas concluidas en un rango de fechas (por defecto, hoy). Máximo 92 días. */
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
router.get('/mis-tareas', verificarToken, permitirRoles('ISM/MESA', 'ICM'), async (req, res) => {
  const desde = FECHA.test(String(req.query.desde || '')) ? req.query.desde : null;
  const hasta = FECHA.test(String(req.query.hasta || '')) ? req.query.hasta : desde;
  const dias = desde && hasta ? (Date.parse(hasta) - Date.parse(desde)) / 86400000 : 0;
  if (dias < 0 || dias > 92) {
    return res.status(400).json({ success: false, message: 'Elige un rango de hasta 3 meses, con la fecha inicial antes de la final.' });
  }
  try {
    const apoyo = await sqlApoyo();
    const mesa = await sqlMesa();
    const result = await pool.query(
      `${SQL_INCIDENTE}, ${apoyo.columnas}, ${mesa.columnas},
              CASE WHEN i.id_ism_asignado = $1 THEN 'asignado' ELSE 'apoyo' END AS "miRol"
         ${FROM_INCIDENTE} ${apoyo.join} ${mesa.join}
        WHERE ${mesa.mio('$1')} AND e.estatus = 'FINALIZADO'
          AND i.finalizado_en::date BETWEEN COALESCE($2::date, CURRENT_DATE) AND COALESCE($3::date, CURRENT_DATE)
        ORDER BY i.finalizado_en DESC
        LIMIT 2000`,
      [req.usuario.id, desde, hasta],
    );
    return res.json({ success: true, data: result.rows });
  } catch (error) {
    console.error('Error en /api/jornada/mis-tareas:', error);
    return res.status(500).json({ success: false, message: 'No fue posible consultar tus tareas.' });
  }
});

/* GET /api/jornada/horas?fecha=YYYY-MM-DD
   Horas de jornada por ingeniero (salida - entrada) y si cumplieron las 9 h. */
router.get('/horas', verificarToken, permitirRoles('supervisor', 'admin'), async (req, res) => {
  try {
    const fecha = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.fecha || '')) ? req.query.fecha : null;
    const result = await pool.query(
      `SELECT vei.id_ingeniero AS id,
              vei.nombre_completo AS nombre,
              TO_CHAR(rj.hora_entrada, 'HH24:MI') AS entrada,
              TO_CHAR(rj.hora_salida, 'HH24:MI') AS salida,
              (rj.hora_entrada IS NOT NULL AND rj.hora_salida IS NULL) AS "enCurso",
              TO_CHAR(rj.hora_inicio_comida, 'HH24:MI') AS "inicioComida",
              -- Si volvió a salir a comer, el regreso guardado es de la comida anterior y no cuenta
              CASE WHEN rj.hora_fin_comida >= rj.hora_inicio_comida THEN TO_CHAR(rj.hora_fin_comida, 'HH24:MI') END AS "finComida",
              COALESCE(rj.fecha = CURRENT_DATE AND rj.estatus = 'comida' AND COALESCE(rj.estatus_actual, '') <> 'Break'
                       AND rj.hora_salida IS NULL AND rj.hora_inicio_comida IS NOT NULL, FALSE) AS "enComida",
              CASE WHEN rj.hora_inicio_comida IS NOT NULL AND rj.hora_fin_comida IS NOT NULL
                        AND rj.hora_fin_comida > rj.hora_inicio_comida
                   THEN ROUND(EXTRACT(EPOCH FROM (rj.hora_fin_comida - rj.hora_inicio_comida)) / 60)::int
                   ELSE 0 END AS "comidaMin",
              CASE WHEN rj.hora_entrada IS NULL THEN 0
                   ELSE GREATEST(0, ROUND(EXTRACT(EPOCH FROM (
                          COALESCE(rj.hora_salida, CASE WHEN rj.fecha = CURRENT_DATE THEN LOCALTIME ELSE rj.hora_entrada END)
                          - rj.hora_entrada)) / 60))::int
              END AS minutos
         FROM vw_estatus_actual_ingenieros vei
         LEFT JOIN public.registros_jornada rj
                ON rj.id_ingeniero = vei.id_ingeniero
               AND rj.fecha = COALESCE($1::date, CURRENT_DATE)
        ORDER BY vei.nombre_completo`,
      [fecha]
    );
    const data = result.rows.map((r) => ({ ...r, cumplio: r.minutos >= JORNADA_MINUTOS }));
    return res.json({ success: true, jornadaMinutos: JORNADA_MINUTOS, data });
  } catch (error) {
    console.error('Error al consultar horas de jornada:', error);
    return res.status(500).json({ success: false, message: 'No fue posible consultar las horas de jornada.' });
  }
});

module.exports = router;
