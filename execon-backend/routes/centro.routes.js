/*
  CENTRO DE OPERACIONES (vista general del supervisor, pestaña "Hoy")

  GET /api/centro/hoy?plaza=TEXTO&turno=ID

  Una sola petición con todo lo que la vista necesita. Solo lee datos reales:
  si no hay actividad, los contadores salen en cero y las listas vacías.

  Fuentes:
    usuarios + asignaciones_turno/turnos   plantilla de ISM/MESA y su turno vigente
    registros_jornada                       estatus del día, entrada, comida y salida
    planeacion_eventos                      vacaciones / proyecto planeados para hoy
    incidentes                              cola, onsites del día y carga por ingeniero

  Reglas:
    - "Hoy" y las horas usan la zona horaria de la sesión de PostgreSQL, igual que
      el resto de la API (registros_jornada se guarda con CURRENT_DATE / CURRENT_TIME).
    - plaza filtra incidentes (texto exacto de incidentes.plaza).
    - turno filtra ingenieros por su asignación de turno vigente.
    - Prioridades críticas = P1 y P2.
*/

const express = require('express');
const pool = require('../db/pool');
const verificarToken = require('../middleware/auth');
const { permitirRoles } = require('../middleware/auth');

const router = express.Router();
router.use(verificarToken, permitirRoles('admin', 'supervisor'));

const HORA_INICIO_EJE = 7;
const HORA_FIN_EJE = 20;

const ES_INGENIERO = `LOWER(TRIM(u.rol::text)) IN ('ism/mesa', 'ism_mesa', 'ingeniero', 'ism') AND u.activo = TRUE`;

// Ingenieros activos con su turno vigente hoy (si tienen).
const CTE_INGENIEROS = `
  ing AS (
    SELECT
      u.id,
      u.nombre_completo AS nombre,
      tu.id_turno,
      tu.turno,
      tu.hora_inicio,
      tu.hora_fin,
      COALESCE(tu.trabaja_hoy, FALSE) AS trabaja_hoy
    FROM public.usuarios u
    LEFT JOIN LATERAL (
      SELECT
        t.id AS id_turno,
        t.nombre AS turno,
        t.hora_inicio,
        t.hora_fin,
        (EXTRACT(ISODOW FROM CURRENT_DATE)::int = ANY (t.dias_semana)) AS trabaja_hoy
      FROM public.asignaciones_turno a
      JOIN public.turnos t ON t.id = a.id_turno
      WHERE a.id_ingeniero = u.id
        AND COALESCE(a.cancelada, FALSE) = FALSE
        AND CURRENT_DATE BETWEEN a.fecha_inicio AND COALESCE(a.fecha_fin, CURRENT_DATE)
      ORDER BY a.fecha_inicio DESC, a.id DESC
      LIMIT 1
    ) tu ON TRUE
    WHERE ${ES_INGENIERO}
      AND ($1::int IS NULL OR tu.id_turno = $1)
  )
`;

// Incidentes normalizados (mismo criterio que la API de incidentes).
const CTE_INCIDENTES = `
  inc AS (
    SELECT
      i.id,
      COALESCE(NULLIF(TRIM(i.folio), ''), 'INC-' || i.id::text) AS folio,
      COALESCE(NULLIF(TRIM(i.resumen), ''), NULLIF(TRIM(i.descripcion), ''), 'Sin resumen') AS resumen,
      NULLIF(TRIM(i.plaza), '') AS plaza,
      NULLIF(TRIM(i.nombre_sitio), '') AS sitio,
      COALESCE(NULLIF(UPPER(TRIM(i.prioridad)), ''), 'P3') AS prioridad,
      CASE
        WHEN UPPER(TRIM(COALESCE(i.estatus, ''))) = 'FINALIZADO' THEN 'FINALIZADO'
        WHEN UPPER(TRIM(COALESCE(i.estatus, ''))) IN ('EN ATENCION', 'EN ATENCIÓN', 'ASIGNADO') THEN 'EN ATENCION'
        ELSE 'PENDIENTE'
      END AS estatus,
      COALESCE(i.creado_en, NOW()) AS creado,
      i.inicio_atencion,
      CASE WHEN UPPER(TRIM(COALESCE(i.estatus, ''))) = 'FINALIZADO'
           THEN COALESCE(i.finalizado_en, i.creado_en) END AS cerrado,
      i.id_ism_asignado AS id_ism
    FROM public.incidentes i
    WHERE ($2::text IS NULL OR TRIM(i.plaza) = $2)
  )
`;

