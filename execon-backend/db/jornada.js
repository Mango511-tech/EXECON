const pool = require('./pool');

const ESTATUS_VALIDOS = ['mesa', 'campo', 'comida', 'proyecto', 'vacaciones', 'sin_reportar'];

const ETIQUETAS = {
  mesa: 'En mesa',
  campo: 'En campo',
  comida: 'En comida',
  proyecto: 'En proyecto',
  vacaciones: 'Vacaciones',
  sin_reportar: 'No se reportó',
};

// Opciones que el ISM ve en su selector de estatus -> estatus de la BD que las agrupa.
const ACTIVIDADES = {
  'Offline': 'sin_reportar',
  'Available': 'mesa',
  'Lunch': 'comida',
  'Break': 'comida',
  'Asistencia en campo': 'campo',
  'Atención Grupos de Whatsapp': 'mesa',
  'Atención Correo': 'mesa',
  'Atendiendo Backlog': 'mesa',
  'Capacitación - Reunión': 'proyecto',
  'Idle': 'mesa',
  'Outbound Calls': 'mesa',
};

// Los decide el supervisor (Planeación); el ISM no puede ponérselos.
const ESTATUS_DE_SUPERVISOR = ['proyecto', 'vacaciones'];

function leerEstatus(estatus) {
  const texto = String(estatus || '').trim();
  const actividad = Object.keys(ACTIVIDADES).find((k) => k.toLowerCase() === texto.toLowerCase());
  const clave = actividad ? ACTIVIDADES[actividad] : texto.toLowerCase();
  return { clave, etiqueta: actividad || ETIQUETAS[clave] };
}

/**
 * Guarda el estatus del día de un ingeniero en registros_jornada (una fila por ingeniero y día).
 * La vista vw_estatus_actual_ingenieros y el dashboard leen de aquí.
 */
async function setEstatusJornada(userId, estatus, db = pool) {
  const { clave, etiqueta } = leerEstatus(estatus);
  if (!ESTATUS_VALIDOS.includes(clave)) {
    const error = new Error('Estatus de actividad no válido.');
    error.status = 400;
    throw error;
  }

  await db.query(
    `
      INSERT INTO public.registros_jornada
        (id_ingeniero, fecha, hora_entrada, estatus, estatus_actual, actualizado_en)
      VALUES ($1, CURRENT_DATE, CASE WHEN $2 = 'sin_reportar' THEN NULL ELSE CURRENT_TIME END, $2, $3, NOW())
      ON CONFLICT (id_ingeniero, fecha)
      DO UPDATE SET
        estatus = EXCLUDED.estatus,
        estatus_actual = EXCLUDED.estatus_actual,
        hora_entrada = COALESCE(registros_jornada.hora_entrada, EXCLUDED.hora_entrada),
        hora_salida = CASE WHEN EXCLUDED.estatus = 'sin_reportar' THEN CURRENT_TIME ELSE NULL END,
        -- La comida empieza al entrar a comer y termina con el siguiente cambio. Un Break no cuenta como comida.
        hora_inicio_comida = CASE
          WHEN $4 AND NOT (registros_jornada.estatus = 'comida' AND COALESCE(registros_jornada.estatus_actual, '') <> 'Break') THEN CURRENT_TIME
          ELSE registros_jornada.hora_inicio_comida END,
        hora_fin_comida = CASE
          WHEN $4 AND NOT (registros_jornada.estatus = 'comida' AND COALESCE(registros_jornada.estatus_actual, '') <> 'Break') THEN NULL
          WHEN NOT $4 AND registros_jornada.estatus = 'comida' AND COALESCE(registros_jornada.estatus_actual, '') <> 'Break' THEN CURRENT_TIME
          ELSE registros_jornada.hora_fin_comida END,
        actualizado_en = NOW()
    `,
    [Number(userId), clave, etiqueta, clave === 'comida' && etiqueta !== 'Break']
  );

  // Historial para las gráficas del Centro de operaciones (migración 003).
  // Va por fuera de `db` para no abortar una transacción si la tabla aún no existe.
  pool
    .query('INSERT INTO public.historial_estatus (id_ingeniero, estatus) VALUES ($1, $2)', [Number(userId), clave])
    .catch((error) => console.error('No se pudo guardar el historial de estatus:', error.message));

  return clave;
}

module.exports = { setEstatusJornada, leerEstatus, ESTATUS_DE_SUPERVISOR, ESTATUS_VALIDOS, ACTIVIDADES };
