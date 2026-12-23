import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ChangeDetectorRef, Component, NgZone, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { LovService } from '../../core/services/lov.service';

type Tab = 'jobs' | 'customer' | 'store' | 'scrap' | 'bom';

/** Phase 10 – Faulty stock and Repair Centre (NRC) */
@Component({
  selector: 'engage-repair',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './repair.component.html',
  styleUrl: '../approvals/approvals.component.css',
})
export class RepairComponent implements OnInit {
  tab: Tab = 'jobs';
  view: 'pending' | 'repaired' = 'pending';
  rows: any[] = [];
  detail: any = null;
  fix: any = {};
  qc: any = {};
  fixCorr: any = {};
  pick: Record<number, boolean> = {};
  cin: any = null;
  cout: any = null;
  store: any = { serials: [], counted: [] };
  so: Record<number, boolean> = {};
  scrap: any = { serials: [], counted: [] };
  batches: any[] = [];
  bomCode = '';
  bom: any = null;
  bomForm: any = { board_position: 'PFC', qty: 1 };
  ber: any = null;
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

  get isStore(): boolean { const m = this.auth.me(); return !!m?.isAdmin || m?.profileName === 'Main Store (Inventory)'; }
  get isNrc(): boolean { const m = this.auth.me(); return !!m?.isAdmin || m?.profileName === 'Repair Centre (NRC)'; }
  get faults(): any[] { return [...this.lov.items('REPAIR_FAULT_SMR').map((f) => ({ ...f, group: 'SMR / Charger' })), ...this.lov.items('REPAIR_FAULT_PCA').map((f) => ({ ...f, group: 'PCA' }))]; }
  get subFaults(): any[] { return this.fix.fault_found ? this.lov.children('REPAIR_SUB_FAULT', this.fix.fault_found) : []; }
  get picked(): number[] { return Object.keys(this.pick).filter((k) => this.pick[+k]).map(Number); }
  get soPicked(): any[] { return this.store.serials.filter((s: any) => this.so[s.id]); }

  async ngOnInit(): Promise<void> {
    await this.lov.ensureLoaded();
    if (!this.isNrc) this.tab = 'store';
    await this.load();
  }

  private inZone<T>(p: Promise<T>): Promise<T> {
    return new Promise<T>((res, rej) => p.then((v) => this.zone.run(() => res(v)), (e) => this.zone.run(() => rej(e))));
  }
  private get(url: string): Promise<any> { return this.inZone(firstValueFrom(this.http.get(url))); }
  private post(url: string, body: any): Promise<any> { return this.inZone(firstValueFrom(this.http.post(url, body))); }
  private async run<T>(fn: () => Promise<T>): Promise<T | undefined> {
    this.busy = true;
    this.error = '';
    try { return await fn(); } catch (e: any) { this.error = e?.error?.error || 'Something went wrong'; return undefined; }
    finally { this.busy = false; this.zone.run(() => this.cdr.detectChanges()); }
  }
  private say(m: string) { this.done = m; this.zone.run(() => this.cdr.detectChanges()); }
  today(): string { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }

  async setTab(t: Tab): Promise<void> {
    this.tab = t; this.detail = null; this.cin = null; this.cout = null; this.ber = null; this.done = '';
    await this.load();
  }

  async load(): Promise<void> {
    await this.run(async () => {
      switch (this.tab) {
        case 'jobs': this.rows = await this.get(`/api/repair/jobs?view=${this.view}`); this.pick = {}; break;
        case 'customer': this.rows = await this.get('/api/repair/customer-items'); break;
        case 'store': this.store = await this.get('/api/repair/store-faulty'); this.so = {}; break;
        case 'scrap': this.scrap = await this.get('/api/repair/scrap'); this.batches = await this.get('/api/repair/scrap/batches'); break;
        case 'bom': if (this.bomCode) this.bom = await this.get(`/api/repair/bom?part_code=${encodeURIComponent(this.bomCode)}`); break;
      }
    });
  }