function leerFiltros(query) {
  const plaza = String(query.plaza || '').trim() || null;
  const turnoNum = Number(query.turno);
  const turno = Number.isSafeInteger(turnoNum) && turnoNum > 0 ? turnoNum : null;
  return { plaza, turno };
}

router.get('/hoy', async (req, res) => {
  const { plaza, turno } = leerFiltros(req.query);
  const params = [turno, plaza];

  try {
    const [personal, cola, flujo, horas, ayer, catalogos] = await Promise.all([
      /* ---------- Estatus de cada ingeniero ---------- */
      pool.query(
        `
        WITH ${CTE_INGENIEROS}, ${CTE_INCIDENTES},
        carga AS (
          SELECT id_ism,
            COUNT(*) FILTER (WHERE estatus = 'EN ATENCION')::int AS abiertos,
            COUNT(*) FILTER (WHERE estatus = 'FINALIZADO' AND cerrado::date = CURRENT_DATE)::int AS finalizados_hoy
          FROM inc
          WHERE id_ism IS NOT NULL
          GROUP BY id_ism
        )
        SELECT
          ing.id,
          ing.nombre,
          ing.turno,
          TO_CHAR(ing.hora_inicio, 'HH24:MI') AS "turnoInicio",
          TO_CHAR(ing.hora_fin, 'HH24:MI') AS "turnoFin",
          ing.trabaja_hoy AS "trabajaHoy",
          CASE
            WHEN pe.tipo = 'VACACIONES' THEN 'vacaciones'
            WHEN rj.hora_entrada IS NOT NULL AND rj.estatus = 'sin_reportar' THEN 'terminada'
            WHEN rj.estatus IS NULL AND pe.tipo = 'PROYECTO' THEN 'proyecto'
            ELSE COALESCE(rj.estatus, 'sin_reportar')
          END AS estatus,
          rj.estatus_actual AS actividad,
          TO_CHAR(rj.hora_entrada, 'HH24:MI') AS entrada,
          TO_CHAR(rj.hora_salida, 'HH24:MI') AS salida,
          TO_CHAR(rj.hora_inicio_comida, 'HH24:MI') AS "inicioComida",
          TO_CHAR(rj.hora_fin_comida, 'HH24:MI') AS "finComida",
          CASE WHEN rj.actualizado_en IS NULL THEN NULL
               ELSE GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (NOW() - rj.actualizado_en)) / 60))::int
          END AS "minutosEnEstatus",
          -- Minutos desde que empezó su turno sin registrar entrada (solo si trabaja hoy)
          CASE
            WHEN rj.hora_entrada IS NULL AND ing.trabaja_hoy AND ing.hora_inicio <= LOCALTIME
                 AND (ing.hora_fin < ing.hora_inicio OR LOCALTIME < ing.hora_fin)
            THEN FLOOR(EXTRACT(EPOCH FROM (LOCALTIME - ing.hora_inicio)) / 60)::int
          END AS "minutosSinReportar",
          actual.folio AS "incidenteFolio",
          actual.resumen AS "incidenteResumen",
          COALESCE(actual.sitio, actual.plaza) AS "incidenteSitio",
          COALESCE(carga.abiertos, 0) AS abiertos,
          COALESCE(carga.finalizados_hoy, 0) AS "finalizadosHoy"
        FROM ing
        LEFT JOIN public.registros_jornada rj
          ON rj.id_ingeniero = ing.id AND rj.fecha = CURRENT_DATE
        LEFT JOIN LATERAL (
          SELECT p.tipo
          FROM public.planeacion_eventos p
          WHERE p.id_usuario = ing.id AND CURRENT_DATE BETWEEN p.fecha_inicio AND p.fecha_fin
          ORDER BY (p.tipo = 'VACACIONES') DESC
          LIMIT 1
        ) pe ON TRUE
        LEFT JOIN LATERAL (
          SELECT inc.folio, inc.resumen, inc.sitio, inc.plaza
          FROM inc
          WHERE inc.id_ism = ing.id AND inc.estatus = 'EN ATENCION'
          ORDER BY (inc.inicio_atencion IS NULL), inc.prioridad, inc.creado
          LIMIT 1
        ) actual ON TRUE
        LEFT JOIN carga ON carga.id_ism = ing.id
        ORDER BY ing.nombre
        `,
        params,
      ),

      /* ---------- Cola de incidentes y onsites abiertos ---------- */
      pool.query(
        `
        WITH ${CTE_INGENIEROS}, ${CTE_INCIDENTES}
        SELECT
          inc.id, inc.folio, inc.resumen, inc.prioridad, inc.estatus,
          inc.plaza, inc.sitio,
          (inc.inicio_atencion IS NOT NULL) AS atendiendo,
          u.nombre_completo AS ingeniero,
          GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (NOW() - inc.creado)) / 60))::int AS "minutosAbierto"
        FROM inc
        LEFT JOIN public.usuarios u ON u.id = inc.id_ism
        WHERE inc.estatus <> 'FINALIZADO'
          AND ($1::int IS NULL OR inc.id_ism IS NULL OR inc.id_ism IN (SELECT id FROM ing))
        ORDER BY inc.prioridad, inc.creado
        LIMIT 30
        `,
        params,
      ),

      /* ---------- Flujo del día ---------- */
      pool.query(
        `
        WITH ${CTE_INGENIEROS}, ${CTE_INCIDENTES},
        filtrados AS (
          SELECT * FROM inc
          WHERE $1::int IS NULL OR inc.id_ism IS NULL OR inc.id_ism IN (SELECT id FROM ing)
        )
        SELECT
          COUNT(*) FILTER (WHERE estatus <> 'FINALIZADO')::int AS abiertos,
          COUNT(*) FILTER (WHERE estatus <> 'FINALIZADO' AND prioridad IN ('P1', 'P2'))::int AS criticos,
          COUNT(*) FILTER (WHERE estatus = 'PENDIENTE')::int AS pendientes,
          COUNT(*) FILTER (WHERE estatus = 'EN ATENCION' AND inicio_atencion IS NULL)::int AS asignados,
          COUNT(*) FILTER (WHERE estatus = 'EN ATENCION' AND inicio_atencion IS NOT NULL)::int AS "enAtencion",
          COUNT(*) FILTER (WHERE estatus = 'FINALIZADO' AND cerrado::date = CURRENT_DATE)::int AS "finalizadosHoy",
          COUNT(*) FILTER (WHERE creado::date = CURRENT_DATE)::int AS "creadosHoy",
          ROUND(AVG(EXTRACT(EPOCH FROM (inicio_atencion - creado)) / 60)
            FILTER (WHERE inicio_atencion IS NOT NULL AND inicio_atencion::date = CURRENT_DATE AND inicio_atencion >= creado))::int AS "respuestaHoy",
          ROUND(AVG(EXTRACT(EPOCH FROM (inicio_atencion - creado)) / 60)
            FILTER (WHERE inicio_atencion IS NOT NULL AND inicio_atencion::date = CURRENT_DATE - 1 AND inicio_atencion >= creado))::int AS "respuestaAyer"
        FROM filtrados
        `,
        params,
      ),

      /* ---------- Disponibilidad por hora: registrado vs. planeado ---------- */
      pool.query(
        `
        WITH ${CTE_INGENIEROS},
        horas AS (
          -- Se mide a la media hora; la hora en curso se mide ahora mismo y las futuras no se miden
          SELECT h, LEAST(MAKE_TIME(h, 30, 0), LOCALTIME) AS punto, (h > EXTRACT(HOUR FROM LOCALTIME)) AS futura
          FROM generate_series(${HORA_INICIO_EJE}, ${HORA_FIN_EJE}) h
        ),
        vac AS (
          SELECT DISTINCT p.id_usuario
          FROM public.planeacion_eventos p
          WHERE p.tipo = 'VACACIONES' AND CURRENT_DATE BETWEEN p.fecha_inicio AND p.fecha_fin
        )
        SELECT
          horas.h,
          -- Presentes a la media hora: con entrada, sin salida aún y fuera de comida
          CASE WHEN horas.futura THEN NULL ELSE (SELECT COUNT(*)::int
             FROM ing
             JOIN public.registros_jornada rj ON rj.id_ingeniero = ing.id AND rj.fecha = CURRENT_DATE
            WHERE rj.hora_entrada <= horas.punto
              AND (rj.hora_salida IS NULL OR rj.hora_salida > horas.punto)
              AND NOT COALESCE(
                    rj.hora_inicio_comida <= horas.punto
                    AND COALESCE(rj.hora_fin_comida, CASE WHEN rj.estatus = 'comida' THEN TIME '23:59:59' END) > horas.punto,
                    FALSE)
          ) END AS registrado,
          -- Planeado: turno vigente que trabaja hoy y cubre esa hora, sin vacaciones
          (SELECT COUNT(*)::int
             FROM ing
            WHERE ing.trabaja_hoy
              AND ing.id NOT IN (SELECT id_usuario FROM vac)
              AND CASE
                    WHEN ing.hora_fin > ing.hora_inicio THEN MAKE_TIME(horas.h, 30, 0) >= ing.hora_inicio AND MAKE_TIME(horas.h, 30, 0) < ing.hora_fin
                    ELSE MAKE_TIME(horas.h, 30, 0) >= ing.hora_inicio OR MAKE_TIME(horas.h, 30, 0) < ing.hora_fin
                  END
          ) AS planeado
        FROM horas
        ORDER BY horas.h
        `,
        [turno],
      ),

      /* ---------- Comparación con ayer ---------- */
      pool.query(
        `
        WITH ${CTE_INGENIEROS}
        SELECT
          COUNT(*) FILTER (WHERE rj.fecha = CURRENT_DATE AND rj.hora_entrada IS NOT NULL)::int AS "entradasHoy",
          COUNT(*) FILTER (WHERE rj.fecha = CURRENT_DATE - 1 AND rj.hora_entrada IS NOT NULL)::int AS "entradasAyer"
        FROM ing
        JOIN public.registros_jornada rj
          ON rj.id_ingeniero = ing.id AND rj.fecha IN (CURRENT_DATE, CURRENT_DATE - 1)
        `,
        [turno],
      ),

      /* ---------- Catálogos para los filtros ---------- */
      Promise.all([
        pool.query(`
          SELECT DISTINCT TRIM(plaza) AS plaza
          FROM public.incidentes
          WHERE plaza IS NOT NULL AND TRIM(plaza) <> ''
          ORDER BY 1
          LIMIT 300
        `),
        pool.query(`
          SELECT id, nombre, TO_CHAR(hora_inicio, 'HH24:MI') AS "horaInicio", TO_CHAR(hora_fin, 'HH24:MI') AS "horaFin"
          FROM public.turnos
          WHERE COALESCE(activo, TRUE) = TRUE
          ORDER BY hora_inicio, nombre
        `),
      ]),
    ]);

    const resumen = {
      total: personal.rows.length,
      mesa: 0,
      campo: 0,
      comida: 0,
      proyecto: 0,
      sin_reportar: 0,
      vacaciones: 0,
      terminada: 0,
    };
    personal.rows.forEach((r) => {
      if (r.estatus in resumen) resumen[r.estatus] += 1;
    });
    // Activos = trabajando ahora (con estatus de jornada distinto de sin reportar / terminada / vacaciones)
    resumen.activos = resumen.mesa + resumen.campo + resumen.comida + resumen.proyecto;
    resumen.plantilla = resumen.total - resumen.vacaciones;

    const horaActual = await pool.query(`SELECT EXTRACT(HOUR FROM LOCALTIME)::int AS h, TO_CHAR(NOW(), 'YYYY-MM-DD') AS fecha`);

    res.json({
      success: true,
      actualizado: new Date().toISOString(),
      data: {
        fecha: horaActual.rows[0].fecha,
        horaActual: horaActual.rows[0].h,
        resumen,
        comparacion: ayer.rows[0] || { entradasHoy: 0, entradasAyer: 0 },
        incidentes: flujo.rows[0],
        ingenieros: personal.rows,
        cola: cola.rows,
        disponibilidad: horas.rows,
        filtros: {
          plazas: catalogos[0].rows.map((r) => r.plaza),
          turnos: catalogos[1].rows,
        },
      },
    });
  } catch (error) {
    console.error('Error en centro/hoy:', error);
    res.status(500).json({ success: false, message: 'No fue posible obtener el centro de operaciones.' });
  }
});

module.exports = router;
