const express = require('express');
const pool = require('../db/pool');
const verificarToken = require('../middleware/auth');
const { permitirRoles } = require('../middleware/auth');
const { setEstatusJornada } = require('../db/jornada');
const { ES_DISTRIBUIDOR, hayColumnaApoyo, sqlApoyo, leerApoyo } = require('../db/apoyo');
const { ES_MESA, hayColumnaMesa, sqlMesa, leerMesa, guardarMesa } = require('../db/mesa');
const { listarDisponibilidad, motivoNoAsignable } = require('../db/disponibilidad');
const { hayReparto, repartoActivo, guardarReparto, estadoReparto, marcarReparto } = require('../db/reparto');
const { hayColumnasIvanti, SQL_TASK, SQL_CAUSE_CODE, SOLO_DIGITOS } = require('../db/ivanti');

// Número de incidente (folio) y de task de Ivanti: solo dígitos. '' o null en task = sin task.
function leerIvanti(body, { requerirFolio }) {
  const tiene = (k) => Object.prototype.hasOwnProperty.call(body, k);
  const folio = tiene('folio') ? String(body.folio ?? '').trim() : undefined;
  if (requerirFolio && !folio) return { error: 'El número de incidente es obligatorio.' };
  if (folio !== undefined && !SOLO_DIGITOS.test(folio)) return { error: 'El número de incidente solo acepta números.' };
  const task = tiene('task') ? String(body.task ?? '').trim() : undefined;
  if (task && !SOLO_DIGITOS.test(task)) return { error: 'El número de task solo acepta números.' };
  const causeCode = tiene('causeCode') ? String(body.causeCode ?? '').trim().slice(0, 100) : undefined;
  return { folio, task, causeCode, tocaColumnas: task !== undefined || causeCode !== undefined };
}

// La retro del ISM se guarda al final de la descripción con esta marca.
const MARCA_RETRO = '[Retroalimentación]:';
const tieneRetro = (texto) => {
  const partes = String(texto || '').split(MARCA_RETRO);
  return partes.length > 1 && partes[partes.length - 1].trim().length > 0;
};

const router = express.Router();
router.use(verificarToken);

function normalizarPrioridad(prio) {
  const clean = String(prio || '3').trim().toUpperCase();
  const match = clean.match(/^P?([1-5])$/);
  return match ? `P${match[1]}` : 'P3';
}

