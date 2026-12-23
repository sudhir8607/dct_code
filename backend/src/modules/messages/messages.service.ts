import nodemailer from 'nodemailer';
import { PoolConnection } from 'mysql2/promise';
import { masterDb } from '../../config/db';
import { AuthUser } from '../../shared/auth/auth.middleware';
import { AppError } from '../../shared/middleware/errorHandler';
import { recordAudit } from '../../shared/utils/audit';

/**
 * Phase 13 – Messages
 * 13.1 templates the admin can change (message_templates, one row per event and channel)
 * 13.2 details filled in automatically ({{record}}, {{name}}, {{url}} …)
 * 13.3 in-app messages (bell)
 * 13.4 SMS and email go through the outbox and are sent by the provider set in .env
 *      (SMTP_HOST/SMTP_PORT/SMTP_USER/SMTP_PASS/SMTP_FROM; SMS_HTTP_URL with {mobile} and {message}). Without a provider they wait in the outbox.
 */

type Db = PoolConnection | typeof masterDb;
type Vars = Record<string, string | number | null | undefined>;

let cache: { at: number; rows: any[] } | null = null;
async function templates(conn: Db) {
  if (cache && Date.now() - cache.at < 30_000) return cache.rows;
  const [rows]: any = await conn.query('SELECT * FROM message_templates WHERE is_active=1');
  cache = { at: Date.now(), rows };
  return rows;
}
export function clearTemplateCache() { cache = null; }

export function render(text: string | null, vars: Vars): string {
  return String(text || '').replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => (vars[k] == null ? '' : String(vars[k])));
}
const appUrl = () => (process.env.APP_URL || 'http://localhost:4200').replace(/\/$/, '');

/**
 * Send one event to some users on every channel the event has an active template for.
 * link is a screen path like "/m/expense_management" – it becomes {{url}} and the bell link.
 */
