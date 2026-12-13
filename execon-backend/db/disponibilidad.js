const pool = require('./pool');

// Máximo de actividades abiertas (incidentes asignados sin finalizar, onsite o no) por ISM/MESA.
const MAX_ONSITES_ABIERTOS = 2;

/*
  Disponibilidad de cada ISM/MESA para recibir un incidente.
  No se asigna si:
    - tiene vacaciones o proyecto en Planeación hoy, o ese estatus en su jornada;
    - no ha registrado entrada hoy o ya terminó su jornada (Offline / fuera de jornada);
    - está en Lunch, Break o comida;
    - ya tiene MAX_ONSITES_ABIERTOS onsites abiertos.
  $1 = ids de ISM a revisar (NULL = todos los ISM/MESA activos)
  $2 = incidente que se está reasignando (no cuenta como abierto)
*/
const SQL_DISPONIBILIDAD = `
  SELECT
    u.id,
    u.nombre_completo AS nombre,
    CASE WHEN LOWER(TRIM(u.rol::text)) = 'icm' THEN 'ICM' ELSE 'Mesa' END AS tipo,
    rj.estatus,
    rj.estatus_actual AS actividad,
    pe.tipo AS planeado,
    COALESCE(carga.abiertos, 0)::int AS abiertos,
    CASE
      WHEN pe.tipo = 'VACACIONES' OR rj.estatus = 'vacaciones' THEN 'De vacaciones'
      WHEN pe.tipo = 'PROYECTO' OR rj.estatus = 'proyecto' THEN 'En proyecto'
      WHEN rj.id IS NULL OR rj.hora_entrada IS NULL THEN 'Sin entrada hoy (fuera de jornada)'
      WHEN rj.hora_salida IS NOT NULL THEN 'Jornada terminada'
      WHEN rj.estatus = 'sin_reportar' THEN 'Fuera de línea'
      WHEN rj.estatus = 'comida' THEN 'En ' || COALESCE(NULLIF(rj.estatus_actual, ''), 'comida')
      WHEN rj.estatus NOT IN ('mesa', 'campo') THEN 'No disponible'
      WHEN COALESCE(carga.abiertos, 0) >= ${MAX_ONSITES_ABIERTOS} THEN '${MAX_ONSITES_ABIERTOS} actividades abiertas'
    END AS motivo
  FROM public.usuarios u
  LEFT JOIN public.registros_jornada rj ON rj.id_ingeniero = u.id AND rj.fecha = CURRENT_DATE
  LEFT JOIN LATERAL (
    SELECT UPPER(p.tipo) AS tipo
    FROM public.planeacion_eventos p
    WHERE p.id_usuario = u.id AND CURRENT_DATE BETWEEN p.fecha_inicio AND p.fecha_fin
    ORDER BY (UPPER(p.tipo) = 'VACACIONES') DESC
    LIMIT 1
  ) pe ON TRUE
  LEFT JOIN LATERAL (
    SELECT COUNT(*) AS abiertos
    FROM public.incidentes i
    WHERE i.id_ism_asignado = u.id
      AND COALESCE(i.estatus, 'PENDIENTE') <> 'FINALIZADO'
      AND ($2::int IS NULL OR i.id <> $2::int)
  ) carga ON TRUE
  WHERE ($1::int[] IS NULL OR u.id = ANY($1::int[]))
    AND ($1::int[] IS NOT NULL OR (LOWER(TRIM(u.rol::text)) IN ('ism/mesa', 'ism_mesa', 'ingeniero', 'ism', 'icm') AND u.activo = TRUE))
  ORDER BY (CASE WHEN rj.estatus = 'mesa' THEN 0 ELSE 1 END), u.nombre_completo
`;

async function listarDisponibilidad(db = pool) {
  const { rows } = await db.query(SQL_DISPONIBILIDAD, [null, null]);
  return rows.map((r) => ({ ...r, asignable: !r.motivo }));
}

/** null si se puede asignar; si no, el motivo en texto para el 409. */
async function motivoNoAsignable(idIsm, idIncidente = null, db = pool) {
  const { rows } = await db.query(SQL_DISPONIBILIDAD, [[Number(idIsm)], idIncidente ? Number(idIncidente) : null]);
  if (!rows.length) return 'El ingeniero indicado no existe.';
  const r = rows[0];
  return r.motivo ? `No se puede asignar a ${r.nombre}: ${r.motivo.toLowerCase()}.` : null;
}

module.exports = { MAX_ONSITES_ABIERTOS, listarDisponibilidad, motivoNoAsignable };
