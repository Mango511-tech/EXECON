const pool = require('./pool');

// Columnas de la migración 007. Las lecturas usan to_jsonb(i)->>'...' para no fallar
// si todavía no existe la columna; las escrituras revisan aquí antes de guardar.
let hayColumnas = false;
async function hayColumnasIvanti() {
  if (hayColumnas) return true;
  const result = await pool.query(`
    SELECT COUNT(*)::int AS n FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'incidentes' AND column_name IN ('task_ivanti', 'cause_code')
  `);
  hayColumnas = result.rows[0].n === 2;
  return hayColumnas;
}

// Lectura segura para un SELECT con public.incidentes i
const SQL_TASK = `NULLIF(TRIM(to_jsonb(i)->>'task_ivanti'), '')`;
const SQL_CAUSE_CODE = `NULLIF(TRIM(to_jsonb(i)->>'cause_code'), '')`;

// Identificadores de Ivanti: solo dígitos.
const SOLO_DIGITOS = /^\d{1,30}$/;

module.exports = { hayColumnasIvanti, SQL_TASK, SQL_CAUSE_CODE, SOLO_DIGITOS };