export async function send(conn: Db, event: string, userIds: Array<number | null | undefined>, vars: Vars, obj: { type: string; id: number }, link?: string) {
  const ids = [...new Set(userIds.filter(Boolean).map(Number))];
  if (!ids.length) return;
  const tpl = (await templates(conn)).filter((t: any) => t.event_code === event);
  if (!tpl.length) return;
  const [people]: any = await conn.query(
    `SELECT u.id, TRIM(CONCAT_WS(' ', u.first_name, u.last_name)) AS name, COALESCE(NULLIF(u.email,''), c.email_id) AS email,
            COALESCE(NULLIF(u.mobile,''), c.mobile, c.phone) AS mobile
       FROM users u LEFT JOIN contacts c ON c.id = u.contact_id WHERE u.id IN (?)`, [ids]);
  for (const p of people) {
    const v = { ...vars, name: p.name, url: appUrl() + (link || '/') };
    for (const t of tpl) {
      const subject = render(t.subject, v);
      const body = render(t.body, v);
      if (t.channel === 'INAPP') {
        await conn.query('INSERT INTO notifications (recipient_user_id, title, message, object_type, object_id, link) VALUES (?,?,?,?,?,?)',
          [p.id, (subject || body).slice(0, 250), body, obj.type, obj.id, link || null]);
        continue;
      }
      const to = t.channel === 'SMS' ? p.mobile : p.email;
      await conn.query(
        `INSERT INTO message_outbox (channel, to_address, subject, body, template_code, event_code, object_type, object_id, recipient_user_id, status)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
        [t.channel, to || '-', subject || null, body, `${event}.${t.channel}`, event, obj.type, obj.id, p.id,
         to ? 'Queued' : t.channel === 'SMS' ? 'No mobile number' : 'No email address']);
    }
  }
}

// ---------------------------------------------------------------- 13.4 sending the outbox

let mailer: nodemailer.Transporter | null | undefined;
function mail() {
  if (mailer !== undefined) return mailer;
  mailer = process.env.SMTP_HOST
    ? nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT || 587),
        secure: Number(process.env.SMTP_PORT) === 465,
        auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
      })
    : null;
  return mailer;
}

async function sendSms(to: string, text: string) {
  const url = process.env.SMS_HTTP_URL;
  if (!url) return false;
  const full = url.replace('{mobile}', encodeURIComponent(to)).replace('{message}', encodeURIComponent(text.slice(0, 480)));
  const r = await fetch(full, { method: process.env.SMS_HTTP_METHOD || 'GET' });
  if (!r.ok) throw new Error(`SMS gateway answered ${r.status}`);
  return true;
}

/** Send what is queued. Messages wait while no provider is set. */
export async function flushOutbox(limit = 50) {
  const [rows]: any = await masterDb.query("SELECT * FROM message_outbox WHERE status IN ('Queued','Failed') AND attempts < 5 ORDER BY id LIMIT ?", [limit]);
  let sent = 0;
  for (const m of rows) {
    try {
      let done = false;
      if (m.channel === 'EMAIL' && mail()) {
        await mail()!.sendMail({ from: process.env.SMTP_FROM || process.env.SMTP_USER, to: m.to_address, subject: m.subject || '(no subject)', text: m.body });
        done = true;
      } else if (m.channel === 'SMS') {
        done = await sendSms(m.to_address, m.body);
      }
      if (done) {
        await masterDb.query("UPDATE message_outbox SET status='Sent', sent_at=NOW(), attempts=attempts+1, last_error=NULL WHERE id=?", [m.id]);
        sent++;
      }
    } catch (e: any) {
      await masterDb.query("UPDATE message_outbox SET status='Failed', attempts=attempts+1, last_error=? WHERE id=?", [String(e?.message || e).slice(0, 1000), m.id]);
    }
  }
  return { sent, waiting: rows.length - sent, provider: { email: !!process.env.SMTP_HOST, sms: !!process.env.SMS_HTTP_URL } };
}

// ---------------------------------------------------------------- 13.3 bell

export async function myNotifications(user: AuthUser, unreadOnly: boolean) {
  const [rows] = await masterDb.query(
    `SELECT id, title, message, object_type, object_id, link, read_at, created_at FROM notifications WHERE recipient_user_id=? ${unreadOnly ? 'AND read_at IS NULL' : ''}
      ORDER BY id DESC LIMIT 50`, [user.id]);
  const [[c]]: any = await masterDb.query('SELECT COUNT(*) AS n FROM notifications WHERE recipient_user_id=? AND read_at IS NULL', [user.id]);
  return { unread: Number(c.n), items: rows };
}

export async function markRead(user: AuthUser, id: number | 'all') {
  if (id === 'all') await masterDb.query('UPDATE notifications SET read_at=NOW() WHERE recipient_user_id=? AND read_at IS NULL', [user.id]);
  else await masterDb.query('UPDATE notifications SET read_at=NOW() WHERE id=? AND recipient_user_id=?', [id, user.id]);
  return { ok: true };
}

// ---------------------------------------------------------------- 13.1 templates (admin)

export async function listTemplates() {
  const [rows] = await masterDb.query('SELECT * FROM message_templates ORDER BY event_name, FIELD(channel, "INAPP", "SMS", "EMAIL")');
  return rows;
}

export async function saveTemplate(id: number, b: any, user: AuthUser) {
  if (!user.isAdmin) throw new AppError(403, 'Only the admin changes message templates');
  if (!String(b?.body || '').trim()) throw new AppError(400, 'The message text cannot be empty');
  const t: any = await masterDb.query('SELECT * FROM message_templates WHERE id=?', [id]).then(([r]: any) => r[0]);
  if (!t) throw new AppError(404, 'Template not found');
  if (t.channel === 'SMS' && String(b.body).length > 480) throw new AppError(400, 'An SMS can be at most 480 characters');
  if (t.channel === 'EMAIL' && !String(b?.subject || '').trim()) throw new AppError(400, 'An email needs a subject');
  await masterDb.query('UPDATE message_templates SET subject=?, body=?, is_active=? WHERE id=?', [b.subject || null, b.body, b.is_active ? 1 : 0, id]);
  await recordAudit('TEMPLATE_CHANGED', 'message_templates', id, user.name, { subject: t.subject, body: t.body, is_active: t.is_active }, b);
  clearTemplateCache();
  return { ok: true };
}

export async function outbox(user: AuthUser, status?: string) {
  if (!user.isAdmin) throw new AppError(403, 'Only the admin sees the message log');
  const [rows] = await masterDb.query(
    `SELECT o.id, o.channel, o.to_address, o.subject, o.body, o.event_code, o.status, o.attempts, o.last_error, o.created_at, o.sent_at,
            TRIM(CONCAT_WS(' ', u.first_name, u.last_name)) AS recipient
       FROM message_outbox o LEFT JOIN users u ON u.id = o.recipient_user_id ${status ? 'WHERE o.status=?' : ''} ORDER BY o.id DESC LIMIT 300`, status ? [status] : []);
  return { rows, provider: { email: !!process.env.SMTP_HOST, sms: !!process.env.SMS_HTTP_URL } };
}
