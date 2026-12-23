import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ChangeDetectorRef, Component, NgZone, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { LovService } from '../../core/services/lov.service';

type Tab = 'contracts' | 'due' | 'bills';

/** Phase 8 – Preventive Maintenance: contract from customer PO → PM schedule → PM cases → billing schedule */
@Component({
  selector: 'engage-pm',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './pm.component.html',
  styleUrl: '../approvals/approvals.component.css',
})
export class PmComponent implements OnInit {
  tab: Tab = 'contracts';
  rows: any[] = [];
  accounts: any[] = [];
  sites: any[] = [];
  contract: any = null;
  form: any = null;
  inv: Record<number, any> = {};
  days = 30;
  billStatus = '';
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

  get canManage(): boolean { return this.auth.can('pm_contracts', 'create') || this.auth.can('pm_contracts', 'edit'); }
  get canSee(): boolean { return this.canManage || this.auth.can('pm_contracts', 'view'); }
  get canOpenCase(): boolean { return this.auth.can('pm_schedule', 'edit'); }
  get canBill(): boolean { return this.auth.can('pm_billing', 'edit'); }

  async ngOnInit(): Promise<void> {
    this.tab = this.canSee ? 'contracts' : this.canOpenCase ? 'due' : 'bills';
    await this.load();
  }

  private inZone<T>(p: Promise<T>): Promise<T> {
    return new Promise<T>((res, rej) => p.then((v) => this.zone.run(() => res(v)), (e) => this.zone.run(() => rej(e))));
  }
  private get(url: string): Promise<any> { return this.inZone(firstValueFrom(this.http.get(url))); }
  private send(method: 'post' | 'put', url: string, body: any): Promise<any> {
    return this.inZone(firstValueFrom(method === 'post' ? this.http.post(url, body) : this.http.put(url, body)));
  }
  private async run<T>(fn: () => Promise<T>): Promise<T | undefined> {
    this.busy = true;
    this.error = '';
    try {
      return await fn();
    } catch (e: any) {
      this.error = e?.error?.error || 'Something went wrong';
      return undefined;
    } finally {
      this.busy = false;
      this.zone.run(() => this.cdr.detectChanges());
    }
  }
  private say(m: string) { this.done = m; this.zone.run(() => this.cdr.detectChanges()); }

  async setTab(t: Tab): Promise<void> {
    this.tab = t; this.contract = null; this.form = null; this.done = '';
    await this.load();
  }
  async load(): Promise<void> {
    await this.run(async () => {
      if (this.tab === 'contracts') this.rows = await this.get('/api/pm/contracts');
      if (this.tab === 'due') this.rows = await this.get(`/api/pm/due?days=${this.days}`);
      if (this.tab === 'bills') this.rows = await this.get(`/api/pm/bills${this.billStatus ? '?status=' + encodeURIComponent(this.billStatus) : ''}`);
    });
  }

  // ---------------------------------------------------------------- contracts
  async newContract(): Promise<void> {
    this.contract = null; this.done = '';
    if (!this.accounts.length) {
      const o = await this.run(() => this.get('/api/pm/options'));
      this.accounts = o?.accounts || [];
    }
    this.form = { account_id: '', po_number: '', po_date: '', start_date: '', end_date: '', pm_per_year: 2, bills_per_year: 4, contract_value: '', remarks: '', site_ids: [] };
    this.sites = [];
  }
  async editContract(c: any): Promise<void> {
    await this.newContract();
    this.form = { id: c.id, account_id: c.account_id, po_number: c.po_number, po_date: c.po_date, start_date: c.start_date, end_date: c.end_date,
      pm_per_year: c.pm_per_year, bills_per_year: c.bills_per_year, contract_value: c.contract_value, remarks: c.remarks || '', site_ids: c.sites.map((s: any) => s.id) };
    await this.loadSites();
  }
  async loadSites(): Promise<void> {
    if (!this.form?.account_id) { this.sites = []; return; }
    const r = await this.run(() => this.get(`/api/pm/options?account_id=${this.form.account_id}`));
    this.sites = r?.sites || [];
  }
  toggleSite(id: number): void {
    const i = this.form.site_ids.indexOf(id);
    if (i >= 0) this.form.site_ids.splice(i, 1); else this.form.site_ids.push(id);
  }
  async saveContract(): Promise<void> {
    const f = this.form;
    const r = await this.run(() => (f.id ? this.send('put', `/api/pm/contracts/${f.id}`, f) : this.send('post', '/api/pm/contracts', f)));
    if (!r) return;
    this.form = null;
    await this.load();
    await this.open({ id: r.id });
    this.say('Contract saved as draft. Check it and press Activate to make the PM and billing schedules.');
  }
  async open(c: any): Promise<void> {
    this.form = null;
    this.contract = await this.run(() => this.get(`/api/pm/contracts/${c.id}`));
  }
  isStatus(c: any, list: string, code: string): boolean { return c?.status === this.lov.label(list, code); }
  async activate(): Promise<void> {
    const r = await this.run(() => this.send('post', `/api/pm/contracts/${this.contract.id}/activate`, {}));
    if (!r) return;
    await this.open(this.contract);
    await this.load();
    this.say(`Active. ${r.visits} PM visits and ${r.bills} bills of ${r.bill_amount} planned.`);
  }
  async cancelContract(): Promise<void> {
    const reason = prompt('Why is the contract cancelled?');
    if (!reason) return;
    const r = await this.run(() => this.send('post', `/api/pm/contracts/${this.contract.id}/cancel`, { reason }));
    if (r) { await this.open(this.contract); await this.load(); this.say('Contract cancelled; planned visits and bills cancelled.'); }
  }

  // ---------------------------------------------------------------- due PM visits
  async openCase(p: any): Promise<void> {
    const r = await this.run(() => this.send('post', `/api/pm/schedule/${p.id}/open-case`, {}));
    if (!r) return;
    await this.load();
    this.say(`PM case ${r.case.case_number} opened${r.case.visit ? `, visit ${r.case.visit.appointment_number} created` : ''}. SCH told.`);
  }

  // ---------------------------------------------------------------- bills
  invFor(b: any) { return (this.inv[b.id] ??= { invoice_number: '', invoice_date: '' }); }
  async invoice(b: any): Promise<void> {
    const r = await this.run(() => this.send('post', `/api/pm/bills/${b.id}/invoice`, this.invFor(b)));
    if (r) { await this.load(); this.say(`Bill ${b.contract_number} #${b.bill_no} invoiced.`); }
  }
}
