/**
 * Runs the database change files in backend/db (002_*.sql, 003_*.sql, ...) in order.
 * Each file runs once; finished files are recorded in schema_migrations.
 * 001_base_schema.sql is the starting structure and is skipped.
 *
 * Works on MySQL 8 and MariaDB: "ALTER TABLE t ADD COLUMN IF NOT EXISTS c ..."
 * is checked against information_schema before running.
 *
 * Usage:  npm run migrate
 */
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { masterDb } from '../src/config/db';

const ADD_COL = /^ALTER\s+TABLE\s+`?(\w+)`?\s+ADD\s+COLUMN\s+IF\s+NOT\s+EXISTS\s+`?(\w+)`?\s+([\s\S]+)$/i;

function splitStatements(sql: string): string[] {
  return sql
    .split('\n')
    .filter((l) => !l.trim().startsWith('--'))
    .join('\n')
    .split(/;\s*(?:\n|$)/)
    .map((s) => s.trim())
    .filter(Boolean);
}

async function columnExists(table: string, column: string): Promise<boolean> {
  const [rows]: any = await masterDb.query(
    'SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name=? AND column_name=?',
    [table, column]
  );
  return rows.length > 0;
}

async function main() {
  await masterDb.query(
    'CREATE TABLE IF NOT EXISTS schema_migrations (name VARCHAR(190) PRIMARY KEY, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)'
  );
  const [doneRows]: any = await masterDb.query('SELECT name FROM schema_migrations');
  const done = new Set(doneRows.map((r: any) => r.name));

  const dir = __dirname;
  const files = readdirSync(dir)
    .filter((f) => /^\d{3}_.+\.sql$/.test(f) && !f.startsWith('001_'))
    .sort();

  for (const file of files) {
    if (done.has(file)) {
      console.log(`skip  ${file} (already applied)`);
      continue;
    }
    console.log(`apply ${file}`);
    for (const stmt of splitStatements(readFileSync(join(dir, file), 'utf8'))) {
      const m = stmt.match(ADD_COL);
      if (m) {
        if (await columnExists(m[1], m[2])) continue;
        await masterDb.query(`ALTER TABLE \`${m[1]}\` ADD COLUMN \`${m[2]}\` ${m[3]}`);
      } else {
        await masterDb.query(stmt);
      }
    }
    await masterDb.query('INSERT INTO schema_migrations (name) VALUES (?)', [file]);
  }
  console.log('Database is up to date.');
}

main()
  .catch((err) => {
    console.error('Migration failed:', err);
    process.exitCode = 1;
  })
  .finally(() => masterDb.end());
