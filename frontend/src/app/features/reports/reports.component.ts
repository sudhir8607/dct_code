import { CommonModule } from '@angular/common';
import { HttpClient, HttpParams } from '@angular/common/http';
import { ChangeDetectorRef, Component, NgZone, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';

/** Phase 14.2 / 14.3 – reports with date, zone and circle filters and Excel download */
@Component({
  selector: 'engage-reports',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
<section class="ap">
  <header class="ap-head"><div><h2>Reports</h2><p class="sub">Pick a report, set the filters, then View or download Excel.</p></div></header>
  <div class="msg err" *ngIf="error">{{ error }}</div>

  <div class="card">
    <div class="grid">
      <label class="wide">Report
        <select [(ngModel)]="key" (ngModelChange)="result = null">
          <option *ngFor="let r of reports" [value]="r.key">{{ r.name }} – {{ r.about }}</option>
        </select>
      </label>
      <label>From <input type="date" [(ngModel)]="from" [disabled]="!dated" /></label>
      <label>To <input type="date" [(ngModel)]="to" [disabled]="!dated" /></label>
      <label>Zone
        <select [(ngModel)]="zoneId" (ngModelChange)="circleId = ''"><option value="">All</option><option *ngFor="let z of zones" [value]="z.id">{{ z.name }}</option></select>
      </label>
      <label>Circle
        <select [(ngModel)]="circleId"><option value="">All</option><option *ngFor="let c of circlesOfZone" [value]="c.id">{{ c.name }}</option></select>
      </label>
    </div>
    <p class="hint" *ngIf="!dated">This report shows the position today, so it has no dates.</p>
    <div class="row gap">
      <button class="primary" (click)="view()" [disabled]="busy || !key">View</button>
      <button (click)="download()" [disabled]="busy || !key">Download Excel</button>
    </div>
  </div>

  <div class="card" *ngIf="result">
    <h3>{{ result.name }} <span class="pill">{{ result.count }} row(s)</span></h3>
    <p class="hint" *ngIf="!result.rows.length">Nothing found for these filters.</p>
    <div style="overflow: auto" *ngIf="result.rows.length">
      <table>
        <thead><tr><th *ngFor="let c of result.columns">{{ c }}</th></tr></thead>
        <tbody><tr *ngFor="let r of result.rows"><td *ngFor="let c of result.columns">{{ r[c] ?? '' }}</td></tr></tbody>
      </table>
    </div>
  </div>
</section>`,
  styleUrl: '../approvals/approvals.component.css',
})
export class ReportsComponent implements OnInit {
  reports: any[] = [];
  zones: any[] = [];
  circles: any[] = [];
  key = '';
  from = '';
  to = '';
  zoneId = '';
  circleId = '';
  result: any = null;
  busy = false;
  error = '';

  constructor(private readonly http: HttpClient, private readonly cdr: ChangeDetectorRef, private readonly zone: NgZone) {}

  get dated(): boolean { return !!this.reports.find((r) => r.key === this.key)?.dated; }
  get circlesOfZone(): any[] { return this.zoneId ? this.circles.filter((c) => String(c.zone_id) === String(this.zoneId)) : this.circles; }

  async ngOnInit(): Promise<void> {
    const first = new Date();
    this.from = `${first.getFullYear()}-${String(first.getMonth() + 1).padStart(2, '0')}-01`;
    await this.run(async () => {
      const r: any = await firstValueFrom(this.http.get('/api/reports'));
      this.reports = r.reports; this.zones = r.zones; this.circles = r.circles;
      this.key = this.reports[0]?.key || '';
      if (!this.reports.length) this.error = 'No reports are open to your profile.';
    });
  }

  private params(): HttpParams {
    let p = new HttpParams();
    if (this.dated && this.from) p = p.set('from', this.from);
    if (this.dated && this.to) p = p.set('to', this.to);
    if (this.zoneId) p = p.set('zone_id', this.zoneId);
    if (this.circleId) p = p.set('circle_id', this.circleId);
    return p;
  }
  private async run<T>(fn: () => Promise<T>): Promise<T | undefined> {
    this.busy = true; this.error = '';
    try { return await fn(); } catch (e: any) {
      let msg = e?.error?.error;
      if (e?.error instanceof Blob) { try { msg = JSON.parse(await e.error.text()).error; } catch { /* keep */ } }
      this.error = msg || 'Something went wrong'; return undefined;
    } finally { this.busy = false; this.zone.run(() => this.cdr.detectChanges()); }
  }
  async view(): Promise<void> {
    await this.run(async () => { this.result = await firstValueFrom(this.http.get(`/api/reports/${this.key}`, { params: this.params() })); });
  }
  async download(): Promise<void> {
    await this.run(async () => {
      const blob = await firstValueFrom(this.http.get(`/api/reports/${this.key}/excel`, { params: this.params(), responseType: 'blob' }));
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${this.key}_${new Date().toISOString().slice(0, 10)}.xlsx`;
      a.click();
      URL.revokeObjectURL(a.href);
    });
  }
}
