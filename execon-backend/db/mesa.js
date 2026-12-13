const pool = require('./pool');

/*
  Incidente con dos personas: el ingeniero asignado (id_ism_asignado: ICM, o Mesa
  mientras no haya ICM) y la persona de Mesa que lo apoya (id_mesa_apoyo, migración 010).
  Sin la columna todo sigue funcionando como antes.
*/
const ROLES_MESA = `('ism/mesa', 'ism_mesa', 'ingeniero', 'ism')`;
const ES_MESA = `LOWER(TRIM(u.rol::text)) IN ${ROLES_MESA} AND COALESCE(u.activo, TRUE) = TRUE`;

// Etiqueta del estatus de hoy de una persona (alias de registros_jornada).
const estatusDe = (rj) => `CASE
  WHEN ${rj}.id IS NULL OR ${rj}.hora_entrada IS NULL THEN 'Sin entrada'
  WHEN ${rj}.hora_salida IS NOT NULL THEN 'Jornada terminada'
  WHEN ${rj}.estatus = 'sin_reportar' THEN 'Offline'
  ELSE COALESCE(NULLIF(TRIM(${rj}.estatus_actual), ''), ${rj}.estatus) END`;

let hayColumna = false;
async function hayColumnaMesa() {
  if (hayColumna) return true;
  const result = await pool.query(`
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'incidentes' AND column_name = 'id_mesa_apoyo'
  `);
  hayColumna = result.rowCount > 0;
  return hayColumna;
}

/*
  Columnas y JOIN para un SELECT con public.incidentes i:
  idMesaApoyo, mesaApoyo, mesaApoyoEstatus (estatus de hoy de quien apoya)
  e ingenieroEstatus (estatus de hoy del asignado).
  mio(p): condición "el incidente es mío" (asignado o apoyo) para el usuario $p.
*/
async function sqlMesa() {
  const conColumna = await hayColumnaMesa();
  const ingeniero = `LEFT JOIN public.registros_jornada rji ON rji.id_ingeniero = i.id_ism_asignado AND rji.fecha = CURRENT_DATE`;
  if (!conColumna) {
    return {
      columnas: `NULL::int AS "idMesaApoyo", NULL::text AS "mesaApoyo", NULL::text AS "mesaApoyoEstatus",
        CASE WHEN i.id_ism_asignado IS NULL THEN NULL ELSE ${estatusDe('rji')} END AS "ingenieroEstatus"`,
      join: ingeniero,
      mio: (p) => `i.id_ism_asignado = ${p}`,
    };
  }
  return {
    columnas: `i.id_mesa_apoyo AS "idMesaApoyo", mesa.nombre_completo AS "mesaApoyo",
      CASE WHEN i.id_mesa_apoyo IS NULL THEN NULL ELSE ${estatusDe('rjm')} END AS "mesaApoyoEstatus",
      CASE WHEN i.id_ism_asignado IS NULL THEN NULL ELSE ${estatusDe('rji')} END AS "ingenieroEstatus"`,
    join: `LEFT JOIN public.usuarios mesa ON mesa.id = i.id_mesa_apoyo
      LEFT JOIN public.registros_jornada rjm ON rjm.id_ingeniero = i.id_mesa_apoyo AND rjm.fecha = CURRENT_DATE
      ${ingeniero}`,
    mio: (p) => `(i.id_ism_asignado = ${p} OR i.id_mesa_apoyo = ${p})`,
  };
}

/*
  Lee idMesaApoyo del cuerpo de la petición: { guardar, id } o { error: { status, body } }.
  Sin la columna: null se omite y un valor responde 409 (sinMigracion).
*/
async function leerMesa(body) {
  if (!Object.hasOwn(body, 'idMesaApoyo')) return { guardar: false };
  const valor = body.idMesaApoyo;
  const vacio = valor === null || valor === '' || valor === undefined;
  if (!(await hayColumnaMesa())) {
    if (vacio) return { guardar: false };
    return {
      error: {
        status: 409,
        body: { success: false, message: 'Falta correr la migración 010_incidente_mesa_apoyo.sql en la base de datos.', sinMigracion: true },
      },
    };
  }
  if (vacio) return { guardar: true, id: null };
  const id = Number(valor);
  const valido = Number.isSafeInteger(id) && id > 0 && id <= 2147483647
    && (await pool.query(`SELECT 1 FROM public.usuarios u WHERE u.id = $1 AND ${ES_MESA}`, [id])).rowCount > 0;
  if (!valido) {
    return { error: { status: 400, body: { success: false, message: 'La persona de Mesa de apoyo no existe o no está activa.' } } };
  }
  return { guardar: true, id };
}

async function guardarMesa(idIncidente, mesa, db = pool) {
  if (!mesa.guardar) return;
  await db.query('UPDATE public.incidentes SET id_mesa_apoyo = $2 WHERE id = $1', [idIncidente, mesa.id]);
}

module.exports = { ES_MESA, hayColumnaMesa, sqlMesa, leerMesa, guardarMesa };
