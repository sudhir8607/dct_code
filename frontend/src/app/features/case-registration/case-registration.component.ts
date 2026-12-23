import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ChangeDetectorRef, Component, NgZone, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';

type Tab = 'call' | 'drafts' | 'exceptional';

/** A checklist field: [key, label, master list (Reference Values domain)?] – Call Center Checklist V1 */
type Q = [string, string, string?];

/**
 * Phase 3 – Case Registration (Call Centre).
 * Follows the Case Flow chart: verify asset / site → warranty → phone fix → Draft / Online Support / Register.
 */
@Component({
  selector: 'engage-case-registration',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './case-registration.component.html',
  styleUrl: './case-registration.component.css',
})
export class CaseRegistrationComponent implements OnInit {
  tab: Tab = 'call';
  opts: any = { callTypes: [], checklistChoices: {}, accounts: [], circles: [], products: [] };

  choices(domain?: string): string[] {
    return domain ? this.opts.checklistChoices?.[domain] || [] : [];
  }
  busy = false;
  error = '';
  done = '';

  // Step 1 – find the product / site
  q = '';
  found: { assets: any[]; sites: any[] } | null = null;
  asset: any = null;
  site: any = null;
  noSticker = false;
  reportedSerial = '';
  showAssetForm = false;
  showSiteForm = false;
  newAsset: any = {};
  newSite: any = {};

  // Step 2 – call details
  callType = 'FAULT';
  caller = { name: '', mobile: '' };
  remarks = '';
  checklist: Record<string, string> = {};
  readonly sections: { title: string; qs: Q[] }[] = [
    { title: '2A. Product configuration', qs: [
      ['smr_type', 'SMR type', 'CHK_SMR_TYPE'],
      ['system_type', 'System type', 'CHK_SYSTEM_TYPE'],
      ['installed_capacity_a', 'Installed capacity (A)'], ['ultimate_capacity_a', 'Ultimate capacity (A)'],
      ['controller_sw_version', 'Controller S/W version'],
    ] },
    { title: '2B. DG conditions', qs: [
      ['dg_rating_kva', 'Rating (KVA)'], ['dg_voltage_v', 'DG voltage (V)'],
      ['dg_neutral_earthed', 'DG neutral earthed', 'CHK_OK_NOTOK'], ['dg_frequency_hz', 'DG frequency (Hz)'],
      ['dg_ne_voltage_no_load', 'N-E voltage, no load (V)'], ['dg_ne_voltage_on_load', 'N-E voltage, on load (V)'],
    ] },
    { title: '2C. EB conditions (DG MCCB OFF)', qs: [
      ['eb_ne_voltage_no_load', 'N-E voltage, no load (V)'], ['eb_ne_voltage_on_load', 'N-E voltage, on load (V)'],
      ['eb_rn_no_load', 'RN, no load (V)'], ['eb_yn_no_load', 'YN, no load (V)'], ['eb_bn_no_load', 'BN, no load (V)'],
      ['eb_rn_on_load', 'RN, on load (V)'], ['eb_yn_on_load', 'YN, on load (V)'], ['eb_bn_on_load', 'BN, on load (V)'],
    ] },
    { title: '2D. Other site conditions', qs: [
      ['battery_capacity_ah', 'Battery capacity (AH)'], ['battery_count', 'Number of batteries'],
      ['lpu_class_b_available', 'LPU box with Class B element', 'CHK_YES_NO'],
      ['ltp_fuse_count', 'Fuses / MCCB in LT panel'], ['fuse_condition', 'Condition of fuses / MCCB', 'CHK_CONDITION'],
      ['class_b_earth_ok', 'Proper earth of Class B', 'CHK_YES_NO_NA'], ['class_c_connections_ok', 'Class C connections as per standard', 'CHK_YES_NO'],
    ] },
  ];
  openSection: string | null = null;

  // Drafts / exceptional
  drafts: any[] = [];
  exceptional: any[] = [];
  confirming: any = null;
  confirmQ = '';
  confirmAssets: any[] = [];
  history: any[] | null = null;

