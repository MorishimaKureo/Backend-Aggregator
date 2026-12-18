import 'dotenv/config';
import { readdir, readFile } from 'node:fs/promises';
import { Pool } from 'pg';

const migrationDirectory = new URL('../data-science/sql/migrations/', import.meta.url);
const migrationPattern = /^\d{3}_[a-z0-9_]+\.sql$/;

async function migrate() {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL harus diatur sebelum menjalankan migrasi.');
  }

  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  let client;

  try {
    client = await pool.connect();
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        migration_id varchar(255) PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);

    const files = (await readdir(migrationDirectory))
      .filter((file) => migrationPattern.test(file))
      .sort();

    if (files.length === 0) {
      throw new Error('Tidak ada file migrasi database yang ditemukan.');
    }

    for (const file of files) {
      const applied = await client.query(
        'SELECT 1 FROM schema_migrations WHERE migration_id = $1',
        [file],
      );
      if (applied.rowCount > 0) {
        console.log(`Lewati ${file} (sudah diterapkan)`);
        continue;
      }

      const sql = await readFile(new URL(file, migrationDirectory), 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query(
          'INSERT INTO schema_migrations (migration_id) VALUES ($1)',
          [file],
        );
        await client.query('COMMIT');
        console.log(`Berhasil menerapkan ${file}`);
      } catch (error) {
        await client.query('ROLLBACK');
        error.message = `Migrasi ${file} gagal: ${error.message}`;
        throw error;
      }
    }
  } finally {
    client?.release();
    await pool.end();
  }
}

await migrate();
