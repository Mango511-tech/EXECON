const pool = require('./pool');
const { bus } = require('./eventos');
const { MAX_ONSITES_ABIERTOS, listarDisponibilidad } = require('./disponibilidad');

/*
  Reparto automático con reglas fijas (migración 011). Hace el trabajo del distribuidor:
    - ICM: disponible (ver disponibilidad.js) y con menos de MAX_ONSITES_ABIERTOS abiertos.
      Gana el de menos carga; si empatan, el que lleva más tiempo sin recibir uno.
    - Mesa de apoyo: en mesa, con menos de MAX_ONSITES_ABIERTOS entre propios y apoyos; mismo desempate.
  Si no hay nadie, el incidente espera y se vuelve a intentar cuando algo cambia
  (alguien se libera, entra a su jornada, se cierra un incidente…). No hay polling.
  Solo toca incidentes con reparto_auto = TRUE: los creados con el reparto prendido.
*/
const CLAVE = 'reparto_automatico';
const CANDADO = 20270101; // evita que dos repartos a la vez pasen el límite por persona

// Cambios que no afectan a quién se puede asignar
const SIN_EFECTO = new Set(['turnos', 'rotacion', 'clientes']);

let lista = false;
async function hayReparto() {
  if (lista) return true;
  const { rows } = await pool.query(`
    SELECT to_regclass('public.ajustes') IS NOT NULL AND (
      SELECT COUNT(*) = 3 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'incidentes'
        AND column_name IN ('reparto_auto', 'asignado_en', 'id_mesa_apoyo')
    ) AS ok
  `);
  lista = rows[0].ok;
  return lista;
}

async function repartoActivo(db = pool) {
  if (!(await hayReparto())) return false;
  const { rows } = await db.query('SELECT valor FROM public.ajustes WHERE clave = $1', [CLAVE]);
  return rows[0]?.valor === 'si';
}

async function guardarReparto(activo, idUsuario) {
  await pool.query(
    `INSERT INTO public.ajustes (clave, valor, actualizado_por) VALUES ($1, $2, $3)
     ON CONFLICT (clave) DO UPDATE SET valor = EXCLUDED.valor, actualizado_por = EXCLUDED.actualizado_por, actualizado_en = NOW()`,
    [CLAVE, activo ? 'si' : 'no', idUsuario],
  );
}

// Estado para la pantalla del supervisor: incidentes que esperan ICM o Mesa.
async function estadoReparto() {
  if (!(await hayReparto())) return { disponible: false, activo: false, sinIcm: 0, sinMesa: 0 };
  const [activo, { rows }] = await Promise.all([
    repartoActivo(),
    pool.query(`
      SELECT COUNT(*) FILTER (WHERE id_ism_asignado IS NULL)::int AS "sinIcm",
             COUNT(*) FILTER (WHERE id_ism_asignado IS NOT NULL AND id_mesa_apoyo IS NULL)::int AS "sinMesa"
      FROM public.incidentes
      WHERE reparto_auto AND COALESCE(estatus, 'PENDIENTE') <> 'FINALIZADO'
    `),
  ]);
  return { disponible: true, activo, ...rows[0] };
}

const marcarReparto = (idIncidente, valor) => (
  pool.query('UPDATE public.incidentes SET reparto_auto = $2 WHERE id = $1', [idIncidente, valor])
);

// Carga y última asignación de cada persona, contando también lo que apoya.
async function leerPersonas(db) {
  const disponibles = (await listarDisponibilidad(db)).filter((p) => p.asignable);
  const { rows } = await db.query(
    `SELECT p.id,
            COUNT(i.id) FILTER (WHERE COALESCE(i.estatus, 'PENDIENTE') <> 'FINALIZADO')::int AS carga,
            EXTRACT(EPOCH FROM MAX(COALESCE(i.asignado_en, i.creado_en::timestamptz)))::float8 AS ultima
       FROM UNNEST($1::int[]) AS p(id)
       LEFT JOIN public.incidentes i ON i.id_ism_asignado = p.id OR i.id_mesa_apoyo = p.id
      GROUP BY p.id`,
    [disponibles.map((p) => p.id)],
  );
  const datos = new Map(rows.map((r) => [r.id, r]));
  return disponibles.map((p) => ({ ...p, carga: datos.get(p.id).carga, ultima: datos.get(p.id).ultima || 0 }));
}

function elegir(personas, sirve) {
  return personas
    .filter((p) => p.carga < MAX_ONSITES_ABIERTOS && sirve(p))
    .sort((a, b) => a.carga - b.carga || a.ultima - b.ultima || a.id - b.id)[0] || null;
}

/** Reparte lo que está en espera. Devuelve cuántos incidentes cambió. */
async function repartir() {
  if (!(await repartoActivo())) return 0;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [CANDADO]);
    const { rows: espera } = await client.query(`
      SELECT id, id_ism_asignado AS icm, id_mesa_apoyo AS mesa
      FROM public.incidentes
      WHERE reparto_auto AND (
        (COALESCE(estatus, 'PENDIENTE') = 'PENDIENTE' AND id_ism_asignado IS NULL)
        OR (COALESCE(estatus, 'PENDIENTE') <> 'FINALIZADO' AND id_ism_asignado IS NOT NULL AND id_mesa_apoyo IS NULL)
      )
      ORDER BY COALESCE(prioridad, 'P3'), creado_en, id
      FOR UPDATE
    `);
    let cambios = 0;
    if (espera.length) {
      const personas = await leerPersonas(client);
      let turno = Date.now() / 1000;
      const sumar = (p) => { p.carga += 1; turno += 0.001; p.ultima = turno; };
      for (const inc of espera) {
        const icm = inc.icm ? null : elegir(personas, (p) => p.tipo === 'ICM');
        if (!inc.icm && !icm) continue; // sin ICM no se aparta a nadie de Mesa
        if (icm) sumar(icm);
        const mesa = inc.mesa ? null : elegir(personas, (p) => p.tipo === 'Mesa' && p.estatus === 'mesa' && p.id !== inc.icm);
        if (mesa) sumar(mesa);
        if (!icm && !mesa) continue;
        await client.query(
          `UPDATE public.incidentes
              SET id_ism_asignado = COALESCE(id_ism_asignado, $2),
                  id_mesa_apoyo = COALESCE(id_mesa_apoyo, $3),
                  asignado_en = CASE WHEN $2::int IS NULL THEN asignado_en ELSE clock_timestamp() END
            WHERE id = $1`,
          [inc.id, icm?.id ?? null, mesa?.id ?? null],
        );
        cambios += 1;
      }
    }
    await client.query('COMMIT');
    if (cambios) bus.emit('cambio', { tipo: 'incidentes', en: Date.now(), reparto: true });
    return cambios;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

// Un reparto a la vez; si llega otro cambio mientras corre, repite al terminar.
let corriendo = false;
let pendiente = false;
async function programar() {
  if (corriendo) { pendiente = true; return; }
  corriendo = true;
  try {
    do {
      pendiente = false;
      await repartir();
    } while (pendiente);
  } catch (error) {
    console.error('Error en el reparto automático:', error.message);
  } finally {
    corriendo = false;
  }
}

function iniciarReparto() {
  bus.on('cambio', (evento) => {
    if (!evento.reparto && !SIN_EFECTO.has(evento.tipo)) programar();
  });
  programar();
}

module.exports = { hayReparto, repartoActivo, guardarReparto, estadoReparto, marcarReparto, repartir, iniciarReparto };
