import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { config } from './config.js';

let dbPromise = null;

/** Lazily open the embedded PostgreSQL database. */
export function getDb() {
  if (!dbPromise) {
    fs.mkdirSync(path.dirname(config.databaseDir), { recursive: true });
    dbPromise = (async () => {
      const db = new PGlite(config.databaseDir);
      await db.waitReady;
      return db;
    })();
  }
  return dbPromise;
}

/** Run a parameterised query and return the full result object. */
export async function query(text, params = []) {
  const db = await getDb();
  return db.query(text, params);
}

/** Run a parameterised query and return its rows. */
export async function rows(text, params = []) {
  const result = await query(text, params);
  return result.rows;
}

/** Run a parameterised query and return the first row (or undefined). */
export async function one(text, params = []) {
  const result = await rows(text, params);
  return result[0];
}

/** Run a callback inside a database transaction. */
export async function transaction(callback) {
  const db = await getDb();
  return db.transaction(callback);
}

/** Create tables, constraints and indexes from the schema file. */
export async function initSchema() {
  const db = await getDb();
  const schema = fs.readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');
  await db.exec(schema);
}

/** Close the database handle (used by scripts and graceful shutdown). */
export async function closeDb() {
  if (!dbPromise) return;
  const db = await dbPromise;
  await db.close();
  dbPromise = null;
}
