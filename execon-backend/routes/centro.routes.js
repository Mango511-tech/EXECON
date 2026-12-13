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
const { sqlApoyo } = require('../db/apoyo');
const { sqlMesa } = require('../db/mesa');
const { SQL_TASK } = require('../db/ivanti');
const verificarToken = require('../middleware/auth');
const { permitirRoles } = require('../middleware/auth');

const router = express.Router();
router.use(verificarToken);
const soloSupervision = permitirRoles('admin', 'supervisor');
const conDistribuidor = permitirRoles('admin', 'supervisor', 'distribuidor');

const HORA_INICIO_EJE = 7;
const HORA_FIN_EJE = 20;

const ES_INGENIERO = `LOWER(TRIM(u.rol::text)) IN ('ism/mesa', 'ism_mesa', 'ingeniero', 'ism', 'icm') AND u.activo = TRUE`;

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
      i.id_ism_asignado AS id_ism,
      ${SQL_TASK} AS task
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

router.get('/hoy', soloSupervision, async (req, res) => {
  const { plaza, turno } = leerFiltros(req.query);
  const params = [turno, plaza];

  try {
    // El historial de estatus llega con la migración 003; si aún no existe, esas gráficas salen vacías.
    const historial = await pool.query(`SELECT to_regclass('public.historial_estatus') IS NOT NULL AS existe`);
    const hayHistorial = historial.rows[0].existe;

    const [personal, cola, flujo, horas, ayer, catalogos, semana, porHora] = await Promise.all([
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
            WHEN rj.hora_salida IS NOT NULL AND rj.estatus = 'sin_reportar' THEN 'terminada'
            WHEN rj.hora_entrada IS NOT NULL AND rj.estatus = 'sin_reportar' THEN 'offline'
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
          actual.task AS "incidenteTask",
          actual.sitio AS "incidenteSitio",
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
          SELECT inc.folio, inc.resumen, inc.task, inc.sitio, inc.plaza
          FROM inc
          WHERE inc.id_ism = ing.id AND inc.estatus <> 'FINALIZADO'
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
          inc.id, inc.folio, inc.resumen, inc.task, inc.prioridad, inc.estatus,
          inc.plaza, inc.sitio,
          (inc.inicio_atencion IS NOT NULL) AS atendiendo,
          GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (COALESCE(inc.inicio_atencion, inc.cerrado, NOW()) - inc.creado)) / 60))::int AS "demoraMin",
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

      /* ---------- Últimos 7 días (gráficas de las tarjetas) ---------- */
      pool.query(
        `
        WITH ${CTE_INGENIEROS}, ${CTE_INCIDENTES},
        filtrados AS (
          SELECT * FROM inc
          WHERE $1::int IS NULL OR inc.id_ism IS NULL OR inc.id_ism IN (SELECT id FROM ing)
        ),
        dias AS (
          SELECT d::date AS dia FROM generate_series(CURRENT_DATE - 6, CURRENT_DATE, INTERVAL '1 day') d
        )
        SELECT
          TO_CHAR(dias.dia, 'YYYY-MM-DD') AS dia,
          (SELECT COUNT(*)::int FROM ing
            WHERE NOT EXISTS (
                    SELECT 1 FROM public.registros_jornada rj
                    WHERE rj.id_ingeniero = ing.id AND rj.fecha = dias.dia AND rj.hora_entrada IS NOT NULL)
              AND NOT EXISTS (
                    SELECT 1 FROM public.planeacion_eventos p
                    WHERE p.id_usuario = ing.id AND p.tipo = 'VACACIONES' AND dias.dia BETWEEN p.fecha_inicio AND p.fecha_fin)
          ) AS "sinReportar",
          (SELECT COUNT(*)::int FROM filtrados WHERE filtrados.creado::date = dias.dia) AS creados,
          (SELECT ROUND(AVG(EXTRACT(EPOCH FROM (inicio_atencion - creado)) / 60))::int FROM filtrados
            WHERE inicio_atencion IS NOT NULL AND inicio_atencion::date = dias.dia AND inicio_atencion >= creado) AS respuesta
        FROM dias
        ORDER BY dias.dia
        `,
        params,
      ),

      /* ---------- En campo / en mesa por hora hoy (historial de estatus) ---------- */
      hayHistorial
        ? pool.query(
          `
          WITH ${CTE_INGENIEROS},
          horas AS (
            SELECT h, LEAST(CURRENT_DATE + MAKE_TIME(h, 30, 0), NOW()::timestamp) AS punto
            FROM generate_series(${HORA_INICIO_EJE}, LEAST(${HORA_FIN_EJE}, EXTRACT(HOUR FROM LOCALTIME)::int)) h
          )
          SELECT
            horas.h,
            COUNT(*) FILTER (WHERE ult.estatus = 'campo')::int AS campo,
            COUNT(*) FILTER (WHERE ult.estatus = 'mesa')::int AS mesa
          FROM horas
          CROSS JOIN ing
          LEFT JOIN LATERAL (
            SELECT he.estatus
            FROM public.historial_estatus he
            WHERE he.id_ingeniero = ing.id
              AND he.desde >= CURRENT_DATE
              AND he.desde <= horas.punto
            ORDER BY he.desde DESC
            LIMIT 1
          ) ult ON TRUE
          GROUP BY horas.h
          ORDER BY horas.h
          `,
          [turno],
        )
        : Promise.resolve(null),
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
      offline: 0,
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
        series: {
          semana: semana.rows,
          // null = falta la migración 003 (no hay historial que graficar)
          porHora: porHora ? porHora.rows : null,
        },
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

/*
  GET /api/centro/tendencias?periodo=semana|mes|dia

  Pestaña Tendencias. Todo sale de tablas base para que el periodo sí cambie los datos.
    semana = últimos 7 días, mes = últimos 30 días, dia = hoy (por hora).

  Disponibilidad = ingenieros que registraron entrada / ingenieros que debían trabajar.
    "Debía trabajar": tiene turno vigente que incluye ese día de la semana; si no tiene
    asignación de turno, de lunes a viernes. No cuenta vacaciones ni días previos a su alta.
  Reincidencia por estatus (en el periodo):
    sin_reportar = días en que debía trabajar y no registró entrada
    vacaciones   = días de vacaciones planeadas
    campo / mesa / comida / proyecto = veces que entró a ese estatus (historial_estatus);
      para días sin historial (antes de la migración 003) cuenta el último estatus del día.
*/
const DIAS_PERIODO = { semana: 7, mes: 30, dia: 1 };

const CTE_ESPERADOS = `
  ing AS (
    SELECT u.id, COALESCE(u.creado_en::date, DATE '2000-01-01') AS alta
    FROM public.usuarios u WHERE ${ES_INGENIERO}
  ),
  dias AS (
    SELECT d::date AS dia FROM generate_series(CURRENT_DATE - ($1::int - 1), CURRENT_DATE, INTERVAL '1 day') d
  ),
  esperado AS (
    SELECT ing.id, dias.dia
    FROM ing CROSS JOIN dias
    WHERE dias.dia >= ing.alta -- no cuenta días antes de que existiera el usuario
      AND NOT EXISTS (
            SELECT 1 FROM public.planeacion_eventos p
            WHERE p.id_usuario = ing.id AND p.tipo = 'VACACIONES' AND dias.dia BETWEEN p.fecha_inicio AND p.fecha_fin)
      AND CASE
            WHEN EXISTS (
              SELECT 1 FROM public.asignaciones_turno a
              WHERE a.id_ingeniero = ing.id AND COALESCE(a.cancelada, FALSE) = FALSE
                AND dias.dia BETWEEN a.fecha_inicio AND COALESCE(a.fecha_fin, dias.dia))
            THEN EXISTS (
              SELECT 1 FROM public.asignaciones_turno a
              JOIN public.turnos t ON t.id = a.id_turno
              WHERE a.id_ingeniero = ing.id AND COALESCE(a.cancelada, FALSE) = FALSE
                AND dias.dia BETWEEN a.fecha_inicio AND COALESCE(a.fecha_fin, dias.dia)
                AND EXTRACT(ISODOW FROM dias.dia)::int = ANY (t.dias_semana))
            ELSE EXTRACT(ISODOW FROM dias.dia) < 6
          END
  )
`;

router.get('/tendencias', soloSupervision, async (req, res) => {
  const periodo = Object.hasOwn(DIAS_PERIODO, String(req.query.periodo)) ? String(req.query.periodo) : 'semana';
  const nDias = DIAS_PERIODO[periodo];

  try {
    const historial = await pool.query(`SELECT to_regclass('public.historial_estatus') IS NOT NULL AS existe`);
    const hayHistorial = historial.rows[0].existe;

    const disponibilidadSql = periodo === 'dia'
      ? `
        WITH ${CTE_ESPERADOS},
        horas AS (
          SELECT h, LEAST(MAKE_TIME(h, 30, 0), LOCALTIME) AS punto
          FROM generate_series(${HORA_INICIO_EJE}, LEAST(${HORA_FIN_EJE}, EXTRACT(HOUR FROM LOCALTIME)::int)) h
        )
        SELECT
          horas.h AS clave,
          (SELECT COUNT(*) FROM esperado) ::int AS esperados,
          (SELECT COUNT(*)::int
             FROM esperado e
             JOIN public.registros_jornada rj ON rj.id_ingeniero = e.id AND rj.fecha = CURRENT_DATE
            WHERE rj.hora_entrada <= horas.punto
              AND (rj.hora_salida IS NULL OR rj.hora_salida > horas.punto)
              AND NOT COALESCE(
                    rj.hora_inicio_comida <= horas.punto
                    AND COALESCE(rj.hora_fin_comida, CASE WHEN rj.estatus = 'comida' THEN TIME '23:59:59' END) > horas.punto,
                    FALSE)
          ) AS presentes
        FROM horas
        ORDER BY horas.h
        `
      : `
        WITH ${CTE_ESPERADOS}
        SELECT
          TO_CHAR(dias.dia, 'YYYY-MM-DD') AS clave,
          COUNT(e.id)::int AS esperados,
          COUNT(e.id) FILTER (WHERE EXISTS (
            SELECT 1 FROM public.registros_jornada rj
            WHERE rj.id_ingeniero = e.id AND rj.fecha = e.dia AND rj.hora_entrada IS NOT NULL))::int AS presentes
        FROM dias
        LEFT JOIN esperado e ON e.dia = dias.dia
        GROUP BY dias.dia
        ORDER BY dias.dia
        `;

    const cambiosSql = hayHistorial
      ? `
        cambios AS (
          SELECT he.id_ingeniero AS id, he.desde::date AS dia, he.estatus
          FROM public.historial_estatus he
          JOIN ing ON ing.id = he.id_ingeniero
          WHERE he.desde::date BETWEEN CURRENT_DATE - ($1::int - 1) AND CURRENT_DATE
            AND he.estatus IN ('campo', 'mesa', 'comida', 'proyecto')
        ),
        `
      : `
        cambios AS (
          SELECT NULL::int AS id, NULL::date AS dia, NULL::text AS estatus WHERE FALSE
        ),
        `;

    const [disponibilidad, reincidencia] = await Promise.all([
      pool.query(disponibilidadSql, [nDias]),
      pool.query(
        `
        WITH ${CTE_ESPERADOS},
        ${cambiosSql}
        ultimos AS (
          -- Días sin historial: se usa el último estatus guardado del día
          SELECT rj.id_ingeniero AS id, rj.fecha AS dia, rj.estatus
          FROM public.registros_jornada rj
          JOIN ing ON ing.id = rj.id_ingeniero
          WHERE rj.fecha BETWEEN CURRENT_DATE - ($1::int - 1) AND CURRENT_DATE
            AND rj.estatus IN ('campo', 'mesa', 'comida', 'proyecto')
            AND NOT EXISTS (SELECT 1 FROM cambios c WHERE c.id = rj.id_ingeniero AND c.dia = rj.fecha)
        ),
        estatus AS (
          SELECT estatus FROM cambios
          UNION ALL
          SELECT estatus FROM ultimos
          UNION ALL
          SELECT 'sin_reportar' FROM esperado e
           WHERE NOT EXISTS (
             SELECT 1 FROM public.registros_jornada rj
             WHERE rj.id_ingeniero = e.id AND rj.fecha = e.dia AND rj.hora_entrada IS NOT NULL)
          UNION ALL
          SELECT 'vacaciones' FROM ing CROSS JOIN dias
           WHERE EXISTS (
             SELECT 1 FROM public.planeacion_eventos p
             WHERE p.id_usuario = ing.id AND p.tipo = 'VACACIONES' AND dias.dia BETWEEN p.fecha_inicio AND p.fecha_fin)
        )
        SELECT estatus, COUNT(*)::int AS total FROM estatus GROUP BY estatus
        `,
        [nDias],
      ),
    ]);

    const serie = disponibilidad.rows.map((r) => ({
      clave: r.clave,
      esperados: r.esperados,
      presentes: r.presentes,
      porcentaje: r.esperados > 0 ? Math.round((r.presentes / r.esperados) * 100) : null,
    }));
    const conDato = serie.filter((r) => r.porcentaje != null);
    const promedio = conDato.length
      ? Math.round(conDato.reduce((a, r) => a + r.porcentaje, 0) / conDato.length)
      : null;

    res.json({
      success: true,
      data: {
        periodo,
        disponibilidad: serie,
        promedio,
        reincidencia: reincidencia.rows,
      },
    });
  } catch (error) {
    console.error('Error en centro/tendencias:', error);
    res.status(500).json({ success: false, message: 'No fue posible obtener las tendencias.' });
  }
});

/* =========================================================
   GET /api/centro/incidentes
   Vista "Incidentes y Onsites": indicadores, gráficas,
   ingenieros libres en mesa y lista de trabajo del día.
   ========================================================= */
router.get('/incidentes', conDistribuidor, async (req, res) => {
  const params = [null, null];
  // Consultas que solo usan incidentes: el filtro de plaza queda como $1
  const CTE_INC = CTE_INCIDENTES.replaceAll('$2', '$1');
  const soloInc = [null];
  try {
    const historial = await pool.query(`SELECT to_regclass('public.historial_estatus') IS NOT NULL AS existe`);
    const hayHistorial = historial.rows[0].existe;

    const apoyo = await sqlApoyo();
    const mesa = await sqlMesa();

    const [resumen, semana, porHora, libres, lista, ocupados, mesaPorHora] = await Promise.all([
      /* ---------- Indicadores ---------- */
      pool.query(
        `
        WITH ${CTE_INC}
        SELECT
          COUNT(*) FILTER (WHERE estatus = 'PENDIENTE')::int AS pendientes,
          COUNT(*) FILTER (WHERE estatus = 'PENDIENTE' AND id_ism IS NULL AND prioridad IN ('P1', 'P2'))::int AS "criticosPendientes",
          COUNT(*) FILTER (WHERE estatus = 'EN ATENCION')::int AS "enAtencion",
          MAX(EXTRACT(EPOCH FROM (NOW() - COALESCE(inicio_atencion, creado))) / 60)
            FILTER (WHERE estatus = 'EN ATENCION')::int AS "masLargoMin",
          COUNT(*) FILTER (WHERE estatus = 'PENDIENTE' AND id_ism IS NULL)::int AS "porAsignar",
          COUNT(*) FILTER (WHERE estatus = 'EN ATENCION' AND inicio_atencion IS NULL)::int AS "porIniciar",
          COUNT(*) FILTER (WHERE estatus = 'EN ATENCION' AND inicio_atencion IS NOT NULL)::int AS atendiendo,
          FLOOR(MAX(EXTRACT(EPOCH FROM (NOW() - inicio_atencion)) / 60)
            FILTER (WHERE estatus = 'EN ATENCION'))::int AS "atendiendoMaxMin",
          COUNT(*) FILTER (WHERE estatus = 'FINALIZADO' AND cerrado::date = CURRENT_DATE)::int AS "finalizadosHoy",
          COUNT(*) FILTER (WHERE estatus = 'FINALIZADO' AND cerrado::date = CURRENT_DATE - 1)::int AS "finalizadosAyer",
          COUNT(*) FILTER (WHERE creado::date = CURRENT_DATE)::int AS "creadosHoy",
          COUNT(*)::int AS total
        FROM inc
        `,
        soloInc,
      ),

      /* ---------- Últimos 7 días ---------- */
      pool.query(
        `
        WITH ${CTE_INC},
        dias AS (
          SELECT d::date AS dia FROM generate_series(CURRENT_DATE - 6, CURRENT_DATE, INTERVAL '1 day') d
        )
        SELECT
          TO_CHAR(dias.dia, 'YYYY-MM-DD') AS dia,
          (SELECT COUNT(*)::int FROM inc WHERE inc.creado::date = dias.dia) AS creados,
          -- Abiertos al terminar el día (o ahora, para hoy)
          (SELECT COUNT(*)::int FROM inc
            WHERE inc.creado < dias.dia + 1
              AND (inc.cerrado IS NULL OR inc.cerrado >= dias.dia + 1)) AS abiertos,
          (SELECT COUNT(*)::int FROM inc WHERE inc.estatus = 'FINALIZADO' AND inc.cerrado::date = dias.dia) AS finalizados,
          (SELECT ROUND(AVG(EXTRACT(EPOCH FROM (inicio_atencion - creado)) / 60))::int FROM inc
            WHERE inicio_atencion IS NOT NULL AND inicio_atencion::date = dias.dia AND inicio_atencion >= creado) AS respuesta,
          (SELECT ROUND(AVG(EXTRACT(EPOCH FROM (cerrado - inicio_atencion)) / 60))::int FROM inc
            WHERE estatus = 'FINALIZADO' AND inicio_atencion IS NOT NULL AND cerrado::date = dias.dia AND cerrado >= inicio_atencion) AS duracion
        FROM dias
        ORDER BY dias.dia
        `,
        soloInc,
      ),

      /* ---------- Creados y finalizados por hora hoy ---------- */
      pool.query(
        `
        WITH ${CTE_INC}
        SELECT
          h,
          (SELECT COUNT(*)::int FROM inc WHERE inc.creado::date = CURRENT_DATE AND EXTRACT(HOUR FROM inc.creado) = h) AS creados,
          (SELECT COUNT(*)::int FROM inc WHERE inc.estatus = 'FINALIZADO' AND inc.cerrado::date = CURRENT_DATE AND EXTRACT(HOUR FROM inc.cerrado) = h) AS finalizados,
          (h > EXTRACT(HOUR FROM LOCALTIME)) AS futura
        FROM generate_series(0, 23) h
        ORDER BY h
        `,
        soloInc,
      ),

      /* ---------- Ingenieros en mesa hoy, sin incidente en atención ---------- */
      pool.query(
        `
        WITH ${CTE_INGENIEROS}, ${CTE_INCIDENTES}
        SELECT
          ing.id,
          ing.nombre,
          rj.estatus_actual AS actividad,
          CASE WHEN rj.actualizado_en IS NULL THEN NULL
               ELSE GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (NOW() - rj.actualizado_en)) / 60))::int
          END AS "minutosEnMesa",
          (SELECT COUNT(*)::int FROM inc WHERE inc.id_ism = ing.id AND inc.estatus = 'FINALIZADO' AND inc.cerrado::date = CURRENT_DATE) AS "finalizadosHoy"
        FROM ing
        JOIN public.registros_jornada rj ON rj.id_ingeniero = ing.id AND rj.fecha = CURRENT_DATE
        WHERE rj.estatus = 'mesa'
          AND rj.hora_salida IS NULL
          AND NOT EXISTS (SELECT 1 FROM inc WHERE inc.id_ism = ing.id AND inc.estatus <> 'FINALIZADO')
        ORDER BY rj.actualizado_en NULLS LAST, ing.nombre
        `,
        params,
      ),

      /* ---------- Lista de trabajo: abiertos + cerrados hoy ---------- */
      pool.query(
        `
        WITH ${CTE_INC}
        SELECT
          inc.id, inc.folio, inc.resumen, inc.task, inc.prioridad, inc.estatus, inc.plaza, inc.sitio,
          inc.id_ism AS "idIsm",
          u.nombre_completo AS ingeniero,
          i.descripcion,
          TO_CHAR(inc.creado, 'YYYY-MM-DD"T"HH24:MI') AS creado,
          GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (COALESCE(inc.cerrado, NOW()) - inc.creado)) / 60))::int AS "minutosAbierto",
          CASE WHEN inc.inicio_atencion IS NOT NULL
               THEN GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (COALESCE(inc.cerrado, NOW()) - inc.inicio_atencion)) / 60))::int
          END AS "minutosAtencion",
          (inc.inicio_atencion IS NOT NULL) AS atendiendo,
          GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (COALESCE(inc.inicio_atencion, inc.cerrado, NOW()) - inc.creado)) / 60))::int AS "demoraMin",
          COALESCE(i.compania, i.cliente_nombre) AS cliente,
          TO_CHAR(i.inicio_atencion, 'YYYY-MM-DD"T"HH24:MI') AS atencion,
          TO_CHAR(i.finalizado_en, 'YYYY-MM-DD"T"HH24:MI') AS finalizado,
          ${apoyo.columnas},
          ${mesa.columnas}
        FROM inc
        JOIN public.incidentes i ON i.id = inc.id
        ${apoyo.join}
        ${mesa.join}
        LEFT JOIN public.usuarios u ON u.id = inc.id_ism
        WHERE inc.estatus <> 'FINALIZADO' OR inc.cerrado::date = CURRENT_DATE
        ORDER BY
          CASE inc.estatus WHEN 'PENDIENTE' THEN 0 WHEN 'EN ATENCION' THEN 1 ELSE 2 END,
          CASE WHEN inc.estatus = 'FINALIZADO' THEN NULL ELSE inc.prioridad END,
          CASE WHEN inc.estatus = 'FINALIZADO' THEN inc.cerrado END DESC,
          inc.creado
        LIMIT 300
        `,
        soloInc,
      ),

      /* ---------- Ocupados: con incidente en atención o fuera de mesa ---------- */
      pool.query(
        `
        WITH ${CTE_INGENIEROS}, ${CTE_INCIDENTES}
        SELECT
          ing.id,
          ing.nombre,
          rj.estatus,
          CASE WHEN rj.actualizado_en IS NULL THEN NULL
               ELSE GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (NOW() - rj.actualizado_en)) / 60))::int
          END AS "minutosEnEstatus",
          actual.folio
        FROM ing
        LEFT JOIN public.registros_jornada rj
          ON rj.id_ingeniero = ing.id AND rj.fecha = CURRENT_DATE AND rj.hora_salida IS NULL
        LEFT JOIN LATERAL (
          SELECT inc.folio
          FROM inc
          WHERE inc.id_ism = ing.id AND inc.estatus <> 'FINALIZADO'
          ORDER BY (inc.inicio_atencion IS NULL), inc.prioridad, inc.creado
          LIMIT 1
        ) actual ON TRUE
        WHERE actual.folio IS NOT NULL OR rj.estatus IN ('campo', 'comida', 'proyecto')
        ORDER BY ing.nombre
        `,
        params,
      ),

      /* ---------- Ingenieros en mesa por hora hoy (historial) ---------- */
      hayHistorial
        ? pool.query(
          `
          WITH ${CTE_INGENIEROS},
          horas AS (
            SELECT h, LEAST(CURRENT_DATE + MAKE_TIME(h, 30, 0), LOCALTIMESTAMP) AS punto, (h > EXTRACT(HOUR FROM LOCALTIME)) AS futura
            FROM generate_series(${HORA_INICIO_EJE}, ${HORA_FIN_EJE}) h
          )
          SELECT horas.h,
            CASE WHEN horas.futura THEN NULL ELSE (
              SELECT COUNT(*)::int FROM ing
              WHERE (SELECT he.estatus FROM public.historial_estatus he
                      WHERE he.id_ingeniero = ing.id
                        AND he.desde::date = CURRENT_DATE
                        AND he.desde <= horas.punto::timestamptz
                      ORDER BY he.desde DESC LIMIT 1) = 'mesa'
            ) END AS mesa
          FROM horas
          ORDER BY horas.h
          `,
          [null],
        )
        : Promise.resolve(null),
    ]);

    res.json({
      success: true,
      actualizado: new Date().toISOString(),
      data: {
        resumen: resumen.rows[0],
        semana: semana.rows,
        porHora: porHora.rows,
        libres: libres.rows,
        ocupados: ocupados.rows,
        incidentes: lista.rows,
        mesaPorHora: mesaPorHora ? mesaPorHora.rows.map((r) => r.mesa) : null,
      },
    });
  } catch (error) {
    console.error('Error en /api/centro/incidentes:', error);
    res.status(500).json({ success: false, message: 'No fue posible obtener los incidentes.' });
  }
});

/* =========================================================
   GET /api/centro/ism-ahora
   Tabla "ISM/MESA ahora" del distribuidor: estado, incidente actual
   y turno de hoy. No incluye entradas, salidas ni comidas.

   plaza del ISM (usuarios no la guarda): la del sitio registrado hoy, la de
   su incidente en atención o la del último que cerró hoy; si no hay, null.
   ========================================================= */
router.get('/ism-ahora', conDistribuidor, async (req, res) => {
  try {
    const historial = await pool.query(`SELECT to_regclass('public.historial_estatus') IS NOT NULL AS existe`);

    const [personal, campoPorHora] = await Promise.all([
      pool.query(
        `
        WITH ${CTE_INGENIEROS}, ${CTE_INCIDENTES}
        SELECT
          ing.id,
          ing.nombre,
          ing.turno,
          TO_CHAR(ing.hora_inicio, 'HH24:MI') AS "turnoInicio",
          TO_CHAR(ing.hora_fin, 'HH24:MI') AS "turnoFin",
          est.estatus,
          (est.estatus = 'mesa' AND rj.hora_salida IS NULL AND actual.id IS NULL) AS libre,
          CASE WHEN rj.actualizado_en IS NULL THEN NULL
               ELSE GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (NOW() - rj.actualizado_en)) / 60))::int
          END AS "minutosEnEstatus",
          COALESCE(NULLIF(TRIM(s.plaza_cliente), ''), actual.plaza, ultimo.plaza) AS plaza,
          actual.folio AS "incidenteFolio",
          actual.resumen AS "incidenteResumen",
          actual.task AS "incidenteTask",
          -- Minutos en la tarea que está atendiendo (null si no ha iniciado ninguna)
          CASE WHEN actual.inicio_atencion IS NULL THEN NULL
               ELSE GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (NOW() - actual.inicio_atencion)) / 60))::int
          END AS "minutosAtencion",
          -- Hora en que terminó su última tarea de hoy (solo si no tiene otra abierta)
          CASE WHEN actual.id IS NULL THEN TO_CHAR(ultimo.cerrado, 'HH24:MI') END AS "terminoHoy",
          (SELECT COUNT(*)::int FROM inc
            WHERE inc.id_ism = ing.id
              AND (inc.estatus <> 'FINALIZADO' OR inc.cerrado::date = CURRENT_DATE)) AS "incidentesHoy"
        FROM ing
        LEFT JOIN public.registros_jornada rj
          ON rj.id_ingeniero = ing.id AND rj.fecha = CURRENT_DATE
        LEFT JOIN public.sitios s ON s.id_sitio = rj.id_sitio
        LEFT JOIN LATERAL (
          SELECT p.tipo
          FROM public.planeacion_eventos p
          WHERE p.id_usuario = ing.id AND CURRENT_DATE BETWEEN p.fecha_inicio AND p.fecha_fin
          ORDER BY (p.tipo = 'VACACIONES') DESC
          LIMIT 1
        ) pe ON TRUE
        CROSS JOIN LATERAL (
          SELECT CASE
            WHEN pe.tipo = 'VACACIONES' THEN 'vacaciones'
            WHEN rj.hora_salida IS NOT NULL AND rj.estatus = 'sin_reportar' THEN 'terminada'
            WHEN rj.hora_entrada IS NOT NULL AND rj.estatus = 'sin_reportar' THEN 'offline'
            WHEN rj.estatus IS NULL AND pe.tipo = 'PROYECTO' THEN 'proyecto'
            ELSE COALESCE(rj.estatus, 'sin_reportar')
          END AS estatus
        ) est
        LEFT JOIN LATERAL (
          SELECT inc.id, inc.folio, inc.resumen, inc.task, inc.plaza, inc.inicio_atencion
          FROM inc
          WHERE inc.id_ism = ing.id AND inc.estatus <> 'FINALIZADO'
          ORDER BY (inc.inicio_atencion IS NULL), inc.prioridad, inc.creado
          LIMIT 1
        ) actual ON TRUE
        LEFT JOIN LATERAL (
          SELECT inc.plaza, inc.cerrado
          FROM inc
          WHERE inc.id_ism = ing.id AND inc.cerrado::date = CURRENT_DATE
          ORDER BY inc.cerrado DESC
          LIMIT 1
        ) ultimo ON TRUE
        ORDER BY libre DESC, (est.estatus = 'mesa') DESC, (est.estatus = 'campo') DESC,
                 (est.estatus IN ('comida', 'proyecto')) DESC, rj.actualizado_en NULLS LAST, ing.nombre
        `,
        [null, null],
      ),

      historial.rows[0].existe
        ? pool.query(
          `
          WITH ${CTE_INGENIEROS},
          horas AS (
            SELECT h, LEAST(CURRENT_DATE + MAKE_TIME(h, 30, 0), LOCALTIMESTAMP) AS punto
            FROM generate_series(${HORA_INICIO_EJE}, LEAST(${HORA_FIN_EJE}, EXTRACT(HOUR FROM LOCALTIME)::int)) h
          )
          SELECT horas.h,
            (SELECT COUNT(*)::int FROM ing
              WHERE (SELECT he.estatus FROM public.historial_estatus he
                      WHERE he.id_ingeniero = ing.id
                        AND he.desde >= CURRENT_DATE
                        AND he.desde <= horas.punto::timestamptz
                      ORDER BY he.desde DESC LIMIT 1) = 'campo') AS campo
          FROM horas
          ORDER BY horas.h
          `,
          [null],
        )
        : Promise.resolve(null),
    ]);

    res.json({
      success: true,
      data: {
        ingenieros: personal.rows,
        campoPorHora: campoPorHora ? campoPorHora.rows.map((r) => r.campo) : null,
      },
    });
  } catch (error) {
    console.error('Error en /api/centro/ism-ahora:', error);
    res.status(500).json({ success: false, message: 'No fue posible obtener el estado de los ISM/MESA.' });
  }
});

module.exports = router;
