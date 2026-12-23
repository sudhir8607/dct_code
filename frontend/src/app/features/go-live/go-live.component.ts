import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ChangeDetectorRef, Component, NgZone, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';

/** Phase 17 – go-live: readiness, circle-by-circle switch, opening stock and open cases from SFDC */
@Component({
  selector: 'engage-go-live',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
<section class="ap">
  <header class="ap-head"><div><h2>Go-live</h2><p class="sub">What is still missing, which circles are live, and loading opening stock and open cases from the old system.</p></div>
    <nav class="tabs"><button [class.on]="tab === 'check'" (click)="tab = 'check'; load()">Readiness</button><button [class.on]="tab === 'live'" (click)="tab = 'live'">Live circles</button>
      <button [class.on]="tab === 'opening_stock'" (click)="pick('opening_stock')">Opening stock</button><button [class.on]="tab === 'open_cases'" (click)="pick('open_cases')">Open cases (SFDC)</button></nav></header>
  <div class="msg err" *ngIf="error">{{ error }}</div>
  <div class="msg ok" *ngIf="done">{{ done }}</div>

  <div class="card" *ngIf="tab === 'check' && data">
    <h3>Readiness <span class="pill" [class.good]="!data.ready" [class.bad]="data.ready">{{ data.ready ? data.ready + ' to fix' : 'All set' }}</span></h3>
    <div style="overflow-x: auto"><table>
      <thead><tr><th>Area</th><th>Check</th><th>Now</th><th></th><th>What to do</th></tr></thead>
      <tbody><tr *ngFor="let c of data.checks"><td>{{ c.area }}</td><td>{{ c.item }}</td><td>{{ c.area === 'Connections' ? (c.count ? 'set' : 'not set') : c.count }}</td>
        <td><span class="pill" [class.good]="c.ok" [class.bad]="!c.ok">{{ c.ok ? 'OK' : 'Fix' }}</span></td><td>{{ c.tip }}</td></tr></tbody>
    </table></div>
  </div>

  <div class="card" *ngIf="tab === 'live' && data">
    <h3>Live circles</h3>
    <p class="hint">Go live one circle first, then the rest (guide 17.5). Tick the circles that use ENGAGE now. Calls for other circles are refused with "log this call in the old system". <b>No circle ticked = all circles live.</b></p>
    <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 6px 16px; margin: 10px 0 14px">
      <label *ngFor="let c of data.circles" style="display: flex; align-items: center; gap: 8px; font-weight: 400; margin: 0"><input type="checkbox" [(ngModel)]="liveSet[c.id]" style="width: auto; margin: 0" /> {{ c.name }}</label></div>
    <div class="row gap"><button class="primary" (click)="saveLive()" [disabled]="busy">Save</button><span class="hint">Now: {{ data.live === 'all' ? 'all circles' : data.live.length + ' circle(s)' }}</span></div>
  </div>

  <div class="card" *ngIf="tab === 'opening_stock' || tab === 'open_cases'">
    <h3>{{ tab === 'opening_stock' ? 'Opening stock' : 'Open cases from the old system (SFDC)' }}</h3>
    <p class="hint">1. Download the template and fill it. 2. Choose the file – it is checked straight away. 3. If there are no problems, press Save. All rows are saved together, or none.</p>
    <div class="row gap wrap">
      <button (click)="downloadTemplate()" [disabled]="busy">Download template</button>
      <input type="file" accept=".xlsx,.csv" (change)="chooseFile($event)" style="max-width: 320px" />
    </div>
    <div *ngIf="result" class="picked">
      <div><b>{{ result.rows }}</b> row(s) · <b>{{ result.valid }}</b> ready · <b [style.color]="result.errors.length ? '#b91c1c' : ''">{{ result.errors.length }}</b> problem(s)<span *ngIf="result.saved"> · <b>{{ result.saved }}</b> saved</span></div>
      <table *ngIf="result.errors.length"><thead><tr><th>Excel row</th><th>Problem</th></tr></thead><tbody><tr *ngFor="let e of result.errors"><td>{{ e.row }}</td><td>{{ e.message }}</td></tr></tbody></table>
      <button class="primary" *ngIf="!result.errors.length && !result.saved && result.valid" (click)="save()" [disabled]="busy">Save {{ result.valid }} row(s)</button>
      <div *ngIf="result.made?.length"><small>{{ result.made.join(' · ') }}</small></div>
    </div>
  </div>
</section>`,
  styleUrl: '../approvals/approvals.component.css',
})
export class GoLiveComponent implements OnInit {
  tab: 'check' | 'live' | 'opening_stock' | 'open_cases' = 'check';
  data: any = null;
  liveSet: Record<number, boolean> = {};
  file: File | null = null;
  result: any = null;
  busy = false;
  error = '';
  done = '';
  constructor(private readonly http: HttpClient, private readonly cdr: ChangeDetectorRef, private readonly zone: NgZone) {}
  async ngOnInit(): Promise<void> { await this.load(); }
  private async run<T>(fn: () => Promise<T>): Promise<T | undefined> {
    this.busy = true; this.error = '';
    try { return await fn(); } catch (e: any) {
      let msg = e?.error?.error;
      if (e?.error instanceof Blob) { try { msg = JSON.parse(await e.error.text()).error; } catch { /* keep */ } }
      this.error = msg || 'Something went wrong'; return undefined;
    } finally { this.busy = false; this.zone.run(() => this.cdr.detectChanges()); }
  }
  async load(): Promise<void> {
    await this.run(async () => {
      this.data = await firstValueFrom(this.http.get('/api/golive/check'));
      this.liveSet = {};
      if (this.data.live !== 'all') for (const id of this.data.live) this.liveSet[id] = true;
    });
  }
  pick(k: 'opening_stock' | 'open_cases'): void { this.tab = k; this.result = null; this.file = null; this.done = ''; }
  async saveLive(): Promise<void> {
    const ids = Object.entries(this.liveSet).filter(([, v]) => v).map(([k]) => Number(k));
    const r: any = await this.run(() => firstValueFrom(this.http.put('/api/golive/live-circles', { circle_ids: ids })));
    if (r) { this.done = ids.length ? `${ids.length} circle(s) live` : 'All circles live'; await this.load(); }
  }
  async downloadTemplate(): Promise<void> {
    await this.run(async () => {
      const blob = await firstValueFrom(this.http.get(`/api/golive/${this.tab}/template`, { responseType: 'blob' }));
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${this.tab}_template.xlsx`; a.click(); URL.revokeObjectURL(a.href);
    });
  }
  private async send(save: boolean): Promise<void> {
    if (!this.file) return;
    const f = this.file;
    this.result = await this.run(() => firstValueFrom(this.http.post(`/api/golive/${this.tab}?filename=${encodeURIComponent(f.name)}${save ? '&mode=save' : ''}`, f,
      { headers: { 'content-type': 'application/octet-stream' } })));
  }
  async chooseFile(ev: Event): Promise<void> { this.file = (ev.target as HTMLInputElement).files?.[0] || null; this.done = ''; await this.send(false); }
  async save(): Promise<void> { await this.send(true); if (this.result?.saved) this.done = `${this.result.saved} row(s) saved`; }
}
