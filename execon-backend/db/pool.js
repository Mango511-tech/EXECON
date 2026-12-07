const { Pool } = require('pg');

require('dotenv').config();

const pool = new Pool({
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 5432),
  database: process.env.DB_NAME,
  // En servicios en la nube (Neon, Supabase...) hay que activar SSL con DB_SSL=true
  ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
});

pool
  .query('SELECT NOW() AS fecha_servidor')
  .then((result) => {
    console.log(
      `🟢 Conectado exitosamente a PostgreSQL (${process.env.DB_NAME})`,
    );
    console.log(
      `🕒 Hora del servidor PostgreSQL: ${result.rows[0].fecha_servidor}`,
    );
  })
  .catch((error) => {
    console.error(
      '🔴 Error al conectar con PostgreSQL:',
      error.message,
    );
  });

// La operación es en Monterrey: sin esto Neon usa UTC y "hoy" cambia a las 18:00.
const ZONA_HORARIA = process.env.DB_TIMEZONE || 'America/Monterrey';
pool.on('connect', (client) => {
  client
    .query(`SELECT set_config('TimeZone', $1, false)`, [ZONA_HORARIA])
    .catch((error) => console.error('No se pudo fijar la zona horaria:', error.message));
});

pool.on('error', (error) => {
  console.error(
    '🔴 Error inesperado en un cliente inactivo de PostgreSQL:',
    error.message,
  );
});

module.exports = pool;