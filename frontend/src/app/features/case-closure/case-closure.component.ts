import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ChangeDetectorRef, Component, NgZone, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { LovService } from '../../core/services/lov.service';

type Tab = 'documents' | 'invoice' | 'foc' | 'post';

/** Phase 6.5 – case closure: documents → invoice, FOC billing of parts, posting approved claims in SAP */
@Component({
  selector: 'engage-case-closure',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './case-closure.component.html',
  styleUrl: '../approvals/approvals.component.css',
})
export class CaseClosureComponent implements OnInit {
  tab: Tab = 'documents';
  rows: any[] = [];
  post: { visits: any[]; expenses: any[] } = { visits: [], expenses: [] };
  input: Record<string, any> = {};
  busy = false;
  error = '';
  done = '';

  readonly docStages = ['DOCUMENT_AWAITED_CUSTOMER', 'DOCUMENT_IN_TRANSIT', 'DOCUMENT_RECEIVED'];

  constructor(
    private readonly http: HttpClient,
    public readonly auth: AuthService,
    public readonly lov: LovService,
    private readonly cdr: ChangeDetectorRef,
    private readonly zone: NgZone
  ) {}

  /** Tabs this user may use */
  get tabs(): { key: Tab; label: string }[] {
    const t: { key: Tab; label: string }[] = [];
    if (this.auth.can('case_documents', 'view') || this.auth.can('service_appointments', 'edit')) t.push({ key: 'documents', label: 'Documents (SCH)' });
    if (this.auth.can('case_invoicing', 'view')) t.push({ key: 'invoice', label: 'To invoice' });
    if (this.auth.can('foc_billing', 'view')) t.push({ key: 'foc', label: 'FOC billing' });
    if (this.auth.can('claim_posting', 'view')) t.push({ key: 'post', label: 'Post claims in SAP' });
    return t;
  }

  async ngOnInit(): Promise<void> {
    this.tab = this.tabs[0]?.key || 'documents';
    await this.load();
  }

  private inZone<T>(p: Promise<T>): Promise<T> {
    return new Promise<T>((res, rej) => p.then((v) => this.zone.run(() => res(v)), (e) => this.zone.run(() => rej(e))));
  }
  private get(url: string): Promise<any> { return this.inZone(firstValueFrom(this.http.get(url))); }
  private postJson(url: string, body: any): Promise<any> { return this.inZone(firstValueFrom(this.http.post(url, body))); }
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

  async setTab(t: Tab): Promise<void> {
    this.tab = t;
    this.done = '';
    this.input = {};
    await this.load();
  }

  async load(): Promise<void> {
    await this.run(async () => {
      if (this.tab === 'documents') this.rows = await this.get('/api/closure/documents');
      if (this.tab === 'invoice') this.rows = await this.get('/api/closure/to-invoice');
      if (this.tab === 'foc') this.rows = await this.get('/api/closure/foc');
      if (this.tab === 'post') this.post = await this.get('/api/closure/to-post');
    });
  }

  in(key: string): any {
    return (this.input[key] ??= {});
  }

  private async send(url: string, body: any, msg: string): Promise<void> {
    const r = await this.run(() => this.postJson(url, body));
    if (r) {
      this.input = {};
      await this.load();
      this.done = msg;
      this.zone.run(() => this.cdr.detectChanges());
    }
  }

  setDoc(c: any): Promise<void> {
    const f = this.in('d' + c.id);
    if (!f.stage) {
      this.error = 'Choose the document stage';
      return Promise.resolve();
    }
    return this.send(`/api/closure/cases/${c.id}/document-stage`, f, `Case ${c.case_number}: ${this.lov.label('CASE_STAGE', f.stage)}.`);
  }
  invoice(c: any): Promise<void> {
    return this.send(`/api/closure/cases/${c.id}/invoice`, this.in('i' + c.id), `Case ${c.case_number} invoiced.`);
  }
  focBilled(c: any): Promise<void> {
    return this.send(`/api/closure/cases/${c.id}/foc-billed`, this.in('f' + c.id), `Case ${c.case_number}: FOC billed.`);
  }
  posted(kind: 'visit' | 'expense', r: any): Promise<void> {
    return this.send(`/api/closure/claims/${kind}/${r.id}/sap-posted`, this.in(kind + r.id), `${r.appointment_number || r.expense_number} posted in SAP.`);
  }
}
