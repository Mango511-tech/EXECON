const express = require('express');
const pool = require('../db/pool');
const verificarToken = require('../middleware/auth');
const { permitirRoles } = require('../middleware/auth');

const router = express.Router();
router.use(verificarToken);

const SIN_TABLA = '42P01';
const nombreLimpio = (v) => String(v || '').trim().replace(/\s+/g, ' ');

/* GET /api/clientes  (?activos=1 solo activos)
   disponible = false mientras falte la migración 006. */
router.get('/', permitirRoles('admin', 'supervisor', 'distribuidor'), async (req, res) => {
  try {
    const result = await pool.query(
      `
      SELECT c.id, c.nombre, c.activo, c.creado_en AS "creadoEn",
        (SELECT COUNT(*)::int FROM public.incidentes i
          WHERE LOWER(TRIM(COALESCE(i.compania, i.cliente_nombre))) = LOWER(TRIM(c.nombre))) AS incidentes,
        (SELECT COUNT(*)::int FROM public.incidentes i
          WHERE LOWER(TRIM(COALESCE(i.compania, i.cliente_nombre))) = LOWER(TRIM(c.nombre))
            AND COALESCE(i.estatus, 'PENDIENTE') <> 'FINALIZADO') AS abiertos
      FROM public.clientes c
      WHERE ($1 = FALSE OR c.activo)
      ORDER BY c.activo DESC, c.nombre
      `,
      [req.query.activos === '1'],
    );
    return res.json({ success: true, disponible: true, data: result.rows });
  } catch (error) {
    if (error.code === SIN_TABLA) return res.json({ success: true, disponible: false, data: [] });
    console.error('Error al consultar clientes:', error);
    return res.status(500).json({ success: false, message: 'No fue posible consultar los clientes.' });
  }
});

/* GET /api/clientes/resumen
   Todo lo que usa la vista Clientes en una sola consulta: abiertos, P1, incidentes del mes,
   último incidente, respuesta promedio del mes y la lista de abiertos de cada cliente. */
const CLAVE_CLIENTE = `LOWER(COALESCE(NULLIF(TRIM(i.compania), ''), NULLIF(TRIM(i.cliente_nombre), '')))`;

router.get('/resumen', permitirRoles('admin', 'supervisor'), async (req, res) => {
  try {
    const result = await pool.query(`
      WITH inc AS (
        SELECT
          ${CLAVE_CLIENTE} AS clave,
          i.id,
          COALESCE(NULLIF(TRIM(i.folio), ''), 'INC-' || i.id::text) AS folio,
          COALESCE(NULLIF(UPPER(TRIM(i.prioridad)), ''), 'P3') AS prioridad,
          CASE
            WHEN UPPER(TRIM(COALESCE(i.estatus, ''))) = 'FINALIZADO' THEN 'FINALIZADO'
            WHEN UPPER(TRIM(COALESCE(i.estatus, ''))) IN ('EN ATENCION', 'EN ATENCIÓN', 'ASIGNADO') THEN 'EN ATENCION'
            ELSE 'PENDIENTE'
          END AS estatus,
          i.creado_en AS creado,
          i.inicio_atencion AS atencion
        FROM public.incidentes i
      ),
      totales AS (
        SELECT clave,
          COUNT(*) FILTER (WHERE estatus <> 'FINALIZADO')::int AS abiertos,
          COUNT(*) FILTER (WHERE estatus <> 'FINALIZADO' AND prioridad = 'P1')::int AS p1,
          COUNT(*) FILTER (WHERE creado >= DATE_TRUNC('month', CURRENT_DATE))::int AS mes,
          TO_CHAR(MAX(creado), 'YYYY-MM-DD"T"HH24:MI') AS ultimo,
          ROUND(AVG(EXTRACT(EPOCH FROM (atencion - creado)) / 60)
            FILTER (WHERE creado >= DATE_TRUNC('month', CURRENT_DATE) AND atencion >= creado))::int AS respuesta,
          JSON_AGG(JSON_BUILD_OBJECT('id', id, 'folio', folio, 'prioridad', prioridad, 'estatus', estatus)
            ORDER BY prioridad, creado) FILTER (WHERE estatus <> 'FINALIZADO') AS lista
        FROM inc
        WHERE clave IS NOT NULL
        GROUP BY clave
      )
      SELECT c.id, c.nombre, c.activo,
        COALESCE(t.abiertos, 0) AS abiertos,
        COALESCE(t.p1, 0) AS p1,
        COALESCE(t.mes, 0) AS mes,
        t.ultimo,
        t.respuesta,
        COALESCE(t.lista, '[]'::json) AS lista
      FROM public.clientes c
      LEFT JOIN totales t ON t.clave = LOWER(TRIM(c.nombre))
      ORDER BY c.activo DESC, c.nombre
    `);
    return res.json({ success: true, disponible: true, data: result.rows });
  } catch (error) {
    if (error.code === SIN_TABLA) return res.json({ success: true, disponible: false, data: [] });
    console.error('Error al consultar el resumen de clientes:', error);
    return res.status(500).json({ success: false, message: 'No fue posible consultar los clientes.' });
  }
});

/* POST /api/clientes { nombre } */
router.post('/', permitirRoles('admin', 'supervisor'), async (req, res) => {
  const nombre = nombreLimpio(req.body?.nombre);
  if (!nombre) return res.status(400).json({ success: false, message: 'El nombre del cliente es obligatorio.' });
  if (nombre.length > 150) return res.status(400).json({ success: false, message: 'El nombre es demasiado largo (máximo 150).' });
  try {
    const result = await pool.query('INSERT INTO public.clientes (nombre) VALUES ($1) RETURNING id, nombre, activo', [nombre]);
    return res.status(201).json({ success: true, message: 'Cliente agregado.', data: result.rows[0] });
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ success: false, message: 'Ya existe un cliente con ese nombre.' });
    if (error.code === SIN_TABLA) return res.status(409).json({ success: false, message: 'Falta correr la migración 006 (clientes).' });
    console.error('Error al crear cliente:', error);
    return res.status(500).json({ success: false, message: 'No fue posible agregar el cliente.' });
  }
});

/* PUT /api/clientes/:id { nombre?, activo? }
   Los incidentes ya registrados conservan el nombre con el que se capturaron. */
router.put('/:id', permitirRoles('admin', 'supervisor'), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ success: false, message: 'Cliente inválido.' });
  const nombre = req.body?.nombre === undefined ? null : nombreLimpio(req.body.nombre);
  if (nombre !== null && !nombre) return res.status(400).json({ success: false, message: 'El nombre del cliente es obligatorio.' });
  if (nombre && nombre.length > 150) return res.status(400).json({ success: false, message: 'El nombre es demasiado largo (máximo 150).' });
  const activo = typeof req.body?.activo === 'boolean' ? req.body.activo : null;

  try {
    const result = await pool.query(
      'UPDATE public.clientes SET nombre = COALESCE($2, nombre), activo = COALESCE($3, activo) WHERE id = $1 RETURNING id, nombre, activo',
      [id, nombre, activo],
    );
    if (!result.rowCount) return res.status(404).json({ success: false, message: 'Cliente no encontrado.' });
    return res.json({ success: true, message: 'Cliente actualizado.', data: result.rows[0] });
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ success: false, message: 'Ya existe un cliente con ese nombre.' });
    console.error('Error al actualizar cliente:', error);
    return res.status(500).json({ success: false, message: 'No fue posible actualizar el cliente.' });
  }
});

module.exports = router;
