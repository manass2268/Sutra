import { Pool, type QueryResult, type QueryResultRow } from 'pg';
import dotenv from 'dotenv';

dotenv.config();

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error('DATABASE_URL is missing in apps/api/.env');
}

export const pool = new Pool({
  connectionString,
  ssl: {
    rejectUnauthorized: false,
  },
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
});

pool.on('error', (err) => {
  console.error('Unexpected Neon PostgreSQL pool error:', err);
});

export async function query<T extends QueryResultRow = any>(
  text: string,
  params?: any[]
): Promise<QueryResult<T>> {
  return pool.query<T>(text, params);
}

export async function verifyDatabaseConnection(): Promise<void> {
  const res = await pool.query('SELECT NOW() AS server_time, current_database() AS db_name');
  console.log(
    `[Neon DB] Connected to "${res.rows[0].db_name}" at ${res.rows[0].server_time}`
  );
}