import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ChangeDetectorRef, Component, NgZone, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';

/** Phase 12 – Vendor claims: WCC / annexure → SCH → Commercial (GRN) → Finance (TDS, hard copy) → SAP */
@Component({
  selector: 'engage-vendor-claims',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './vendor-claims.component.html',
  styleUrl: '../approvals/approvals.component.css',
})
export class VendorClaimsComponent implements OnInit {
  tab: 'ready' | 'invoices' = 'invoices';
  opts: any = { types: [], gl: [] };
  ready: any[] = [];
  pick: Record<number, any> = {};
  wcc: any = { wcc_type: '', po_number: '' };
  rows: any[] = [];
  detail: any = null;
  inv: any = {};
  grnForm: any = {};
  fin: any = {};
  sapNo = '';
  busy = false;
  error = '';
  done = '';

  constructor(
    private readonly http: HttpClient,
    public readonly auth: AuthService,
    private readonly cdr: ChangeDetectorRef,
    private readonly zone: NgZone
  ) {}

  get isVendor(): boolean { return this.auth.me()?.profileName === 'Vendor'; }
  get isCommercial(): boolean { const m = this.auth.me(); return !!m?.isAdmin || m?.profileName === 'Commercial'; }
  get isFinance(): boolean { const m = this.auth.me(); return !!m?.isAdmin || m?.profileName === 'Finance'; }
  get picked(): any[] { return this.ready.filter((r) => this.pick[r.id]?.on); }
  get pickedTotal(): number { return this.picked.reduce((s, r) => s + Number(this.pick[r.id].rate || 0) * Number(this.pick[r.id].quantity || 1), 0); }
  get canEdit(): boolean {
    const d = this.detail;
    return !!d && this.isVendor && (d.status === 'Draft' || String(d.status).startsWith('Rejected') || d.approval?.status === 'Sent Back');
  }
  step(s: string): boolean { return this.detail?.approval?.status === 'Pending' && this.detail?.approval?.current_stage === s; }

  async ngOnInit(): Promise<void> {
    await this.run(async () => (this.opts = await this.get('/api/vendor/options')));
    if (this.isVendor) this.tab = 'ready';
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

  async setTab(t: 'ready' | 'invoices'): Promise<void> { this.tab = t; this.detail = null; this.done = ''; await this.load(); }
  async load(): Promise<void> {
    await this.run(async () => {
      if (this.tab === 'ready') {
        this.ready = await this.get('/api/vendor/claimable');
        this.pick = Object.fromEntries(this.ready.map((r) => [r.id, { on: false, rate: '', quantity: 1 }]));
      } else this.rows = await this.get('/api/vendor/invoices');
    });
  }

  async makeWcc(): Promise<void> {
    const lines = this.picked.map((r) => ({ service_appointment_id: r.id, rate: Number(this.pick[r.id].rate), quantity: Number(this.pick[r.id].quantity || 1) }));
    const r: any = await this.run(() => this.post('/api/vendor/wcc', { ...this.wcc, lines }));
    if (r) {
      this.say(`WCC ${r.wcc_number} made (₹${r.total}). Now fill your invoice details and attach the scanned copy.`);
      this.tab = 'invoices';
      await this.load();
      await this.open({ id: r.invoice_id });
    }
  }

  async open(i: any): Promise<void> {
    await this.run(async () => {
      this.detail = await this.get(`/api/vendor/invoices/${i.id}`);
      const d = this.detail;
      this.inv = { vendor_invoice_number: d.vendor_invoice_number || '', vendor_invoice_date: d.vendor_invoice_date || this.today(), invoice_amount: d.invoice_amount,
        tax_amount: d.tax_amount || 0, po_number: d.po_number, po_date: d.po_date, remarks: d.remarks };
      this.grnForm = { service_entry_sheet_no: d.service_entry_sheet_no || '', migo_reference: d.migo_reference || '', service_entry_number: d.service_entry_number || '', grn_date: d.grn_date || this.today() };
      this.fin = { tds_amount: d.tds_amount ?? '', hard_copy_received: !!+d.hard_copy_received, gl_code_id: d.gl_code_id };
      this.sapNo = '';
    });
  }
  async saveInvoice(): Promise<void> {
    if (await this.run(() => this.put(`/api/vendor/invoices/${this.detail.id}`, this.inv))) { this.say('Invoice details saved'); await this.open(this.detail); }
  }
  async upload(ev: Event, kind: 'invoice' | 'tds'): Promise<void> {
    const f = (ev.target as HTMLInputElement).files?.[0];
    if (!f) return;
    const r = await this.run(() => this.inZone(firstValueFrom(this.http.post(`/api/vendor/invoices/${this.detail.id}/files/${kind}`, f, { headers: { 'content-type': f.type, 'x-file-name': f.name } }))));
    if (r) { this.say('Attached'); await this.open(this.detail); }
  }
  async openFile(f: any): Promise<void> {
    const blob: any = await this.run(() => this.inZone(firstValueFrom(this.http.get(`/api/vendor/attachments/${f.id}`, { responseType: 'blob' }))));
    if (blob) window.open(URL.createObjectURL(blob), '_blank');
  }
  async submit(): Promise<void> {
    if (await this.run(() => this.post(`/api/vendor/invoices/${this.detail.id}/submit`, {}))) { this.say('Submitted to the SCH'); await this.open(this.detail); await this.load(); }
  }
  async saveGrn(): Promise<void> {
    if (await this.run(() => this.post(`/api/vendor/invoices/${this.detail.id}/grn`, this.grnForm))) { this.say('GRN / service entry saved – approve it in My Approvals'); await this.open(this.detail); }
  }
  async saveFinance(): Promise<void> {
    if (await this.run(() => this.post(`/api/vendor/invoices/${this.detail.id}/finance`, this.fin))) { this.say('Saved'); await this.open(this.detail); }
  }
  async post_(): Promise<void> {
    if (await this.run(() => this.post(`/api/vendor/invoices/${this.detail.id}/post`, { sap_document_number: this.sapNo }))) { this.say('Posted in SAP'); await this.open(this.detail); await this.load(); }
  }
}
