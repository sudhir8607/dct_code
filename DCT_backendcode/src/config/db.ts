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
});

export const auditDb = new Pool({
  host: env.pg.host,
  port: env.pg.port,
  user: env.pg.user,
  password: env.pg.password,
  database: env.pg.database,
  max: 10,
  connectionTimeoutMillis: 3000,
});
