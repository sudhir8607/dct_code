import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ChangeDetectorRef, Component, NgZone, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { LovService } from '../../core/services/lov.service';

type Box = 'mine' | 'all' | 'approved' | 'rejected';

/** Phase 11 – Expense Management */
@Component({
  selector: 'engage-expenses',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './expenses.component.html',
  styleUrl: '../approvals/approvals.component.css',
})
export class ExpensesComponent implements OnInit {
  box: Box = 'mine';
  opts: any = { me: null, rule: null, gl: [], isFinance: false, seesAll: false };
  rows: any[] = [];
  detail: any = null;
  form: any = null;
  line: any = {};
  visit: any = {};
  justification = '';
  fin: any = {};
  busy = false;
  error = '';
  done = '';

  constructor(
    private readonly http: HttpClient,
    public readonly auth: AuthService,
    public readonly lov: LovService,
    private readonly cdr: ChangeDetectorRef,
    private readonly zone: NgZone
  ) {}

  async ngOnInit(): Promise<void> {
    await this.lov.ensureLoaded();
    await this.run(async () => (this.opts = await this.get('/api/expenses/options')));
    await this.load();
  }

  private inZone<T>(p: Promise<T>): Promise<T> {
    return new Promise<T>((res, rej) => p.then((v) => this.zone.run(() => res(v)), (e) => this.zone.run(() => rej(e))));
  }
  private get(url: string): Promise<any> { return this.inZone(firstValueFrom(this.http.get(url))); }
  private post(url: string, body: any): Promise<any> { return this.inZone(firstValueFrom(this.http.post(url, body))); }
  private put(url: string, body: any): Promise<any> { return this.inZone(firstValueFrom(this.http.put(url, body))); }
  private async run<T>(fn: () => Promise<T>): Promise<T | undefined> {
    this.busy = true;
    this.error = '';
    try { return await fn(); } catch (e: any) { this.error = e?.error?.error || 'Something went wrong'; return undefined; }
    finally { this.busy = false; this.zone.run(() => this.cdr.detectChanges()); }
  }
  private say(m: string) { this.done = m; this.zone.run(() => this.cdr.detectChanges()); }
  today(): string { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }

  types(purpose: string): any[] { return purpose ? this.lov.children('EXPENSE_TYPE', purpose) : []; }
  heads(): any[] {
    const allowed: Record<string, string[]> = {
      CASE: ['TOUR_FARE', 'LODGING', 'BOARDING', 'LOCAL_CONVEYANCE', 'OTHER'],
      OFFICIAL: ['MOBILE', 'COURIER', 'OTHER', 'LOCAL_CONVEYANCE'],
      TRAINING: ['TOUR_FARE', 'LODGING', 'BOARDING', 'LOCAL_CONVEYANCE', 'OTHER'],
    };
    return this.lov.items('EXPENSE_HEAD').filter((h) => allowed[this.detail?.purpose_code]?.includes(h.code));
  }
  get needsMode(): boolean { return ['TOUR_FARE', 'LOCAL_CONVEYANCE'].includes(this.line.head_code); }
  get needsKm(): boolean { return this.needsMode && ['OWN_TWO_WHEELER', 'OWN_CAR'].includes(this.line.travel_mode); }
  get needsCity(): boolean { return ['LODGING', 'BOARDING'].includes(this.line.head_code); }

  async setBox(b: Box): Promise<void> { this.box = b; this.detail = null; this.form = null; this.done = ''; await this.load(); }
  async load(): Promise<void> { await this.run(async () => (this.rows = await this.get(`/api/expenses?box=${this.box}`))); }

  newExpense(): void {
    this.detail = null;
    this.form = { purpose_code: 'CASE', type_code: 'TOUR', document_date: this.today() };
  }
  editHeader(): void {
    const d = this.detail;
    this.form = { id: d.id, purpose_code: d.purpose_code, type_code: d.type_code, document_date: d.document_date, travel_start_at: d.travel_start_at?.replace(' ', 'T').slice(0, 16),
      travel_end_at: d.travel_end_at?.replace(' ', 'T').slice(0, 16), purpose: d.purpose, remarks: d.remarks };
  }
  async saveHeader(): Promise<void> {
    const body = { ...this.form, travel_start_at: this.form.travel_start_at?.replace('T', ' ') || null, travel_end_at: this.form.travel_end_at?.replace('T', ' ') || null };
    const r: any = await this.run(() => (this.form.id ? this.put(`/api/expenses/${this.form.id}`, body) : this.post('/api/expenses', body)));
    if (r) { const id = this.form.id || r.id; this.form = null; this.say(r.expense_number ? `Expense ${r.expense_number} created – now add the details` : 'Saved'); await this.open({ id }); await this.load(); }
  }

  async open(e: any): Promise<void> {
    await this.run(async () => {
      this.detail = await this.get(`/api/expenses/${e.id}`);
      this.line = { head_code: this.heads()[0]?.code || '', expense_date: this.today() };
      this.visit = { visit_date: this.today() };
      this.justification = '';
      this.fin = { amount_to_disburse: this.detail.amount_to_disburse, remarks: this.detail.finance_remarks || '', gl: Object.fromEntries(this.detail.lines.map((l: any) => [l.id, l.gl_code_id])) };
    });
  }
  async addLine(): Promise<void> {
    const r: any = await this.run(() => this.post(`/api/expenses/${this.detail.id}/lines`, this.line));
    if (r) { this.say(r.over_limit ? `Added – over the policy limit (${r.note})` : 'Added'); await this.open(this.detail); }
  }
  async removeLine(l: any): Promise<void> {
    if (await this.run(() => this.post(`/api/expenses/${this.detail.id}/lines`, { remove: l.id }))) await this.open(this.detail);
  }
  async addVisit(): Promise<void> {
    if (await this.run(() => this.post(`/api/expenses/${this.detail.id}/visits`, this.visit))) { this.say('Visit added'); await this.open(this.detail); }
  }
  async removeVisit(v: any): Promise<void> {
    if (await this.run(() => this.post(`/api/expenses/${this.detail.id}/visits`, { remove: v.id }))) await this.open(this.detail);
  }
  async upload(ev: Event): Promise<void> {
    const f = (ev.target as HTMLInputElement).files?.[0];
    if (!f) return;
    const r = await this.run(() => this.inZone(firstValueFrom(this.http.post(`/api/expenses/${this.detail.id}/attachments`, f, { headers: { 'content-type': f.type, 'x-file-name': f.name } }))));
    if (r) { this.say('Attached'); await this.open(this.detail); }
  }
  async openFile(f: any): Promise<void> {
    const blob: any = await this.run(() => this.inZone(firstValueFrom(this.http.get(`/api/expenses/attachments/${f.id}`, { responseType: 'blob' }))));
    if (blob) window.open(URL.createObjectURL(blob), '_blank');
  }
  async submit(): Promise<void> {
    const r = await this.run(() => this.post(`/api/expenses/${this.detail.id}/submit`, { justification: this.justification }));
    if (r) { this.say('Submitted for approval'); await this.open(this.detail); await this.load(); }
  }
  async financeSave(): Promise<void> {
    const lines = Object.entries(this.fin.gl).map(([id, gl]) => ({ id: Number(id), gl_code_id: Number(gl) }));
    const r = await this.run(() => this.post(`/api/expenses/${this.detail.id}/finance`, { amount_to_disburse: this.fin.amount_to_disburse, remarks: this.fin.remarks, lines }));
    if (r) { this.say('Saved – now approve it in My Approvals'); await this.open(this.detail); }
  }
}
