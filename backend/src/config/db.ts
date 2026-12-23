import mysql from 'mysql2/promise';
import { Pool } from 'pg';
import { env } from './env';

export const masterDb = mysql.createPool({
  host: env.mysql.host,
  port: env.mysql.port,
  user: env.mysql.user,
  password: env.mysql.password,
  database: env.mysql.database,
  waitForConnections: true,
  connectionLimit: 10,
  allowPublicKeyRetrieval: true,
  // Return DATE / DATETIME exactly as stored (no time-zone shift, e.g. 11 Dec showing as 10 Dec)
  dateStrings: true,
});

/**
 * The database server runs on UTC; users are in India. Every connection works in India time so that NOW(), CURDATE()
 * ("today", "days late", reminders) and TIMESTAMP columns match the user's clock. Change with DB_TIME_ZONE (e.g. +05:30).
 */
const DB_TIME_ZONE = /^[+-]\d{2}:\d{2}$/.test(process.env.DB_TIME_ZONE || '') ? process.env.DB_TIME_ZONE! : '+05:30';
(masterDb as any).pool.on('connection', (conn: any) => conn.query(`SET time_zone = '${DB_TIME_ZONE}'`));

export const auditDb = new Pool({
  host: env.pg.host,
  port: env.pg.port,
  user: env.pg.user,
  password: env.pg.password,
  database: env.pg.database,
  max: 10,
  connectionTimeoutMillis: 3000,
});