function normalizarEstatus(estatus) {
  const clean = String(estatus || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase();
  if (clean === 'ASIGNADO') return 'EN ATENCION';
  return ['PENDIENTE', 'EN ATENCION', 'FINALIZADO'].includes(clean) ? clean : null;
}

/* =========================================================
   GET /api/incidentes/distribuidores (para "Distribuidor de apoyo")
   disponible = false mientras falte la migración 005.
   ========================================================= */
router.get('/distribuidores', permitirRoles('admin', 'supervisor', 'distribuidor'), async (req, res) => {
  try {
    const [disponible, result] = await Promise.all([
      hayColumnaApoyo(),
      pool.query(`SELECT u.id, u.nombre_completo AS nombre FROM public.usuarios u WHERE ${ES_DISTRIBUIDOR} ORDER BY u.nombre_completo`),
    ]);
    return res.json({ success: true, disponible, data: result.rows });
  } catch (error) {
    console.error('Error al consultar distribuidores:', error);
    return res.status(500).json({ success: false, message: 'No fue posible consultar los distribuidores.' });
  }
});

/* =========================================================
   GET /api/incidentes/mesa (para "Mesa de apoyo")
   disponible = false mientras falte la migración 010.
   ========================================================= */
router.get('/mesa', permitirRoles('admin', 'supervisor', 'distribuidor'), async (req, res) => {
  try {
    const [disponible, result] = await Promise.all([
      hayColumnaMesa(),
      pool.query(`SELECT u.id, u.nombre_completo AS nombre FROM public.usuarios u WHERE ${ES_MESA} ORDER BY u.nombre_completo`),
    ]);
    return res.json({ success: true, disponible, data: result.rows });
  } catch (error) {
    console.error('Error al consultar Mesa de apoyo:', error);
    return res.status(500).json({ success: false, message: 'No fue posible consultar la lista de Mesa.' });
  }
});

/* =========================================================
   GET /api/incidentes/disponibilidad
   ISM/MESA con el motivo por el que no se les puede asignar (null = asignable).
   ========================================================= */
router.get('/disponibilidad', permitirRoles('admin', 'supervisor', 'distribuidor'), async (req, res) => {
  try {
    return res.json({ success: true, data: await listarDisponibilidad() });
  } catch (error) {
    console.error('Error al consultar disponibilidad:', error);
    return res.status(500).json({ success: false, message: 'No fue posible consultar la disponibilidad.' });
  }
});

/* =========================================================
   GET y PUT /api/incidentes/reparto (reparto automático)
   Ver db/reparto.js. disponible = false mientras falte la migración 011.
   ========================================================= */
router.get('/reparto', permitirRoles('admin', 'supervisor'), async (req, res) => {
  try {
    return res.json({ success: true, ...(await estadoReparto()) });
  } catch (error) {
    console.error('Error al consultar el reparto automático:', error);
    return res.status(500).json({ success: false, message: 'No fue posible consultar el reparto automático.' });
  }
});

router.put('/reparto', permitirRoles('admin', 'supervisor'), async (req, res) => {
  const { activo } = req.body || {};
  if (typeof activo !== 'boolean') {
    return res.status(400).json({ success: false, message: 'Indica si el reparto automático queda activo.' });
  }
  try {
    if (!(await hayReparto())) {
      return res.status(409).json({ success: false, message: 'Falta correr la migración 011 (reparto automático) en la base de datos.', sinMigracion: true });
    }
    await guardarReparto(activo, req.usuario.id);
    return res.json({ success: true, ...(await estadoReparto()) });
  } catch (error) {
    console.error('Error al guardar el reparto automático:', error);
    return res.status(500).json({ success: false, message: 'No fue posible guardar el reparto automático.' });
  }
});

/* =========================================================
   GET /api/incidentes/cambios
   Firma ligera de lo que ven las pantallas (incidentes abiertos o de hoy,
   estatus de jornada y planeación). Las pantallas la consultan cada 10 s y
   solo recargan todo cuando cambia.
   ========================================================= */
router.get('/cambios', permitirRoles('admin', 'supervisor', 'distribuidor', 'ISM/MESA', 'ICM'), async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT md5(
        COALESCE((
          SELECT string_agg(
            i.id || ':' || COALESCE(i.estatus, '') || ':' || COALESCE(i.id_ism_asignado, 0) || ':' ||
            COALESCE(to_jsonb(i) ->> 'id_mesa_apoyo', '') || ':' ||
            COALESCE(i.prioridad, '') || ':' || COALESCE(i.folio, '') || ':' || COALESCE(i.inicio_atencion::text, ''),
            ',' ORDER BY i.id)
          FROM public.incidentes i
          WHERE COALESCE(i.estatus, '') <> 'FINALIZADO' OR i.finalizado_en >= CURRENT_DATE OR i.creado_en >= CURRENT_DATE
        ), '') || '|' ||
        COALESCE((SELECT COUNT(*) || ':' || MAX(id) FROM public.incidentes), '') || '|' ||
        COALESCE((SELECT COUNT(*) || ':' || MAX(actualizado_en)::text FROM public.registros_jornada WHERE fecha = CURRENT_DATE), '') || '|' ||
        COALESCE((SELECT COUNT(*) || ':' || MAX(id) FROM public.planeacion_eventos), '')
      ) AS firma
    `);
    return res.json({ success: true, firma: rows[0].firma });
  } catch (error) {
    console.error('Error al consultar cambios:', error);
    return res.status(500).json({ success: false, message: 'No fue posible consultar los cambios.' });
  }
});

/* =========================================================
   1. GET /api/incidentes (LISTAR TODOS LOS INCIDENTES)
   ========================================================= */
router.get('/', permitirRoles('admin', 'supervisor', 'distribuidor', 'ISM/MESA', 'ICM'), async (req, res) => {
  try {
    const apoyo = await sqlApoyo();
    const mesa = await sqlMesa();
    const result = await pool.query(`
      SELECT 
        i.id,
        COALESCE(i.folio, ('INC-' || LPAD(i.id::text, 6, '0'))) AS folio,
        COALESCE(i.resumen, i.descripcion, 'Incidente sin resumen') AS incidente,
        COALESCE(i.resumen, i.descripcion, '') AS resumen,
        i.descripcion,
        ${SQL_TASK} AS task,
        ${SQL_CAUSE_CODE} AS "causeCode",
        COALESCE(i.estatus, 'PENDIENTE') AS estatus,
        COALESCE(i.nombre_sitio, i.plaza, i.cliente_nombre, 'Sin ubicación') AS ubicacion,
        i.plaza,
        COALESCE(i.compania, i.cliente_nombre, 'ENERGIA EOLICA DEL SUR') AS compania,
        COALESCE(i.prioridad, 'P3') AS prioridad,
        TO_CHAR(COALESCE(i.creado_en, NOW()), 'YYYY-MM-DD') AS fecha,
        TO_CHAR(COALESCE(i.creado_en, NOW()), 'HH24:MI') AS inicio,
        COALESCE(i.hora_fin, '') AS fin,
        COALESCE(i.duracion_minutos, 0) AS "duracionMinutos",
        TO_CHAR(i.inicio_atencion AT TIME ZONE 'America/Monterrey', 'HH24:MI') AS "inicioAtencion",
        i.finalizado_en AS "finalizadoEn",
        u.nombre_completo AS "ismMesa",
        i.id_ism_asignado AS "idIsmMesa",
        sup.nombre_completo AS "asignadoPor",
        sup.nombre_completo AS "asignadoPorNombre",
        -- Datos sin valores por defecto, para el detalle y la edición
        i.nombre_sitio AS "nombreSitio",
        COALESCE(i.compania, i.cliente_nombre) AS cliente,
        TO_CHAR(i.creado_en, 'YYYY-MM-DD"T"HH24:MI') AS "fechaCreado",
        TO_CHAR(i.inicio_atencion, 'YYYY-MM-DD"T"HH24:MI') AS "fechaAtencion",
        TO_CHAR(i.finalizado_en, 'YYYY-MM-DD"T"HH24:MI') AS "fechaFinalizado",
        GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (COALESCE(i.inicio_atencion, i.finalizado_en, NOW()) - i.creado_en)) / 60))::int AS "demoraMin",
        ${apoyo.columnas},
        ${mesa.columnas}
      FROM public.incidentes i
      LEFT JOIN public.usuarios u ON u.id = i.id_ism_asignado
      LEFT JOIN public.usuarios sup ON sup.id = i.creado_por
      ${apoyo.join}
      ${mesa.join}
      ORDER BY i.id DESC
    `);

    return res.json({ success: true, data: result.rows });
  } catch (error) {
    console.error('Error al consultar incidentes:', error);
    return res.status(500).json({ success: false, message: 'No fue posible consultar incidentes.' });
  }
});

/* =========================================================
   2. POST /api/incidentes (REGISTRAR NUEVO INCIDENTE)
   ========================================================= */
router.post('/', permitirRoles('admin', 'supervisor', 'distribuidor'), async (req, res) => {
  try {
    const {
      folio,
      resumen,
      descripcion,
      clienteNombre,
      compania,
      plaza,
      municipio,
      estado,
      nombreSitio,
      idSitio,
      prioridad,
      idIsmAsignado,
      estatus,
    } = req.body || {};

    const ivanti = leerIvanti(req.body || {}, { requerirFolio: true });
    if (ivanti.error) return res.status(400).json({ success: false, message: ivanti.error });
    const columnasIvanti = await hayColumnasIvanti();
    if (ivanti.task && !columnasIvanti) {
      return res.status(409).json({ success: false, message: 'Falta correr la migración 007 (task de Ivanti) en la base de datos.' });
    }
    const textoFolio = ivanti.folio;
    // El resumen es opcional; si no viene se usa la task (o el incidente) para no dejarlo vacío.
    const textoResumen = String(resumen || descripcion || (ivanti.task ? `Task ${ivanti.task}` : `Incidente ${textoFolio}`)).trim();
    const textoCliente = String(compania || clienteNombre || 'Cliente General').trim();
    const textoUbicacion = String(nombreSitio || plaza || 'Sin ubicación').trim();
    const estatusSolicitado = estatus === undefined ? null : normalizarEstatus(estatus);

    if (estatus !== undefined && !estatusSolicitado) {
      return res.status(400).json({ success: false, message: 'El estatus del incidente no es válido.' });
    }

    const apoyo = await leerApoyo(req.body || {});
    if (apoyo.error) return res.status(apoyo.error.status).json(apoyo.error.body);
    const mesa = await leerMesa(req.body || {});
    if (mesa.error) return res.status(mesa.error.status).json(mesa.error.body);

    // 1. Obtener ID del agente ISM/MESA asignado
    let parsedIsmId = null;
    if (idIsmAsignado) {
      if (!isNaN(Number(idIsmAsignado))) {
        parsedIsmId = Number(idIsmAsignado);
      } else {
        const ismSearch = await pool.query(
          'SELECT id FROM public.usuarios WHERE LOWER(nombre_completo) = LOWER($1) LIMIT 1',
          [String(idIsmAsignado).trim()]
        );
        if (ismSearch.rowCount > 0) parsedIsmId = ismSearch.rows[0].id;
      }
    }

    // 2. Obtener creador del incidente
    const parsedCreador = req.usuario.id;

    const prioridadLimpia = normalizarPrioridad(prioridad);
    // Todo incidente nuevo nace Pendiente, aunque ya tenga técnico: pasa a En atención
    // cuando el ISM lo acepta desde su pantalla.
    if (estatusSolicitado && estatusSolicitado !== 'PENDIENTE') {
      return res.status(400).json({ success: false, message: 'Un incidente nuevo se crea como Pendiente.' });
    }
    const estatusInicial = 'PENDIENTE';

    if (parsedIsmId && estatusInicial !== 'FINALIZADO') {
      const motivo = await motivoNoAsignable(parsedIsmId);
      if (motivo) return res.status(409).json({ success: false, message: motivo });
    }

    const result = await pool.query(
      `
        INSERT INTO public.incidentes (
          folio,
          resumen,
          descripcion,
          cliente_nombre,
          compania,
          nombre_sitio,
          plaza,
          municipio,
          estado,
          prioridad,
          id_ism_asignado,
          creado_por,
          asignado_por,
          estatus,
          origen,
          creado_en${apoyo.guardar ? ', id_distribuidor_apoyo' : ''}${columnasIvanti ? ', task_ivanti' : ''}
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, 'manual', NOW()${apoyo.guardar ? ', $15' : ''}${columnasIvanti ? `, $${apoyo.guardar ? 16 : 15}` : ''})
        RETURNING *
      `,
      [
        textoFolio,
        textoResumen,
        descripcion ? String(descripcion).trim() : textoResumen,
        textoCliente,
        textoCliente,
        textoUbicacion,
        plaza ? String(plaza).trim() : null,
        municipio ? String(municipio).trim() : null,
        estado ? String(estado).trim() : null,
        prioridadLimpia,
        parsedIsmId,
        parsedCreador,
        parsedCreador,
        estatusInicial,
        ...(apoyo.guardar ? [apoyo.id] : []),
        ...(columnasIvanti ? [ivanti.task || null] : []),
      ]
    );
    await guardarMesa(result.rows[0].id, mesa);
    // Lo que se dejó sin ICM o sin Mesa lo completa el reparto al terminar esta respuesta
    if (await repartoActivo()) await marcarReparto(result.rows[0].id, true);

    return res.status(201).json({
      success: true,
      message: 'Incidente registrado correctamente.',
      data: result.rows[0],
    });
  } catch (error) {
    console.error('Error al registrar incidente:', error);
    if (error.code === '23505') {
      return res.status(409).json({ success: false, message: 'Ya existe un incidente con ese número de folio.' });
    }
    return res.status(500).json({ success: false, message: error.detail || error.message || 'Error al registrar incidente.' });
  }
});

/* =========================================================
   3. PUT /api/incidentes/:id (ASIGNAR / CONCLUIR INCIDENTE)
   ========================================================= */
router.put('/:id', permitirRoles('admin', 'supervisor', 'distribuidor', 'ISM/MESA', 'ICM'), async (req, res) => {
  const incidenteId = Number(req.params.id);
  const body = req.body || {};
  const {
    idIsmAsignado,
    estatus,
    fin,
    duracionMinutos,
    folio,
    resumen,
    descripcion,
    nombreSitio,
    ubicacion,
    plaza,
    prioridad,
    compania,
  } = body;

  if (!Number.isInteger(incidenteId) || incidenteId <= 0) {
    return res.status(400).json({ success: false, message: 'ID de incidente inválido.' });
  }

  // Mesa e ICM solo aceptan o concluyen lo que tienen asignado.
  const isIsm = ['ISM/MESA', 'ICM'].includes(req.usuario.rol);
  const isDistributor = req.usuario.rol === 'distribuidor';
  if (
    isIsm &&
    ['folio', 'task', 'resumen', 'nombreSitio', 'ubicacion', 'plaza', 'prioridad', 'compania', 'idDistribuidorApoyo', 'idMesaApoyo'].some((field) =>
      Object.prototype.hasOwnProperty.call(body, field)
    )
  ) {
    return res.status(403).json({ success: false, message: 'No tienes permisos para modificar estos datos del incidente.' });
  }

  try {
    let parsedIsmId = null;
    const hasAssignment = Object.prototype.hasOwnProperty.call(body, 'idIsmAsignado');
    let clearAssignment = hasAssignment && (idIsmAsignado === null || idIsmAsignado === '');
    if (idIsmAsignado !== undefined && idIsmAsignado !== null) {
      if (!isNaN(Number(idIsmAsignado))) {
        parsedIsmId = Number(idIsmAsignado);
      } else {
        const ismSearch = await pool.query(
          'SELECT id FROM public.usuarios WHERE LOWER(nombre_completo) = LOWER($1) LIMIT 1',
          [String(idIsmAsignado).trim()]
        );
        if (ismSearch.rowCount === 0) {
          return res.status(400).json({ success: false, message: 'El usuario ISM/MESA indicado no existe.' });
        }
        parsedIsmId = ismSearch.rows[0].id;
      }
    }

    let estatusLimpio = estatus === undefined ? null : normalizarEstatus(estatus);
    if (estatus !== undefined && !estatusLimpio) {
      return res.status(400).json({ success: false, message: 'El estatus del incidente no es válido.' });
    }
    // Al finalizar nunca se suelta al ISM: se necesita para medir tiempos por ingeniero.
    // (Versiones anteriores de la pantalla ISM mandaban idIsmAsignado: null al cerrar.)
    if (estatusLimpio === 'FINALIZADO') {
      clearAssignment = false;
    }
    if (
      isIsm &&
      ((parsedIsmId !== null && parsedIsmId !== req.usuario.id) ||
        (clearAssignment && estatusLimpio !== 'FINALIZADO') ||
        ((fin !== undefined || duracionMinutos !== undefined) && estatusLimpio !== 'FINALIZADO') ||
        (estatusLimpio !== null && !['EN ATENCION', 'FINALIZADO'].includes(estatusLimpio)))
    ) {
      return res.status(403).json({ success: false, message: 'No tienes permisos para realizar esta actualización.' });
    }
    // El distribuidor tiene las mismas opciones del formulario que el supervisor;
    // la hora de cierre y la duración las calcula el servidor.
    if (
      isDistributor &&
      ['fin', 'duracionMinutos', 'descripcion'].some((field) =>
        Object.prototype.hasOwnProperty.call(body, field)
      )
    ) {
      return res.status(403).json({ success: false, message: 'No tienes permisos para realizar esta actualización.' });
    }

    const actual = await pool.query(
      `SELECT id_ism_asignado, to_jsonb(i) ->> 'id_mesa_apoyo' AS id_mesa_apoyo, COALESCE(estatus, 'PENDIENTE') AS estatus
         FROM public.incidentes i WHERE id = $1`,
      [incidenteId],
    );
    if (actual.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Incidente no encontrado.' });
    }
    const previo = actual.rows[0];

    // Asignar no inicia la atención: con un técnico nuevo el incidente queda Pendiente
    // hasta que ese ISM lo acepta (entonces pasa a En atención y se marca el inicio).
    if (!isIsm && parsedIsmId && parsedIsmId !== previo.id_ism_asignado && estatusLimpio === 'EN ATENCION') {
      estatusLimpio = 'PENDIENTE';
    }

    // Solo se asigna a quien está disponible (no en comida, offline, fuera de jornada,
    // proyecto o vacaciones) y con menos de 2 onsites abiertos.
    const estatusFinal = estatusLimpio || previo.estatus;
    if (parsedIsmId && parsedIsmId !== previo.id_ism_asignado && estatusFinal !== 'FINALIZADO') {
      const motivo = await motivoNoAsignable(parsedIsmId, incidenteId);
      if (motivo) return res.status(409).json({ success: false, message: motivo });
    }

    // El ISM no puede concluir sin dejar la retroalimentación.
    if (isIsm && estatusLimpio === 'FINALIZADO' && previo.estatus !== 'FINALIZADO' && !tieneRetro(descripcion)) {
      return res.status(400).json({ success: false, message: 'Escribe la retroalimentación antes de concluir el incidente.' });
    }

    const apoyo = await leerApoyo(body);
    if (apoyo.error) return res.status(apoyo.error.status).json(apoyo.error.body);
    const mesa = await leerMesa(body);
    if (mesa.error) return res.status(mesa.error.status).json(mesa.error.body);

    const ivanti = leerIvanti(body, { requerirFolio: false });
    if (ivanti.error) return res.status(400).json({ success: false, message: ivanti.error });
    if (ivanti.tocaColumnas && !(await hayColumnasIvanti())) {
      return res.status(409).json({ success: false, message: 'Falta correr la migración 007 (task y cause code) en la base de datos.' });
    }

    const optionalText = (value) => (value === undefined || value === null ? null : String(value).trim());
    const result = await pool.query(
      `
        UPDATE public.incidentes
        SET
          id_ism_asignado = CASE
            WHEN $1 THEN NULL
            WHEN $2 THEN $3
            ELSE id_ism_asignado
          END,
          estatus = COALESCE($4, estatus),
          -- Se marca cuándo el ISM empieza a atender (solo la primera vez)
          inicio_atencion = CASE
            WHEN $4 = 'EN ATENCION' THEN COALESCE(inicio_atencion, NOW())
            ELSE inicio_atencion
          END,
          -- Al finalizar, la hora y la duración se calculan en el servidor (no dependen del reloj de cada PC).
          -- Si no hay inicio de atención (incidentes anteriores), se mide desde la creación.
          finalizado_en = CASE
            WHEN $4 = 'FINALIZADO' AND COALESCE(estatus, '') <> 'FINALIZADO' THEN NOW()
            ELSE finalizado_en
          END,
          hora_fin = CASE
            WHEN $4 = 'FINALIZADO' AND COALESCE(estatus, '') <> 'FINALIZADO'
              THEN TO_CHAR(NOW() AT TIME ZONE 'America/Monterrey', 'HH24:MI')
            ELSE COALESCE($5, hora_fin)
          END,
          duracion_minutos = CASE
            WHEN $4 = 'FINALIZADO' AND COALESCE(estatus, '') <> 'FINALIZADO'
              THEN GREATEST(
                0,
                ROUND(EXTRACT(EPOCH FROM (NOW() - COALESCE(inicio_atencion, creado_en, NOW()))) / 60)
              )::INTEGER
            ELSE COALESCE($6, duracion_minutos)
          END,
          folio = COALESCE($7, folio),
          resumen = COALESCE($8, resumen),
          descripcion = COALESCE($9, descripcion),
          nombre_sitio = COALESCE($10, nombre_sitio),
          plaza = COALESCE($11, plaza),
          prioridad = COALESCE($15, prioridad),
          compania = COALESCE($16, compania),
          cliente_nombre = COALESCE($16, cliente_nombre)
          ${apoyo.guardar ? ', id_distribuidor_apoyo = $17' : ''}
        WHERE id = $12
          AND ($13 = FALSE OR id_ism_asignado = $14)
        RETURNING *
      `,
      [
        clearAssignment,
        Boolean(parsedIsmId), // sin ISM nuevo se conserva el actual (p. ej. al finalizar)
        parsedIsmId,
        estatusLimpio,
        fin || null,
        duracionMinutos || null,
        optionalText(folio),
        optionalText(resumen),
        optionalText(descripcion),
        optionalText(nombreSitio ?? ubicacion),
        optionalText(plaza),
        incidenteId,
        isIsm,
        req.usuario.id,
        prioridad ? normalizarPrioridad(prioridad) : null,
        optionalText(compania) || null,
        ...(apoyo.guardar ? [apoyo.id] : []),
      ],
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Incidente no encontrado.' });
    }

    await guardarMesa(incidenteId, mesa);

    if (await hayReparto()) {
      // Si una persona quita al ICM o a Mesa, el reparto ya no toca este incidente
      const quitoIcm = clearAssignment && previo.id_ism_asignado;
      const quitoMesa = mesa.guardar && !mesa.id && previo.id_mesa_apoyo;
      if (quitoIcm || quitoMesa) await marcarReparto(incidenteId, false);
      if (parsedIsmId && parsedIsmId !== previo.id_ism_asignado) {
        await pool.query('UPDATE public.incidentes SET asignado_en = NOW() WHERE id = $1', [incidenteId]);
      }
    }

    if (ivanti.tocaColumnas) {
      await pool.query(
        `UPDATE public.incidentes SET
           task_ivanti = CASE WHEN $2 THEN NULLIF($3, '') ELSE task_ivanti END,
           cause_code = CASE WHEN $4 THEN NULLIF($5, '') ELSE cause_code END
         WHERE id = $1`,
        [incidenteId, ivanti.task !== undefined, ivanti.task ?? null, ivanti.causeCode !== undefined, ivanti.causeCode ?? null],
      );
    }

    // Mantiene sincronizado el estatus del ISM (lo ven supervisor y distribuidor)
    try {
      const fila = result.rows[0];
      if (estatusLimpio === 'EN ATENCION' && fila.id_ism_asignado) {
        await setEstatusJornada(fila.id_ism_asignado, 'En campo');
      } else if (estatusLimpio === 'FINALIZADO' && fila.id_ism_asignado) {
        // Quien cierre el incidente (ISM, supervisor o distribuidor), el ISM regresa a mesa
        // si ya no tiene otro onsite en atención y seguía en campo.
        const sigue = await pool.query(
          `SELECT
             EXISTS (SELECT 1 FROM public.incidentes WHERE id_ism_asignado = $1 AND estatus = 'EN ATENCION') AS otro,
             (SELECT estatus FROM public.registros_jornada WHERE id_ingeniero = $1 AND fecha = CURRENT_DATE) AS jornada,
             (SELECT LOWER(TRIM(rol::text)) = 'icm' FROM public.usuarios WHERE id = $1) AS icm`,
          [fila.id_ism_asignado],
        );
        const { otro, jornada, icm } = sigue.rows[0];
        // El ICM sigue en campo (él elige En traslado, Comida…); Mesa regresa a mesa.
        if (!otro && jornada === 'campo' && !icm) await setEstatusJornada(fila.id_ism_asignado, 'mesa');
      }
    } catch (syncError) {
      console.error('No se pudo sincronizar el estatus del ISM:', syncError);
    }

    return res.json({ success: true, message: 'Incidente actualizado correctamente.', data: result.rows[0] });
  } catch (error) {
    console.error('Error al actualizar incidente:', error);
    if (error.code === '23505') {
      return res.status(409).json({ success: false, message: 'Ya existe un incidente con ese número de folio.' });
    }
    return res.status(500).json({ success: false, message: 'No fue posible actualizar el incidente.' });
  }
});

module.exports = router;