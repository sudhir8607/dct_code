import app from './app';
import { env } from './config/env';
import { sendReminders } from './modules/approvals/approvals.service';
import { poReminders } from './modules/paid-repair/paid-repair.service';
import { pmReminders } from './modules/pm/pm.service';
import { mslRun } from './modules/inventory/inventory.service';
import { flushOutbox } from './modules/messages/messages.service';
import { sendQueue } from './modules/sap/sap.service';

app.listen(env.port, () => {
  console.log(`ENGAGE API listening on ${env.port}`);
});

// Phase 5.7 – reminders for approvals waiting too long (every 15 minutes)
setInterval(() => {
  sendReminders().catch((e) => console.error('Approval reminders failed:', e?.message || e));
  // Phase 7.6 – PO follow-up at 45 / 60 days after the quote was sent
  poReminders().catch((e) => console.error('PO reminders failed:', e?.message || e));
  // Phase 8 – PM visits due in 7 days, PM bills due, contracts expired
  pmReminders().catch((e) => console.error('PM reminders failed:', e?.message || e));
  // Phase 9.7 – stock below MSL → system product request (weekly by default, MSL_RUN_DAYS)
  mslRun().catch((e) => console.error('MSL run failed:', e?.message || e));
}, 15 * 60 * 1000);

// Phase 13.4 – send queued SMS / email every minute (waits while no provider is set in .env)
setInterval(() => {
  flushOutbox().catch((e) => console.error('Outbox failed:', e?.message || e));
  // Phase 15 – SAP queue (sends only when SAP_API_URL is set)
  sendQueue().catch((e) => console.error('SAP link failed:', e?.message || e));
}, 60 * 1000);
