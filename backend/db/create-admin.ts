/**
 * Creates (or resets) the first administrator account.
 * Usage:  npm run create-admin -- <userId> <password>
 */
import { masterDb } from '../src/config/db';
import { hashPassword, passwordProblem } from '../src/shared/auth/password';

async function main() {
  const [userId, password] = process.argv.slice(2);
  if (!userId || !password) throw new Error('Usage: npm run create-admin -- <userId> <password>');
  const problem = passwordProblem(password);
  if (problem) throw new Error(problem);
  const [p]: any = await masterDb.query("SELECT id, name FROM user_profiles WHERE name='System Administrator'");
  const [r]: any = await masterDb.query("SELECT id, name FROM user_roles WHERE name='System Administrator'");
  if (!p.length || !r.length) throw new Error('Run "npm run migrate" first');
  const hash = await hashPassword(password);
  const [existing]: any = await masterDb.query('SELECT id FROM users WHERE user_id=?', [userId]);
  if (existing.length) {
    await masterDb.query(
      'UPDATE users SET password_hash=?, profile_id=?, profile_name=?, role_id=?, role_name=?, is_active=1, locked=0, failed_login_count=0 WHERE id=?',
      [hash, p[0].id, p[0].name, r[0].id, r[0].name, existing[0].id]
    );
    console.log(`Administrator "${userId}" updated.`);
  } else {
    await masterDb.query(
      'INSERT INTO users (user_id, first_name, password_hash, profile_id, profile_name, role_id, role_name, is_active) VALUES (?,?,?,?,?,?,?,1)',
      [userId, 'Administrator', hash, p[0].id, p[0].name, r[0].id, r[0].name]
    );
    console.log(`Administrator "${userId}" created.`);
  }
}

main()
  .catch((err) => {
    console.error(String(err.message || err));
    process.exitCode = 1;
  })
  .finally(() => masterDb.end());
