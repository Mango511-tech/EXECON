/*
  TURNOS POR POSICIONES Y ROTACIÓN (migración 004_turnos_posiciones.sql)

  GET    /api/rotacion                         todo lo que la vista de Turnos necesita
  POST   /api/rotacion/equipos/:id/periodos    genera el siguiente periodo rotando posiciones
  PUT    /api/rotacion/periodos/:id            cambia las fechas de un periodo
  DELETE /api/rotacion/periodos/:id            borra un periodo (y sus asignaciones)
  PUT    /api/rotacion/periodos/:p/posiciones/:pos  quién ocupa una posición en un periodo (vacío = sin asignar)
  POST   /api/rotacion/vincular                liga nombres sin usuario con usuarios existentes

  Rotación: con orden_rotacion = {10,9,8,7,6,4,3,2,1}, quien está en 10 pasa a 9,
  9 pasa a 8 ... y 1 pasa a 10. Las posiciones fijas (o fuera del orden) no se mueven.
*/

const express = require('express');
const pool = require('../db/pool');
const verificarToken = require('../middleware/auth');
const { permitirRoles } = require('../middleware/auth');

const router = express.Router();
router.use(verificarToken, permitirRoles('admin', 'supervisor'));

const esId = (v) => /^\d+$/.test(String(v ?? '')) && Number(v) > 0 && Number.isSafeInteger(Number(v));
const esFecha = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
  && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
const hhmm = (t) => (t ? String(t).slice(0, 5) : null);

const SQL_VINCULAR = `
  UPDATE rotacion_asignaciones a
     SET id_usuario = m.id_usuario
    FROM (
      SELECT ra.id, MIN(u.id) AS id_usuario, COUNT(*) AS n
        FROM rotacion_asignaciones ra
        JOIN usuarios u ON u.activo IS NOT FALSE
         AND NOT EXISTS (
           SELECT 1
             FROM regexp_split_to_table(lower(translate(ra.nombre, 'ÁÉÍÓÚÜÑáéíóúüñ.', 'AEIOUUNaeiouun ')), '\\s+') AS t(palabra)
            WHERE t.palabra <> ''
              AND position(t.palabra IN lower(translate(u.nombre_completo, 'ÁÉÍÓÚÜÑáéíóúüñ', 'AEIOUUNaeiouun'))) = 0
         )
       WHERE ra.id_usuario IS NULL AND ra.nombre IS NOT NULL
       GROUP BY ra.id
    ) m
   WHERE a.id = m.id AND m.n = 1`;

function errorTablas(res, error) {
  if (error.code === '42P01') {
    return res.status(409).json({
      mensaje: 'Falta correr la migración 004_turnos_posiciones.sql en la base de datos.',
      sinMigracion: true,
    });
  }
  console.error('[rotacion]', error);
  return res.status(500).json({ mensaje: 'No fue posible consultar los turnos por posición.' });
}