  constructor(private readonly http: HttpClient, public readonly auth: AuthService, private readonly cdr: ChangeDetectorRef, private readonly zone: NgZone) {}

  get canCall(): boolean { return this.auth.can('cases', 'create'); }
  get canDrafts(): boolean { return this.auth.can('pre_registration_cases', 'view'); }
  get canExceptional(): boolean { return this.auth.can('cases', 'edit'); }

  async ngOnInit(): Promise<void> {
    this.tab = this.canCall ? 'call' : this.canDrafts ? 'drafts' : 'exceptional';
    if (this.canCall) this.opts = await this.get('/api/call-centre/options').catch(() => this.opts);
    await this.loadTab();
  }

  /**
   * Server replies can resume outside Angular's zone; buttons drawn there would then not refresh the screen when clicked.
   * So every reply is brought back into the zone before the screen is redrawn.
   */
  private inZone<T>(p: Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => p.then((v) => this.zone.run(() => resolve(v)), (e) => this.zone.run(() => reject(e))));
  }
  private async get(url: string): Promise<any> { return this.inZone(firstValueFrom(this.http.get(url))); }
  private async post(url: string, body: any): Promise<any> { return this.inZone(firstValueFrom(this.http.post(url, body))); }

  private async run<T>(fn: () => Promise<T>): Promise<T | undefined> {
    this.busy = true;
    this.error = '';
    try {
      return await fn();
    } catch (err: any) {
      this.error = err?.error?.error || 'Something went wrong';
      return undefined;
    } finally {
      this.busy = false;
      this.zone.run(() => this.cdr.detectChanges());
    }
  }

  async setTab(t: Tab): Promise<void> {
    this.tab = t;
    this.error = '';
    this.done = '';
    await this.loadTab();
  }

  async loadTab(): Promise<void> {
    if (this.tab === 'drafts') await this.run(async () => (this.drafts = await this.get('/api/call-centre/drafts')));
    if (this.tab === 'exceptional') await this.run(async () => (this.exceptional = await this.get('/api/call-centre/exceptional')));
  }

  // ---------- Step 1: find
  async search(): Promise<void> {
    this.done = '';
    await this.run(async () => {
      this.found = await this.get(`/api/call-centre/lookup?q=${encodeURIComponent(this.q)}`);
    });
  }

  pickAsset(a: any): void {
    this.asset = a;
    this.site = a.site_id ? { id: a.site_id, site_code: a.site_code, site_name: a.site_name, account_name: a.account_name, circle_name: a.circle_name } : null;
    this.noSticker = false;
    this.checklist['product_serial_no'] = a.serial_no;
    this.checklist['product_part_code'] = a.part_code || '';
    this.checklist['customer_name'] = a.account_name || '';
    this.checklist['site_ref'] = a.site_code ? `${a.site_code} / ${a.site_name}` : '';
    this.checklist['circle_state'] = a.circle_name || '';
  }

  pickSite(s: any): void {
    this.site = s;
    this.asset = null;
    this.checklist['customer_name'] = s.account_name || '';
    this.checklist['site_ref'] = `${s.site_code} / ${s.site_name}`;
    this.checklist['circle_state'] = s.circle_name || '';
  }

  clearPick(): void {
    this.asset = null;
    this.site = null;
    this.noSticker = false;
    this.reportedSerial = '';
  }

  async saveAsset(): Promise<void> {
    const a = await this.run(() => this.post('/api/call-centre/assets', { ...this.newAsset, site_id: this.site?.id || null }));
    if (a) {
      this.pickAsset(a);
      this.showAssetForm = false;
      this.newAsset = {};
      this.done = `Asset ${a.serial_no} created (${a.warranty_status}).`;
    }
  }

  async saveSite(): Promise<void> {
    const s = await this.run(() => this.post('/api/call-centre/sites', this.newSite));
    if (s) {
      this.pickSite(s);
      this.showSiteForm = false;
      this.newSite = {};
      this.done = `Site ${s.site_code} created.`;
    }
  }

  // ---------- Step 2: what will happen (Case Flow chart)
  private decisionKey = '';
  private decisionCache: { type: string; note: string; cmFault: boolean } | null = null;

  /** Same object while inputs are unchanged, so the screen stays stable */
  get decision(): { type: string; note: string; cmFault: boolean } | null {
    const key = `${this.asset?.id}|${this.site?.id}|${this.noSticker}|${this.callType}|${this.opts.callTypes.length}`;
    if (key !== this.decisionKey) {
      this.decisionKey = key;
      this.decisionCache = this.computeDecision();
    }
    return this.decisionCache;
  }

  private computeDecision(): { type: string; note: string; cmFault: boolean } | null {
    if (!this.asset && !(this.site && this.noSticker)) return null;
    if (!this.asset) return { type: 'Exceptional', note: 'No verified asset: the case is parked with the SCH to confirm the asset.', cmFault: false };
    if (this.callType !== 'FAULT') {
      const t = this.opts.callTypes.find((c: any) => c.code === this.callType)?.label || this.callType;
      return { type: t, note: 'Logged directly and assigned to the SCH of the circle.', cmFault: false };
    }
    if (this.asset.warranty_status === 'Under Warranty') {
      return { type: 'Corrective Maintenance', note: 'Under warranty / AMC. Try to fix it on the phone first.', cmFault: true };
    }
    return { type: 'Paid Repair', note: `${this.asset.warranty_status}: the case goes to the SCH for a quotation.`, cmFault: false };
  }

  async submit(outcome: 'ONLINE_SUPPORT' | 'DRAFT' | 'REGISTER'): Promise<void> {
    this.done = '';
    const res = await this.run(() =>
      this.post('/api/call-centre/calls', {
        call_type: this.callType,
        outcome,
        asset_id: this.asset?.id || null,
        site_id: this.site?.id || null,
        reported_serial_no: this.noSticker ? this.reportedSerial : null,
        caller_name: this.caller.name,
        caller_mobile: this.caller.mobile,
        remarks: this.remarks,
        checklist: { ...this.checklist, contact_name: this.checklist['contact_name'] || this.caller.name, contact_mobile: this.checklist['contact_mobile'] || this.caller.mobile },
      })
    );
    if (res) {
      this.done = res.message;
      this.clearPick();
      this.found = null;
      this.q = '';
      this.caller = { name: '', mobile: '' };
      this.remarks = '';
      this.checklist = {};
      this.callType = 'FAULT';
    }
  }

  // ---------- Drafts
  async decide(d: any, decision: 'ACCEPT' | 'IGNORE'): Promise<void> {
    const remarks = prompt(decision === 'ACCEPT' ? 'Remarks for accepting (optional)' : 'Why is this draft ignored?') ?? null;
    if (remarks === null) return;
    const res = await this.run(() => this.post(`/api/call-centre/drafts/${d.id}/decision`, { decision, remarks }));
    if (res) {
      this.done = decision === 'ACCEPT' ? `Draft accepted. Case ${res.case.case_number} logged and sent to the SCH.` : 'Draft ignored. No case was logged.';
      await this.loadTab();
    }
  }

  // ---------- Exceptional
  startConfirm(c: any): void {
    this.confirming = c;
    this.confirmQ = c.reported_serial_no || '';
    this.confirmAssets = [];
  }

  async searchConfirm(): Promise<void> {
    await this.run(async () => (this.confirmAssets = (await this.get(`/api/call-centre/lookup?q=${encodeURIComponent(this.confirmQ)}`)).assets));
  }

  async confirm(a: any): Promise<void> {
    const res = await this.run(() => this.post(`/api/call-centre/cases/${this.confirming.id}/confirm-asset`, { asset_id: a.id, remarks: `Asset ${a.serial_no} verified` }));
    if (res) {
      this.done = `${this.confirming.case_number} is now ${res.case_type} (${res.stage}).`;
      this.confirming = null;
      await this.loadTab();
    }
  }

  async showHistory(caseId: number): Promise<void> {
    await this.run(async () => (this.history = await this.get(`/api/call-centre/cases/${caseId}/history`)));
  }
}
