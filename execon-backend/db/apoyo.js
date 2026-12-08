const pool = require('./pool');

const ES_DISTRIBUIDOR = `LOWER(TRIM(u.rol::text)) IN ('distribuidor', 'distribuidor_onsite') AND COALESCE(u.activo, TRUE) = TRUE`;

let hayColumna = false;

// La columna llega con la migración 005. Se deja de preguntar en cuanto existe.
async function hayColumnaApoyo() {
  if (hayColumna) return true;
  const result = await pool.query(`
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'incidentes' AND column_name = 'id_distribuidor_apoyo'
  `);
  hayColumna = result.rowCount > 0;
  return hayColumna;
}

// Columnas y JOIN del distribuidor de apoyo para un SELECT con public.incidentes i.
async function sqlApoyo() {
  return (await hayColumnaApoyo())
    ? {
      columnas: 'i.id_distribuidor_apoyo AS "idDistribuidorApoyo", apoyo.nombre_completo AS "distribuidorApoyo"',
      join: 'LEFT JOIN public.usuarios apoyo ON apoyo.id = i.id_distribuidor_apoyo',
    }
    : { columnas: 'NULL::int AS "idDistribuidorApoyo", NULL::text AS "distribuidorApoyo"', join: '' };
}

/*
  Lee idDistribuidorApoyo del cuerpo de la petición.
  Devuelve { guardar, id } o { error: { status, body } }.
  Sin la columna: null se omite y un distribuidor responde 409.
*/
async function leerApoyo(body) {
  if (!Object.hasOwn(body, 'idDistribuidorApoyo')) return { guardar: false };
  const valor = body.idDistribuidorApoyo;
  const vacio = valor === null || valor === '' || valor === undefined;

  if (!(await hayColumnaApoyo())) {
    if (vacio) return { guardar: false };
    return {
      error: {
        status: 409,
        body: {
          success: false,
          message: 'Falta correr la migración 005_incidente_distribuidor_apoyo.sql en la base de datos.',
          sinMigracion: true,
        },
      },
    };
  }
  if (vacio) return { guardar: true, id: null };

  const id = Number(valor);
  const valido = Number.isSafeInteger(id) && id > 0 && id <= 2147483647
    && (await pool.query(`SELECT 1 FROM public.usuarios u WHERE u.id = $1 AND ${ES_DISTRIBUIDOR}`, [id])).rowCount > 0;
  if (!valido) {
    return { error: { status: 400, body: { success: false, message: 'El distribuidor de apoyo no existe o no está activo.' } } };
  }
  return { guardar: true, id };
}

module.exports = { ES_DISTRIBUIDOR, hayColumnaApoyo, sqlApoyo, leerApoyo };
