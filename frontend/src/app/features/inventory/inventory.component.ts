import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ChangeDetectorRef, Component, NgZone, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { LovService } from '../../core/services/lov.service';

type Tab = 'stock' | 'requests' | 'transfers' | 'grn' | 'levels' | 'places' | 'moves' | 'pcr';

/** Phase 9 – Inventory: My Inventory (engineer) and Manage Inventories (stores) in one screen */
@Component({
  selector: 'engage-inventory',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './inventory.component.html',
  styleUrl: '../approvals/approvals.component.css',
})
export class InventoryComponent implements OnInit {
  tab: Tab = 'stock';
  places: any[] = [];
  allPlaces: any[] = [];
  placeId: any = '';
  stock: any = { stock: [], serials: [], incoming: [] };
  rows: any[] = [];
  box = 'mine';
  detail: any = null;
  form: any = null;
  send: Record<number, any> = {};
  recv: Record<number, number> = {};
  partFilter = '';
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

  get isStoreHead(): boolean { const m = this.auth.me(); return !!m?.isAdmin || m?.profileName === 'Main Store (Inventory)'; }
  get storePlaces(): any[] { return this.places.filter((p) => p.type_code !== 'ENGINEER'); }

  async ngOnInit(): Promise<void> {
    await this.run(async () => {
      this.places = await this.get('/api/inventory/places');
      if (this.isStoreHead) this.allPlaces = await this.get('/api/inventory/places/all');
    });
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

  /** Phase 10.1 return order: faulty stock goes Engineer → SCH → Main Store */
  canReturn(s: any): boolean {
    const p = this.places.find((x) => x.id === s.location_id || x.name === s.place_name);
    return s.stock_status === this.lov.label('STOCK_STATUS', 'FAULTY') && !!p && ['ENGINEER', 'SCH_STORE'].includes(p.type_code);
  }
  async returnFaulty(s: any): Promise<void> {
    const p = this.places.find((x) => x.id === s.location_id || x.name === s.place_name);
    const serials = this.stock.serials.filter((x: any) => x.part_code === s.part_code && x.place_name === s.place_name && x.stock_status === s.stock_status).map((x: any) => x.serial_no);
    if (!confirm(`Send ${+s.qty} faulty ${s.part_code} to the store above on a return order?`)) return;
    const r: any = await this.run(() => this.post('/api/repair/return-orders', { from_location_id: p.id, lines: [{ part_code: s.part_code, qty: +s.qty, serials }] }));
    if (r) { this.say(`Return order ${r.transfer_number} sent to ${r.to} (challan ${r.challan_number}). It moves when they confirm receipt.`); await this.load(); }
  }

  async setTab(t: Tab): Promise<void> {
    this.tab = t; this.detail = null; this.form = null; this.done = '';
    this.box = t === 'transfers' ? 'in' : t === 'requests' ? 'mine' : this.box;
    await this.load();
  }

  async load(): Promise<void> {
    const pl = this.placeId ? `location_id=${this.placeId}` : '';
    await this.run(async () => {
      switch (this.tab) {
        case 'stock': this.stock = await this.get(`/api/inventory/stock?${pl}`); break;
        case 'requests': this.rows = await this.get(`/api/inventory/requests?box=${this.box}`); break;
        case 'transfers': this.rows = await this.get(`/api/inventory/transfers?box=${this.box}`); break;
        case 'grn': this.rows = await this.get('/api/inventory/grns'); break;
        case 'levels': this.rows = this.placeId ? await this.get(`/api/inventory/levels?location_id=${this.placeId}`) : []; break;
        case 'places': this.allPlaces = await this.get('/api/inventory/places/all'); break;
        case 'moves': this.rows = await this.get(`/api/inventory/movements?${pl}${this.partFilter ? '&part_code=' + encodeURIComponent(this.partFilter) : ''}`); break;
        case 'pcr': this.rows = await this.get('/api/inventory/part-code-changes'); break;
      }
    });
  }

  // ---------------------------------------------------------------- receive
  sapFiles: any[] = [];
  sapKind = 'CHALLAN';
  async openTransfer(t: any): Promise<void> {
    this.detail = await this.run(() => this.get(`/api/inventory/transfers/${t.id}`));
    this.sapFiles = (await this.run(() => this.get(`/api/sap/transfers/${t.id}/files`))) || [];
    this.recv = {};
    for (const l of this.detail?.lines || []) this.recv[l.id] = +l.qty;
  }
  canReceive(t: any): boolean { return t?.status === this.lov.label('TRANSFER_STATUS', 'IN_TRANSIT') && this.places.some((p) => p.id === t.to_location_id); }
  async receive(): Promise<void> {
    const lines = Object.entries(this.recv).map(([id, q]) => ({ id: +id, received_qty: +q }));
    const r = await this.run(() => this.post(`/api/inventory/transfers/${this.detail.id}/receive`, { lines, remarks: this.detail.receive_note }));
    if (!r) return;
    this.detail = null;
    await this.load();
    this.say(`Receipt confirmed – ${r.status}. Stock is now in your place.`);
  }
  async openSapFile(f: any): Promise<void> {
    const blob = await this.inZone(firstValueFrom(this.http.get(`/api/sap/files/${f.id}`, { responseType: 'blob' })));
    window.open(URL.createObjectURL(blob), '_blank');
  }
  async attachSapFile(ev: Event): Promise<void> {
    const file = (ev.target as HTMLInputElement).files?.[0];
    if (!file || !this.detail) return;
    const r = await this.run(() => this.inZone(firstValueFrom(this.http.post(`/api/sap/transfers/${encodeURIComponent(this.detail.transfer_number)}/files?kind=${this.sapKind}`, file,
      { headers: { 'content-type': 'application/pdf', 'x-file-name': file.name } }))));
    if (r) { this.sapFiles = await this.get(`/api/sap/transfers/${this.detail.id}/files`); this.say('PDF attached'); }
    (ev.target as HTMLInputElement).value = '';
  }
  async challan(id: number): Promise<void> {
    const blob = await this.inZone(firstValueFrom(this.http.get(`/api/inventory/transfers/${id}/challan`, { responseType: 'blob' })));
    window.open(URL.createObjectURL(blob), '_blank');
  }

  // ---------------------------------------------------------------- requests
  newRequest(): void {
    this.detail = null;
    this.form = { kind: 'pr', location_id: this.places[0]?.id || '', is_urgent: false, needed_by: '', remarks: '', lines: [{ part_code: '', qty: 1 }] };
  }
  supplierName(id: any): string { return this.places.find((p) => +p.id === +id)?.supplier_name || '—'; }
  async saveRequest(): Promise<void> {
    const r = await this.run(() => this.post('/api/inventory/requests', this.form));
    if (!r) return;
    this.form = null; this.box = 'mine';
    await this.load();
    this.say(`Product request ${r.request_number} sent to ${r.supplier}.`);
  }
  async openRequest(r: any): Promise<void> {
    this.form = null;
    this.detail = await this.run(() => this.get(`/api/inventory/requests/${r.id}`));
    this.send = {};
    for (const l of this.detail?.lines || []) this.send[l.id] = { qty: Math.max(+l.requested_qty - +l.issued_qty, 0), serials: '' };
  }
  isSupplier(r: any): boolean { return this.places.some((p) => +p.id === +r?.source_location_id); }
  isRequester(r: any): boolean { return this.places.some((p) => +p.id === +r?.destination_location_id); }
  openStatus(r: any): boolean { return [this.lov.label('PR_STATUS', 'OPEN'), this.lov.label('PR_STATUS', 'PARTLY_SENT')].includes(r?.status); }
  async sendForRequest(): Promise<void> {
    const lines = Object.entries(this.send).filter(([, v]) => +v.qty > 0).map(([id, v]) => ({ request_line_id: +id, qty: +v.qty, serials: v.serials }));
    const r = await this.run(() => this.post('/api/inventory/transfers', { request_id: this.detail.id, lines, courier: this.detail.courier, tracking_number: this.detail.tracking }));
    if (!r) return;
    await this.openRequest(this.detail);
    await this.load();
    this.say(`Sent on ${r.transfer_number}, challan ${r.challan_number}. ${r.to} confirms when it arrives.`);
  }
  async rejectRequest(): Promise<void> {
    const reason = prompt('Why is the request rejected?');
    if (!reason) return;
    if (await this.run(() => this.post(`/api/inventory/requests/${this.detail.id}/reject`, { reason }))) { this.detail = null; await this.load(); this.say('Request rejected.'); }
  }
  async cancelRequest(): Promise<void> {
    if (await this.run(() => this.post(`/api/inventory/requests/${this.detail.id}/cancel`, {}))) { this.detail = null; await this.load(); this.say('Request cancelled.'); }
  }

  // ---------------------------------------------------------------- direct transfer / GRN / adjust / levels / places
  newTransfer(): void { this.form = { kind: 'pt', from_location_id: this.places[0]?.id || '', to_location_id: '', courier: '', tracking_number: '', lines: [{ part_code: '', qty: 1, serials: '' }] }; }
  async saveTransfer(): Promise<void> {
    const r = await this.run(() => this.post('/api/inventory/transfers', this.form));
    if (!r) return;
    this.form = null; this.box = 'out';
    await this.load();
    this.say(`Sent on ${r.transfer_number}, challan ${r.challan_number}.`);
  }
  newGrn(): void { this.form = { kind: 'grn', location_id: this.storePlaces[0]?.id || '', received_from: 'Plant', reference_document: '', request_id: '', remarks: '', lines: [{ part_code: '', qty: 1, serials: '' }] }; }
  async saveGrn(): Promise<void> {
    const r = await this.run(() => this.post('/api/inventory/grns', { ...this.form, request_id: this.form.request_id || null }));
    if (r) { this.form = null; await this.load(); this.say(`GRN ${r.grn_number} saved – stock added.`); }
  }
  newAdjust(): void { this.form = { kind: 'adj', location_id: this.placeId || '', part_code: '', qty: '', stock_status: 'OK', serials: '', reason: '', opening: true }; }
  async saveAdjust(): Promise<void> {
    const r = await this.run(() => this.post('/api/inventory/adjust', this.form));
    if (r) { this.form = null; await this.load(); this.say(`Saved. On hand now ${r.on_hand}.`); }
  }
  addLine(): void { this.form.lines.push({ part_code: '', qty: 1, serials: '' }); }
  async saveLevel(l: any): Promise<void> {
    const r = await this.run(() => this.post('/api/inventory/levels', { location_id: this.placeId, part_code: l.part_code, msl: l.msl, hsl: l.hsl, is_active: l.is_active === 0 ? 0 : 1 }));
    if (r) { await this.load(); this.say(`MSL / HSL saved for ${l.part_code}.`); }
  }
  newLevel(): void { this.rows = [...this.rows, { part_code: '', msl: 0, hsl: 1, isNew: true }]; }
  async runMsl(): Promise<void> {
    const r = await this.run(() => this.post('/api/inventory/msl/run', {}));
    if (r) this.say(`${r.requests} product request(s) raised for stock below MSL.`);
  }
  newPlace(): void { this.form = { kind: 'place', type_code: 'SCH_STORE', name: '', circle_id: '', owner_user_id: '', supplier_location_id: '', address: '' }; }
  editPlace(p: any): void { this.form = { kind: 'place', id: p.id, type_code: this.lov.items('STOCK_PLACE_TYPE').find((x: any) => x.label === p.location_type)?.code || '', name: p.name, circle_id: p.circle_id || '', owner_user_id: p.owner_user_id || '', supplier_location_id: p.supplier_location_id || '', address: p.address || '', sap_plant: p.sap_plant || '', sap_storage_location: p.sap_storage_location || '', is_active: p.is_active }; }
  async savePlace(): Promise<void> {
    const r = await this.run(() => this.post('/api/inventory/places', this.form));
    if (r) { this.form = null; await this.load(); this.places = await this.get('/api/inventory/places'); this.say('Stock place saved.'); }
  }
}