router.get('/', async (req, res) => {
  try {
    // ?tipo=mesa|campo. Si la BD aún no tiene la columna tipo (migración 008), todo cuenta como mesa.
    const tipo = req.query.tipo === 'campo' ? 'campo' : 'mesa';
    const conTipo = (await pool.query(
      "SELECT 1 FROM information_schema.columns WHERE table_name = 'equipos_turno' AND column_name = 'tipo'",
    )).rowCount > 0;
    const [equipos, posiciones, horarios, periodos, asignaciones, actividades, usuarios, hoy] = await Promise.all([
      conTipo
        ? pool.query('SELECT id, nombre, orden_rotacion, semanas_periodo FROM equipos_turno WHERE activo AND tipo = $1 ORDER BY orden, id', [tipo])
        : pool.query("SELECT id, nombre, orden_rotacion, semanas_periodo FROM equipos_turno WHERE activo AND $1::text = 'mesa' ORDER BY orden, id", [tipo]),
      pool.query('SELECT id, id_equipo, numero, fija, comida_inicio, comida_fin FROM posiciones_turno ORDER BY id_equipo, numero'),
      pool.query('SELECT id_posicion, dia_semana, hora_inicio, hora_fin FROM posicion_horarios'),
      pool.query(`SELECT id, id_equipo, to_char(fecha_inicio, 'YYYY-MM-DD') AS inicio,
                         to_char(fecha_fin, 'YYYY-MM-DD') AS fin
                    FROM rotacion_periodos ORDER BY id_equipo, fecha_inicio`),
      pool.query(`SELECT a.id, a.id_periodo, a.id_posicion, a.id_usuario, a.nombre, u.nombre_completo
                    FROM rotacion_asignaciones a
                    LEFT JOIN usuarios u ON u.id = a.id_usuario`),
      pool.query(`SELECT id, id_equipo, canal, orden_canal, dia_semana, hora_inicio, hora_fin, id_posicion, responsable
                    FROM actividades_turno ORDER BY orden_canal, canal, dia_semana, hora_inicio`),
      pool.query(`SELECT id, nombre_completo FROM usuarios
                   WHERE activo IS NOT FALSE AND rol NOT IN ('admin', 'supervisor')
                   ORDER BY nombre_completo`),
      pool.query("SELECT to_char(CURRENT_DATE, 'YYYY-MM-DD') AS fecha, to_char(LOCALTIME, 'HH24:MI') AS hora"),
    ]);

    const porPosicion = new Map();
    for (const h of horarios.rows) {
      if (!porPosicion.has(h.id_posicion)) porPosicion.set(h.id_posicion, {});
      porPosicion.get(h.id_posicion)[h.dia_semana] = { inicio: hhmm(h.hora_inicio), fin: hhmm(h.hora_fin) };
    }
    const porPeriodo = new Map();
    for (const a of asignaciones.rows) {
      if (!porPeriodo.has(a.id_periodo)) porPeriodo.set(a.id_periodo, {});
      porPeriodo.get(a.id_periodo)[a.id_posicion] = {
        id: a.id,
        idUsuario: a.id_usuario,
        nombre: a.nombre_completo || a.nombre || null,
        nombreOriginal: a.nombre,
      };
    }

    res.json({
      hoy: hoy.rows[0],
      equipos: equipos.rows.map((e) => ({
        id: e.id,
        nombre: e.nombre,
        ordenRotacion: e.orden_rotacion,
        semanasPeriodo: e.semanas_periodo,
        posiciones: posiciones.rows.filter((p) => p.id_equipo === e.id).map((p) => ({
          id: p.id,
          numero: p.numero,
          fija: p.fija || !e.orden_rotacion || !e.orden_rotacion.includes(p.numero),
          comida: p.comida_inicio ? { inicio: hhmm(p.comida_inicio), fin: hhmm(p.comida_fin) } : null,
          horarios: porPosicion.get(p.id) || {},
        })),
        periodos: periodos.rows.filter((p) => p.id_equipo === e.id).map((p) => ({
          id: p.id, inicio: p.inicio, fin: p.fin, asignaciones: porPeriodo.get(p.id) || {},
        })),
      })),
      actividades: actividades.rows.filter((a) => equipos.rows.some((e) => e.id === a.id_equipo)).map((a) => ({
        id: a.id,
        idEquipo: a.id_equipo,
        canal: a.canal,
        dia: a.dia_semana,
        inicio: hhmm(a.hora_inicio),
        fin: hhmm(a.hora_fin),
        idPosicion: a.id_posicion,
        responsable: a.responsable,
      })),
      usuarios: usuarios.rows.map((u) => ({ id: u.id, nombre: u.nombre_completo })),
    });
  } catch (error) {
    errorTablas(res, error);
  }
});

router.post('/equipos/:id/periodos', async (req, res) => {
  if (!esId(req.params.id)) return res.status(400).json({ mensaje: 'Equipo no válido.' });
  const { fechaInicio } = req.body || {};
  if (fechaInicio != null && !esFecha(fechaInicio)) return res.status(400).json({ mensaje: 'Fecha de inicio no válida.' });

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const eq = await client.query('SELECT id, orden_rotacion, semanas_periodo FROM equipos_turno WHERE id = $1', [req.params.id]);
    if (!eq.rowCount) { await client.query('ROLLBACK'); return res.status(404).json({ mensaje: 'Equipo no encontrado.' }); }
    const { orden_rotacion: orden, semanas_periodo: semanas } = eq.rows[0];
    if (!orden || !orden.length) {
      await client.query('ROLLBACK');
      return res.status(400).json({ mensaje: 'Este equipo tiene turnos fijos; no rota.' });
    }

    const ultimo = await client.query(
      `SELECT id, to_char(fecha_fin + 1, 'YYYY-MM-DD') AS siguiente
         FROM rotacion_periodos WHERE id_equipo = $1 ORDER BY fecha_inicio DESC LIMIT 1`,
      [req.params.id],
    );
    const inicio = fechaInicio || ultimo.rows[0]?.siguiente;
    if (!inicio) {
      await client.query('ROLLBACK');
      return res.status(400).json({ mensaje: 'Indica la fecha de inicio del periodo.' });
    }

    const nuevo = await client.query(
      `INSERT INTO rotacion_periodos (id_equipo, fecha_inicio, fecha_fin)
       VALUES ($1, $2::date, $2::date + ($3::int * 7 - 1))
       RETURNING id`,
      [req.params.id, inicio, semanas],
    );

    if (ultimo.rowCount) {
      const previas = await client.query(
        `SELECT a.id_usuario, a.nombre, p.numero, p.fija
           FROM rotacion_asignaciones a JOIN posiciones_turno p ON p.id = a.id_posicion
          WHERE a.id_periodo = $1`,
        [ultimo.rows[0].id],
      );
      const posiciones = await client.query('SELECT id, numero FROM posiciones_turno WHERE id_equipo = $1', [req.params.id]);
      const idPorNumero = new Map(posiciones.rows.map((p) => [p.numero, p.id]));
      for (const a of previas.rows) {
        const i = orden.indexOf(a.numero);
        const destino = a.fija || i < 0 ? a.numero : orden[(i + 1) % orden.length];
        const idPos = idPorNumero.get(destino);
        if (!idPos) continue;
        await client.query(
          `INSERT INTO rotacion_asignaciones (id_periodo, id_posicion, id_usuario, nombre)
           VALUES ($1, $2, $3, $4) ON CONFLICT (id_periodo, id_posicion) DO NOTHING`,
          [nuevo.rows[0].id, idPos, a.id_usuario, a.nombre],
        );
      }
    }
    await client.query('COMMIT');
    res.status(201).json({ id: nuevo.rows[0].id });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    if (error.code === '23505') return res.status(409).json({ mensaje: 'Ya existe un periodo que empieza en esa fecha.' });
    errorTablas(res, error);
  } finally {
    client.release();
  }
});