  // ---- repair jobs
  async open(j: any): Promise<void> {
    await this.run(async () => {
      this.detail = await this.get(`/api/repair/jobs/${j.id}`);
      this.fix = { repair_date: this.today(), result: 'OK', parts: [{ part_code: '', board_position: '', qty: 1 }], repair_engineer_user_id: this.detail.assigned_user_id || '' };
      this.qc = { heat_run: 'PASS', final_status: 'OK' };
      this.fixCorr = {};
    });
  }
  addPart(): void { this.fix.parts.push({ part_code: '', board_position: '', qty: 1 }); }
  async assign(uid: any): Promise<void> {
    if (!uid) return;
    const r = await this.run(() => this.post(`/api/repair/jobs/${this.detail.id}/assign`, { user_id: Number(uid) }));
    if (r) { this.say('Assigned'); await this.open(this.detail); }
  }
  async saveRepair(): Promise<void> {
    const r: any = await this.run(() => this.post(`/api/repair/jobs/${this.detail.id}/repair`, this.fix));
    if (r) { this.say(`Saved – ${r.status}`); await this.open(this.detail); await this.load(); }
  }
  async saveQc(): Promise<void> {
    const r: any = await this.run(() => this.post(`/api/repair/jobs/${this.detail.id}/qc`, this.qc));
    if (r) { this.say(r.final_status ? `QC passed – ${r.final_status}` : 'QC failed – sent back for re-work'); await this.open(this.detail); await this.load(); }
  }
  async correct(): Promise<void> {
    const r = await this.run(() => this.post(`/api/repair/jobs/${this.detail.id}/correct`, this.fixCorr));
    if (r) { this.say('Status corrected'); await this.open(this.detail); }
  }
  async sendBack(): Promise<void> {
    const r: any = await this.run(() => this.post('/api/repair/send-back', { job_ids: this.picked }));
    if (r) { this.say(`Sent to Main Store on ${r.transfer_number} (challan ${r.challan_number}). Stock arrives when Main Store confirms.`); await this.load(); }
  }

  // ---- customer material
  newCustomerIn(): void {
    this.cin = { challan_date: this.today(), warranty_status: '' };
  }
  async saveCustomerIn(): Promise<void> {
    const r: any = await this.run(() => this.post('/api/repair/customer-items', this.cin));
    if (r) { this.cin = null; this.say(`Received as ${r.item_number}${r.job ? ' – repair job created' : ''}`); await this.load(); }
  }
  async saveCustomerOut(): Promise<void> {
    const r = await this.run(() => this.post(`/api/repair/customer-items/${this.cout.id}/out`, this.cout));
    if (r) { this.cout = null; this.say('Dispatched back to the customer'); await this.load(); }
  }

  // ---- Main Store
  async serviceOrder(): Promise<void> {
    const groups: Record<string, string[]> = {};
    for (const s of this.soPicked) (groups[s.part_code] ||= []).push(s.serial_no);
    const lines = Object.entries(groups).map(([part_code, serials]) => ({ part_code, qty: serials.length, serials }));
    const r: any = await this.run(() => this.post('/api/repair/service-orders', { lines }));
    if (r) { this.say(`Service order ${r.transfer_number} sent to NRC (challan ${r.challan_number})`); await this.load(); }
  }
  async saveBer(): Promise<void> {
    const r = await this.run(() => this.post('/api/repair/ber-reissue', this.ber));
    if (r) { this.ber = null; this.say('Sent for management approval (HOD → Finance). After approval the item becomes Faulty and can go to NRC again.'); }
  }

  // ---- scrap
  async raiseScrap(): Promise<void> {
    const r: any = await this.run(() => this.post('/api/repair/scrap/batches', { remarks: 'Yearly scrapping' }));
    if (r) { this.say(`Scrap batch raised: ${r.items} items, value ₹${r.total_value}. Waiting for HOD → Finance.`); await this.load(); }
  }

  // ---- BOM
  async saveBom(remove = false, line?: any): Promise<void> {
    const body = line ? { part_code: this.bomCode, component_part_code: line.part_code, board_position: line.board_position, remove } : { ...this.bomForm, part_code: this.bomCode, remove };
    const r = await this.run(() => this.post('/api/repair/bom', body));
    if (r) { this.say(remove ? 'Removed' : 'Saved'); await this.load(); }
  }
}
