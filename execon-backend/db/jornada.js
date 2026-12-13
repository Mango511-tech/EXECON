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

// Opciones que el ISM ve en su selector de estatus -> estatus de la BD (mesa, campo…).
// La opción elegida se guarda tal cual (estatus_actual y historial_estatus.actividad),
// así cada actividad lleva su propio tiempo aunque varias compartan el mismo estatus de la BD.
// Offline = fuera de línea sin terminar la jornada. "Terminar jornada" es una acción aparte.
const ACTIVIDADES = {
  'Offline': 'sin_reportar',
  'Available': 'mesa',
  'Lunch': 'comida',
  'Break': 'comida',
  'Asistencia en campo': 'campo',
  // Ingeniero de campo (ICM)
  'En campo': 'campo',
  'En traslado': 'campo',
  'Comida': 'comida',
  'Atención Grupos de Whatsapp': 'mesa',
  'Atención Correo': 'mesa',
  'Atendiendo Backlog': 'mesa',
  'Capacitación - Reunión': 'proyecto',
  'Idle': 'mesa',
  'Outbound Calls': 'mesa',
};

// Los decide el supervisor (Planeación); el ISM no puede ponérselos.
const ESTATUS_DE_SUPERVISOR = ['proyecto', 'vacaciones'];

const TERMINAR_JORNADA = 'Terminar jornada';

function leerEstatus(estatus) {
  const texto = String(estatus || '').trim();
  if (texto.toLowerCase() === TERMINAR_JORNADA.toLowerCase()) {
    return { clave: 'sin_reportar', etiqueta: 'Jornada terminada', terminar: true };
  }
  const actividad = Object.keys(ACTIVIDADES).find((k) => k.toLowerCase() === texto.toLowerCase());
  const clave = actividad ? ACTIVIDADES[actividad] : texto.toLowerCase();
  return { clave, etiqueta: actividad || ETIQUETAS[clave] };
}

/**
 * Guarda el estatus del día de un ingeniero en registros_jornada (una fila por ingeniero y día).
 * La vista vw_estatus_actual_ingenieros y el dashboard leen de aquí.
 */
async function setEstatusJornada(userId, estatus, db = pool) {
  const { clave, etiqueta, terminar = false } = leerEstatus(estatus);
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
        -- Solo "Terminar jornada" pone la salida; Offline la conserva y cualquier otro estatus la reanuda
        hora_salida = CASE
          WHEN $5 THEN CURRENT_TIME
          WHEN EXCLUDED.estatus = 'sin_reportar' THEN registros_jornada.hora_salida
          ELSE NULL END,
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
    [Number(userId), clave, etiqueta, clave === 'comida' && etiqueta !== 'Break', terminar]
  );

  // Historial para las gráficas del Centro de operaciones (migración 003).
  // Va por fuera de `db` para no abortar una transacción si la tabla aún no existe.
  // Cada cambio abre un tramo nuevo con su actividad (migración 009); sin esa columna guarda solo el estatus.
  pool
    .query('INSERT INTO public.historial_estatus (id_ingeniero, estatus, actividad) VALUES ($1, $2, $3)', [Number(userId), clave, etiqueta])
    .catch((error) => (error.code === '42703'
      ? pool.query('INSERT INTO public.historial_estatus (id_ingeniero, estatus) VALUES ($1, $2)', [Number(userId), clave])
      : Promise.reject(error)))
    .catch((error) => console.error('No se pudo guardar el historial de estatus:', error.message));

  return clave;
}

module.exports = { setEstatusJornada, leerEstatus, ESTATUS_DE_SUPERVISOR, ESTATUS_VALIDOS, ACTIVIDADES };
