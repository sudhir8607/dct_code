import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ChangeDetectorRef, Component, NgZone, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';

/** Phase 13.1 / 13.4 – message templates (admin) and the SMS / email log */
@Component({
  selector: 'engage-message-templates',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
<section class="ap">
  <header class="ap-head">
    <div><h2>Message Templates</h2>
      <p class="sub">Wording of every in-app, SMS and email message. Words in double curly brackets, like {{ '{{' }}record{{ '}}' }}, are filled in by the system.</p></div>
    <nav class="tabs"><button [class.on]="tab === 't'" (click)="tab = 't'; load()">Templates</button><button [class.on]="tab === 'o'" (click)="tab = 'o'; load()">SMS / email log</button></nav>
  </header>
  <div class="msg err" *ngIf="error">{{ error }}</div>
  <div class="msg ok" *ngIf="done">{{ done }}</div>

  <div class="card" *ngIf="tab === 't'">
    <table>
      <thead><tr><th>Event</th><th>Channel</th><th>Subject / title</th><th>Text</th><th>On</th><th></th></tr></thead>
      <tbody>
        <tr *ngFor="let t of rows">
          <ng-container *ngIf="edit?.id !== t.id; else editRow">
            <td>{{ t.event_name }}<br /><small>{{ t.source }}</small></td><td><span class="pill">{{ t.channel }}</span></td>
            <td>{{ t.subject || '—' }}</td><td style="white-space: pre-line; max-width: 420px">{{ t.body }}</td>
            <td>{{ +t.is_active ? 'Yes' : 'No' }}</td><td><button (click)="startEdit(t)">Change</button></td>
          </ng-container>
          <ng-template #editRow>
            <td>{{ t.event_name }}<br /><small>Fill-ins: {{ t.placeholders }}</small></td><td>{{ t.channel }}</td>
            <td><input [(ngModel)]="edit.subject" [disabled]="t.channel === 'SMS'" /></td>
            <td><textarea rows="5" [(ngModel)]="edit.body"></textarea><small *ngIf="t.channel === 'SMS'">{{ edit.body?.length || 0 }} / 480</small></td>
            <td><input type="checkbox" [(ngModel)]="edit.is_active" /></td>
            <td><button class="primary" (click)="save()" [disabled]="busy">Save</button><button (click)="edit = null">Cancel</button></td>
          </ng-template>
        </tr>
      </tbody>
    </table>
  </div>

  <ng-container *ngIf="tab === 'o'">
    <div class="msg" [class.err]="!provider.email || !provider.sms" [class.ok]="provider.email && provider.sms">
      Email provider: <b>{{ provider.email ? 'set' : 'not set' }}</b> · SMS provider: <b>{{ provider.sms ? 'set' : 'not set' }}</b>.
      <span *ngIf="!provider.email || !provider.sms">Messages wait in the log until SMTP_* / SMS_HTTP_URL are set in the server's .env.</span>
    </div>
    <div class="row gap"><button (click)="sendNow()" [disabled]="busy">Send queued now</button></div>
    <div class="card">
      <table>
        <thead><tr><th>When</th><th>Channel</th><th>To</th><th>Event</th><th>Message</th><th>Status</th></tr></thead>
        <tbody><tr *ngFor="let o of outbox">
          <td>{{ o.created_at }}</td><td>{{ o.channel }}</td><td>{{ o.recipient || '' }}<br /><small>{{ o.to_address }}</small></td><td>{{ o.event_code || '—' }}</td>
          <td><b *ngIf="o.subject">{{ o.subject }}</b><div style="white-space: pre-line; max-height: 90px; overflow: auto">{{ o.body }}</div></td>
          <td><span class="pill" [class.good]="o.status === 'Sent'" [class.bad]="o.status !== 'Sent' && o.status !== 'Queued'">{{ o.status }}</span><br /><small>{{ o.last_error }}</small></td>
        </tr></tbody>
      </table>
    </div>
  </ng-container>
</section>`,
  styleUrl: '../approvals/approvals.component.css',
})
export class MessageTemplatesComponent implements OnInit {
  tab: 't' | 'o' = 't';
  rows: any[] = [];
  outbox: any[] = [];
  provider: any = {};
  edit: any = null;
  busy = false;
  error = '';
  done = '';
  constructor(private readonly http: HttpClient, private readonly cdr: ChangeDetectorRef, private readonly zone: NgZone) {}
  async ngOnInit(): Promise<void> { await this.load(); }
  private async run<T>(fn: () => Promise<T>): Promise<T | undefined> {
    this.busy = true; this.error = '';
    try { return await fn(); } catch (e: any) { this.error = e?.error?.error || 'Something went wrong'; return undefined; }
    finally { this.busy = false; this.zone.run(() => this.cdr.detectChanges()); }
  }
  async load(): Promise<void> {
    await this.run(async () => {
      if (this.tab === 't') this.rows = (await firstValueFrom(this.http.get('/api/messages/templates'))) as any[];
      else { const r: any = await firstValueFrom(this.http.get('/api/messages/outbox')); this.outbox = r.rows; this.provider = r.provider; }
    });
  }
  startEdit(t: any): void { this.edit = { ...t, is_active: !!+t.is_active }; }
  async save(): Promise<void> {
    const r = await this.run(() => firstValueFrom(this.http.put(`/api/messages/templates/${this.edit.id}`, this.edit)));
    if (r) { this.edit = null; this.done = 'Saved – new messages use this wording'; await this.load(); }
  }
  async sendNow(): Promise<void> {
    const r: any = await this.run(() => firstValueFrom(this.http.post('/api/messages/outbox/send', {})));
    if (r) { this.done = `${r.sent} sent, ${r.waiting} waiting`; await this.load(); }
  }
}
