import { CommonModule } from '@angular/common';
import { HttpClient, HttpParams } from '@angular/common/http';
import { ChangeDetectorRef, Component, NgZone, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { LovService } from '../../core/services/lov.service';

/** Phase 15 – SAP link: what has gone to SAP, what is waiting, what failed */
@Component({
  selector: 'engage-sap-link',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
<section class="ap">
  <header class="ap-head"><div><h2>SAP Link</h2>
    <p class="sub">Stock transfers, receipts, GRNs, repair parts and approved claims go to SAP from here. Stores down to SCH level only – engineer stock stays in the CRM.</p></div>
    <nav class="tabs"><button [class.on]="tab === 'out'" (click)="tab = 'out'">Going to SAP</button><button [class.on]="tab === 'in'" (click)="openIn()">Data from SAP</button></nav></header>
  <div class="msg err" *ngIf="error">{{ error }}</div>
  <div class="msg ok" *ngIf="done">{{ done }}</div>

  <!-- Data from SAP: kept in the sap_ tables and applied to ENGAGE -->
  <ng-container *ngIf="tab === 'in'">
    <div class="msg">Until ENGAGE is connected to SAP, load the SAP export here (Excel or CSV). Later SAP can send the same data itself. Everything SAP sent is kept as it came; ENGAGE uses it and lists what it could not match.</div>
    <div class="card">
      <table>
        <thead><tr><th>SAP data</th><th>Rows held</th><th>Not matched</th><th>Last load</th><th></th></tr></thead>
        <tbody><tr *ngFor="let f of feeds" [style.background]="feed?.key === f.key ? '#eef2ff' : ''">
          <td><b>{{ f.name }}</b></td><td>{{ f.total }}</td>
          <td><span class="pill" [class.bad]="f.not_matched" [class.good]="!f.not_matched">{{ f.not_matched }}</span><span *ngIf="f.differs" class="pill bad" style="margin-left: 4px">{{ f.differs }} differ</span></td>
          <td><small *ngIf="f.last">{{ f.last.loaded_at }} · {{ f.last.source }} · {{ f.last.loaded_by }}<br />{{ f.last.rows_total }} rows, {{ f.last.rows_not_matched }} not matched</small><small *ngIf="!f.last">never</small></td>
          <td><button (click)="pickFeed(f)">Open</button></td></tr></tbody>
      </table>
    </div>
    <div class="card" *ngIf="feed">
      <h3>{{ feed.name }}</h3>
      <p class="hint">1. Download the template (or rename the SAP export columns to match). 2. Choose the file – it is checked straight away. 3. If there are no problems, press Save – the rows are kept and applied to ENGAGE.</p>
      <div class="row gap wrap">
        <button (click)="template()" [disabled]="busy">Download template</button>
        <input type="file" accept=".xlsx,.csv" (change)="chooseFile($event)" style="max-width: 320px" />
      </div>
      <div *ngIf="result" class="picked">
        <div><b>{{ result.rows }}</b> row(s) · <b>{{ result.valid }}</b> ready · <b [style.color]="result.errors.length ? '#b91c1c' : ''">{{ result.errors.length }}</b> problem(s)
          <span *ngIf="result.saved"> · <b>{{ result.saved }}</b> saved: {{ result.applied }} applied<span *ngIf="result.matches || result.differs">, {{ result.matches }} match, {{ result.differs }} differ</span>, {{ result.not_matched }} not matched</span></div>
        <table *ngIf="result.errors.length"><thead><tr><th>Excel row</th><th>Problem</th></tr></thead><tbody><tr *ngFor="let e of result.errors.slice(0, 200)"><td>{{ e.row }}</td><td>{{ e.message }}</td></tr></tbody></table>
        <button class="primary" *ngIf="!result.errors.length && !result.saved && result.valid" (click)="saveFile()" [disabled]="busy">Save {{ result.valid }} row(s)</button>
      </div>
      <div class="row gap wrap" style="margin-top: 14px">
        <label>Show <select [(ngModel)]="feedStatus" (change)="loadRows()"><option value="">All</option><option *ngFor="let s of lov.items('SAP_APPLY_STATUS')" [value]="s.code">{{ s.label }}</option></select></label>
        <input [(ngModel)]="feedSearch" (keyup.enter)="loadRows()" placeholder="Search" style="width: 160px" />
        <button (click)="loadRows()" [disabled]="busy">Find</button>
        <button *ngIf="feed.not_matched || feed.differs" (click)="reapply()" [disabled]="busy">Apply again ({{ feed.not_matched + feed.differs }})</button>
      </div>
      <div style="overflow-x: auto"><table>
        <thead><tr><th *ngFor="let c of feed.columns">{{ c.label }}</th><th>Result</th><th>Received</th></tr></thead>
        <tbody><tr *ngFor="let r of feedRows"><td *ngFor="let c of feed.columns">{{ cell(r[c.key]) }}</td>
          <td><span class="pill" [class.good]="r.apply_status === lov.label('SAP_APPLY_STATUS', 'APPLIED') || r.apply_status === lov.label('SAP_APPLY_STATUS', 'MATCHES')"
            [class.bad]="r.apply_status === lov.label('SAP_APPLY_STATUS', 'NOT_MATCHED') || r.apply_status === lov.label('SAP_APPLY_STATUS', 'DIFFERS')">{{ r.apply_status || '—' }}</span><br /><small>{{ r.apply_note }}</small></td>
          <td><small>{{ r.received_at }}</small></td></tr></tbody>
      </table></div>
      <p class="hint" *ngIf="!feedRows.length">No rows.</p>
    </div>
  </ng-container>

  <ng-container *ngIf="tab === 'out'">
  <div class="msg" [class.ok]="connected" [class.err]="!connected">
    SAP connection: <b>{{ connected ? 'set' : 'not set' }}</b>.
    <span *ngIf="!connected">Documents wait here. Once SAP_API_URL is set in the server's .env they are sent automatically. Until then, post in SAP by hand and type the SAP number here.</span>
  </div>

  <div class="card">
    <div class="row gap wrap">
      <label>Status <select [(ngModel)]="status" (change)="load()"><option value="">All</option><option *ngFor="let s of lov.items('SAP_SYNC_STATUS')" [value]="s.label">{{ s.label }} ({{ count(s.label) }})</option></select></label>
      <label>Document <select [(ngModel)]="docType" (change)="load()"><option value="">All</option><option *ngFor="let d of lov.items('SAP_DOC_TYPE')" [value]="d.code">{{ d.label }}</option></select></label>
      <button *ngIf="auth.me()?.isAdmin" (click)="sendNow()" [disabled]="busy">Send now</button>
    </div>
    <table>
      <thead><tr><th>Document</th><th>Reference</th><th>Made</th><th>Status</th><th>SAP no.</th><th></th></tr></thead>
      <tbody>
        <tr *ngFor="let d of rows">
          <td>{{ d.doc_name || d.doc_type }}<details><summary>What is sent</summary><pre style="white-space: pre-wrap; font-size: 11px">{{ pretty(d.payload) }}</pre></details></td>
          <td>{{ d.reference }}</td><td>{{ d.created_at }}</td>
          <td><span class="pill" [class.good]="d.status === lov.label('SAP_SYNC_STATUS', 'POSTED')" [class.bad]="d.status === lov.label('SAP_SYNC_STATUS', 'FAILED')">{{ d.status }}</span>
            <br /><small *ngIf="d.last_error">{{ d.last_error }}</small><small *ngIf="d.remarks">{{ d.remarks }}</small></td>
          <td>{{ d.sap_document_no || '—' }}<br /><small *ngIf="d.posted_by">{{ d.posted_by }} · {{ d.posted_at }}</small></td>
          <td>
            <ng-container *ngIf="open(d)">
              <div class="row"><input [(ngModel)]="d._no" placeholder="SAP document no." style="width: 140px" /><button class="primary" (click)="settle(d, 'post')" [disabled]="busy">Save</button></div>
              <div class="row"><input [(ngModel)]="d._why" placeholder="why not needed" style="width: 140px" /><button (click)="settle(d, 'skip')" [disabled]="busy">Not needed</button></div>
              <button *ngIf="d.status === lov.label('SAP_SYNC_STATUS', 'FAILED')" (click)="retry(d)" [disabled]="busy">Try again</button>
            </ng-container>
          </td>
        </tr>
      </tbody>
    </table>
    <p class="hint" *ngIf="!rows.length">Nothing here.</p>
  </div>
  </ng-container>
</section>`,
  styleUrl: '../approvals/approvals.component.css',
})
export class SapLinkComponent implements OnInit {
  rows: any[] = [];
  counts: any[] = [];
  connected = false;
  status = '';
  docType = '';
  busy = false;
  error = '';
  done = '';
  tab: 'out' | 'in' = 'out';
  feeds: any[] = [];
  feed: any = null;
  feedRows: any[] = [];
  feedStatus = '';
  feedSearch = '';
  file: File | null = null;
  result: any = null;
  constructor(private readonly http: HttpClient, public readonly lov: LovService, public readonly auth: AuthService, private readonly cdr: ChangeDetectorRef, private readonly zone: NgZone) {}

  async ngOnInit(): Promise<void> { await this.lov.ensureLoaded(); this.status = this.lov.label('SAP_SYNC_STATUS', 'WAITING'); await this.load(); }
  count(s: string): number { return Number(this.counts.find((c) => c.status === s)?.n || 0); }
  open(d: any): boolean { return ![this.lov.label('SAP_SYNC_STATUS', 'POSTED'), this.lov.label('SAP_SYNC_STATUS', 'SKIPPED')].includes(d.status); }
  pretty(p: any): string { try { return JSON.stringify(typeof p === 'string' ? JSON.parse(p) : p, null, 2); } catch { return String(p); } }
  private async run<T>(fn: () => Promise<T>): Promise<T | undefined> {
    this.busy = true; this.error = '';
    try { return await fn(); } catch (e: any) {
      let msg = e?.error?.error;
      if (e?.error instanceof Blob) { try { msg = JSON.parse(await e.error.text()).error; } catch { /* keep */ } }
      this.error = msg || 'Something went wrong'; return undefined;
    }
    finally { this.busy = false; this.zone.run(() => this.cdr.detectChanges()); }
  }
  async load(): Promise<void> {
    let p = new HttpParams();
    if (this.status) p = p.set('status', this.status);
    if (this.docType) p = p.set('doc_type', this.docType);
    await this.run(async () => { const r: any = await firstValueFrom(this.http.get('/api/sap/documents', { params: p })); this.rows = r.rows; this.counts = r.counts; this.connected = r.connected; });
  }
  async settle(d: any, action: 'post' | 'skip'): Promise<void> {
    const r = await this.run(() => firstValueFrom(this.http.post(`/api/sap/documents/${d.id}/settle`, { action, sap_document_no: d._no, remarks: d._why })));
    if (r) { this.done = action === 'post' ? `${d.reference}: SAP number saved` : `${d.reference}: marked not needed`; await this.load(); }
  }
  async retry(d: any): Promise<void> { const r = await this.run(() => firstValueFrom(this.http.post(`/api/sap/documents/${d.id}/retry`, {}))); if (r) await this.load(); }
  async sendNow(): Promise<void> {
    const r: any = await this.run(() => firstValueFrom(this.http.post('/api/sap/send', {})));
    if (r) { this.done = r.connected ? `${r.sent} sent` : 'SAP connection is not set – nothing sent'; await this.load(); }
  }

  // ---------------------------------------------------------------- data from SAP
  cell(v: any): string { return v === null || v === undefined || v === '' ? '—' : String(v).replace(/T00:00:00.*$/, ''); }
  async openIn(): Promise<void> { this.tab = 'in'; this.done = ''; await this.loadFeeds(); }
  async loadFeeds(): Promise<void> {
    await this.run(async () => {
      this.feeds = (await firstValueFrom(this.http.get('/api/sap/data'))) as any[];
      if (this.feed) this.feed = this.feeds.find((f) => f.key === this.feed.key) || null;
    });
  }
  async pickFeed(f: any): Promise<void> { this.feed = f; this.result = null; this.file = null; this.feedStatus = ''; this.feedSearch = ''; await this.loadRows(); }
  async loadRows(): Promise<void> {
    if (!this.feed) return;
    let p = new HttpParams();
    if (this.feedStatus) p = p.set('status', this.feedStatus);
    if (this.feedSearch) p = p.set('search', this.feedSearch);
    await this.run(async () => { this.feedRows = (await firstValueFrom(this.http.get(`/api/sap/data/${this.feed.key}/rows`, { params: p }))) as any[]; });
  }
  async template(): Promise<void> {
    await this.run(async () => {
      const blob = await firstValueFrom(this.http.get(`/api/sap/data/${this.feed.key}/template`, { responseType: 'blob' }));
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `sap_${this.feed.key}_template.xlsx`; a.click(); URL.revokeObjectURL(a.href);
    });
  }
  private async send(save: boolean): Promise<void> {
    if (!this.file) return;
    const f = this.file;
    this.result = await this.run(() => firstValueFrom(this.http.post(`/api/sap/data/${this.feed.key}?filename=${encodeURIComponent(f.name)}${save ? '&mode=save' : ''}`, f,
      { headers: { 'content-type': 'application/octet-stream' } })));
  }
  async chooseFile(ev: Event): Promise<void> { this.file = (ev.target as HTMLInputElement).files?.[0] || null; this.done = ''; await this.send(false); }
  async saveFile(): Promise<void> {
    await this.send(true);
    if (this.result?.saved) { this.done = `${this.result.saved} row(s) kept from SAP`; await this.loadFeeds(); await this.loadRows(); }
  }
  async reapply(): Promise<void> {
    const r: any = await this.run(() => firstValueFrom(this.http.post(`/api/sap/data/${this.feed.key}/reapply`, {})));
    if (r) { this.done = `${r.rows} row(s) tried again: ${r.applied} applied${r.matches || r.differs ? `, ${r.matches} match, ${r.differs} differ` : ''}, ${r.not_matched} still not matched`; await this.loadFeeds(); await this.loadRows(); }
  }
}
