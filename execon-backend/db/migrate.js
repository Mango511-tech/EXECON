const fs = require('node:fs');
const path = require('node:path');
const pool = require('./pool');

// Aplica en orden todas las migraciones .sql de la carpeta migrations.
// Cada migración debe ser idempotente (IF NOT EXISTS) para poder correrla varias veces.
async function migrate() {
  const migrationsDir = path.join(__dirname, 'migrations');
  const files = fs
    .readdirSync(migrationsDir)
    .filter((file) => file.endsWith('.sql'))
    .sort();

  try {
    for (const file of files) {
      const migration = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      await pool.query(migration);
      console.log(`Migración ${file} aplicada correctamente.`);
    }
  } catch (error) {
    console.error('No fue posible aplicar las migraciones:', error.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

migrate();