router.put('/periodos/:id', async (req, res) => {
  const { fechaInicio, fechaFin } = req.body || {};
  if (!esId(req.params.id) || !esFecha(fechaInicio) || (fechaFin != null && !esFecha(fechaFin))) {
    return res.status(400).json({ mensaje: 'Fechas no válidas.' });
  }
  if (fechaFin && fechaFin < fechaInicio) return res.status(400).json({ mensaje: 'La fecha final es anterior a la inicial.' });
  try {
    const r = await pool.query(
      'UPDATE rotacion_periodos SET fecha_inicio = $2, fecha_fin = $3 WHERE id = $1',
      [req.params.id, fechaInicio, fechaFin || null],
    );
    if (!r.rowCount) return res.status(404).json({ mensaje: 'Periodo no encontrado.' });
    res.json({ ok: true });
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ mensaje: 'Ya existe un periodo que empieza en esa fecha.' });
    errorTablas(res, error);
  }
});

router.delete('/periodos/:id', async (req, res) => {
  if (!esId(req.params.id)) return res.status(400).json({ mensaje: 'Periodo no válido.' });
  try {
    const r = await pool.query('DELETE FROM rotacion_periodos WHERE id = $1', [req.params.id]);
    if (!r.rowCount) return res.status(404).json({ mensaje: 'Periodo no encontrado.' });
    res.json({ ok: true });
  } catch (error) {
    errorTablas(res, error);
  }
});

router.put('/periodos/:idPeriodo/posiciones/:idPosicion', async (req, res) => {
  const { idPeriodo, idPosicion } = req.params;
  const { idUsuario } = req.body || {};
  const nombre = typeof req.body?.nombre === 'string' ? req.body.nombre.trim().slice(0, 120) : '';
  if (!esId(idPeriodo) || !esId(idPosicion) || (idUsuario != null && !esId(idUsuario))) {
    return res.status(400).json({ mensaje: 'Datos no válidos.' });
  }
  try {
    const misma = await pool.query(
      `SELECT 1 FROM rotacion_periodos pe JOIN posiciones_turno po ON po.id_equipo = pe.id_equipo
        WHERE pe.id = $1 AND po.id = $2`,
      [idPeriodo, idPosicion],
    );
    if (!misma.rowCount) return res.status(404).json({ mensaje: 'Periodo o posición no encontrados.' });

    if (idUsuario == null && !nombre) {
      await pool.query('DELETE FROM rotacion_asignaciones WHERE id_periodo = $1 AND id_posicion = $2', [idPeriodo, idPosicion]);
      return res.json({ ok: true });
    }
    let nombreFinal = nombre || null;
    if (idUsuario != null) {
      const u = await pool.query('SELECT nombre_completo FROM usuarios WHERE id = $1', [idUsuario]);
      if (!u.rowCount) return res.status(404).json({ mensaje: 'Usuario no encontrado.' });
      nombreFinal = u.rows[0].nombre_completo;
    }
    await pool.query(
      `INSERT INTO rotacion_asignaciones (id_periodo, id_posicion, id_usuario, nombre)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (id_periodo, id_posicion) DO UPDATE SET id_usuario = EXCLUDED.id_usuario, nombre = EXCLUDED.nombre`,
      [idPeriodo, idPosicion, idUsuario ?? null, nombreFinal],
    );
    res.json({ ok: true });
  } catch (error) {
    errorTablas(res, error);
  }
});

router.post('/vincular', async (_req, res) => {
  try {
    const r = await pool.query(SQL_VINCULAR);
    res.json({ vinculados: r.rowCount });
  } catch (error) {
    errorTablas(res, error);
  }
});

module.exports = router;
