import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ChangeDetectorRef, Component, NgZone, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { LovService } from '../../core/services/lov.service';

type Tab = 'jobs' | 'board' | 'review' | 'revisits' | 'claims';
interface PartLine { part_code: string; quantity: number; faulty_serial_no: string; fitted_serial_no: string }

/**
 * Phase 4 – Field Service: engineer jobs, SCH dispatch board, 2nd visit approvals.
 * Follows the Approval Hierarchy (SA rows, 2nd SA Approval) and the Stages_Status sheet.
 */
@Component({
  selector: 'engage-field-service',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './field-service.component.html',
  styleUrl: './field-service.component.css',
})
export class FieldServiceComponent implements OnInit {
  tab: Tab = 'jobs';
  busy = false;
  error = '';
  done = '';

  jobs: any[] = [];
  showDone = false;
  stock: any[] = [];
  exceptional: any[] = [];
  board: any[] = [];
  boardOpenOnly = true;
  engineers: any[] = [];
  revisits: any[] = [];

  visit: any = null; // opened visit
  claims: { visits: any[]; expenses: any[] } = { visits: [], expenses: [] };
  review: any = { claim: 'PAY', remarks: '' };
  toReview: any[] = [];
  claimForm: any = {};
  mode: '' | 'phone' | 'complete' | 'notdone' | 'fault' = '';
  form: any = {};
  parts: PartLine[] = [];
  photoId: number | null = null;
  photoName = '';
  assignTo: Record<number, any> = {};

  constructor(
    private readonly http: HttpClient,
    public readonly auth: AuthService,
    public readonly lov: LovService,
    private readonly cdr: ChangeDetectorRef,
    private readonly zone: NgZone
  ) {}

  get isSch(): boolean { return this.auth.can('service_appointments', 'edit'); }

  async ngOnInit(): Promise<void> {
    this.tab = this.isSch ? 'board' : 'jobs';
    await this.load();
  }

  // ---------- helpers (server replies are brought back into Angular's zone)
  private inZone<T>(p: Promise<T>): Promise<T> {
    return new Promise<T>((res, rej) => p.then((v) => this.zone.run(() => res(v)), (e) => this.zone.run(() => rej(e))));
  }
  private get(url: string): Promise<any> { return this.inZone(firstValueFrom(this.http.get(url))); }
  private post(url: string, body: any, headers?: Record<string, string>): Promise<any> {
    return this.inZone(firstValueFrom(this.http.post(url, body, headers ? { headers } : {})));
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

  async setTab(t: Tab): Promise<void> {
    this.tab = t;
    this.visit = null;
    this.done = '';
    this.error = '';
    await this.load();
  }

  async load(): Promise<void> {
    await this.run(async () => {
      if (this.tab === 'jobs') {
        [this.jobs, this.stock, this.exceptional] = await Promise.all([
          this.get(`/api/field/my-jobs${this.showDone ? '?all=1' : ''}`),
          this.get('/api/field/my-stock'),
          this.get('/api/field/exceptional'),
        ]);
      }
      if (this.tab === 'board') {
        [this.board, this.engineers] = await Promise.all([this.get(`/api/field/board?open=${this.boardOpenOnly ? 1 : 0}`), this.get('/api/field/engineers')]);
      }
      if (this.tab === 'revisits') this.revisits = await this.get('/api/field/revisits');
      if (this.tab === 'review') this.toReview = await this.get('/api/closure/to-review');
      if (this.tab === 'claims') this.claims = await this.get('/api/closure/my-claims');
    });
  }

  statusIs(v: any, ...codes: string[]): boolean {
    return codes.some((c) => this.lov.label('SA_STATUS', c) === v?.status);
  }
  get isOpen(): boolean { return this.statusIs(this.visit, 'SCHEDULED', 'DISPATCHED'); }
  get isMine(): boolean { return Number(this.visit?.engineer_user_id) === this.auth.me()?.id; }

  async open(id: number): Promise<void> {
    this.mode = '';
    this.done = '';
    await this.run(async () => (this.visit = await this.get(`/api/field/visits/${id}`)));
  }

  startMode(m: 'phone' | 'complete' | 'notdone' | 'fault'): void {
    this.mode = m;
    this.form = m === 'notdone' ? { kind: 'IN_COMPLETE', request_revisit: true, issue_owner: '' } : {};
    this.parts = [];
    this.photoId = null;
    this.photoName = '';
  }
  addPart(): void { this.parts.push({ part_code: '', quantity: 1, faulty_serial_no: '', fitted_serial_no: '' }); }
  removePart(i: number): void { this.parts.splice(i, 1); }

  async pickPhoto(ev: Event): Promise<void> {
    const file = (ev.target as HTMLInputElement).files?.[0];
    if (!file) return;
    const buf = await this.inZone(file.arrayBuffer());
    const res = await this.run(() =>
      this.post(`/api/field/visits/${this.visit.id}/report-photo?filename=${encodeURIComponent(file.name)}`, buf, { 'Content-Type': file.type || 'image/jpeg' })
    );
    if (res) {
      this.photoId = res.id;
      this.photoName = file.name;
    }
  }

  private async act(url: string, body: any, msg: (r: any) => string): Promise<void> {
    const r = await this.run(() => this.post(url, body));
    if (r) {
      this.done = msg(r);
      this.mode = '';
      const id = this.visit?.id;
      await this.load();
      if (id) await this.open(id);
      this.done = msg(r);
    }
  }

  phoneFix(): Promise<void> {
    return this.act(`/api/field/visits/${this.visit.id}/phone-fix`, { remarks: this.form.remarks }, () => 'Closed as fixed on phone. The case is closed.');
  }
  complete(): Promise<void> {
    return this.act(
      `/api/field/visits/${this.visit.id}/complete`,
      { work_done: this.form.work_done, customer_rep_name: this.form.customer_rep_name, report_attachment_id: this.photoId, parts: this.parts },
      (r) => `Visit ${r.status}. The case is closed.`
    );
  }
  /** Phase 8.4 – fault found during a PM visit: opens a linked "Fault During PM" case for the same engineer */
  faultFound(): Promise<void> {
    return this.act(
      `/api/pm/visits/${this.visit.id}/fault-found`,
      { subject: this.form.fault_subject, description: this.form.fault_description, serial_no: this.form.fault_serial_no },
      (r) => `Fault case ${r.case.case_number} opened and linked to this PM. Visit ${r.case.visit?.appointment_number || ''} given to you. Finish this PM visit as usual.`
    );
  }
  get isPmVisit(): boolean {
    return this.visit?.case_type === this.lov.label('CASE_TYPE', 'PM');
  }
  notDone(): Promise<void> {
    return this.act(
      `/api/field/visits/${this.visit.id}/not-done`,
      { ...this.form, report_attachment_id: this.photoId, parts: this.parts },
      (r) => (r.revisit ? `Saved as ${r.status}. 2nd visit request sent to the SCH.` : `Saved as ${r.status}.`)
    );
  }

  async visitWithoutSa(c: any): Promise<void> {
    if (!confirm(`Record a visit for exceptional case ${c.case_number}? You then fill the report.`)) return;
    const r = await this.run(() => this.post(`/api/field/cases/${c.id}/visit-without-sa`, {}));
    if (r) {
      await this.load();
      await this.open(r.id);
      this.done = `Visit ${r.appointment_number} recorded. Fill the report below.`;
    }
  }

  async assign(v: any): Promise<void> {
    const eng = this.assignTo[v.id];
    if (!eng) {
      this.error = 'Choose an engineer first';
      return;
    }
    const r = await this.run(() => this.post(`/api/field/visits/${v.id}/assign`, { engineer_user_id: eng }));
    if (r) {
      this.done = `${v.appointment_number} assigned (${r.status}).`;
      await this.load();
    }
  }

  async decide(v: any, approve: boolean): Promise<void> {
    const remarks = prompt(approve ? 'Remarks (optional)' : 'Reason for rejecting') ?? null;
    if (remarks === null) return;
    const r = await this.run(() => this.post(`/api/field/visits/${v.id}/revisit-decision`, { decision: approve ? 'APPROVE' : 'REJECT', remarks }));
    if (r) {
      this.done = r.next ? `Approved. 2nd visit ${r.next.appointment_number} created; Customer Care informed.` : `Now: ${r.revisit_status}.`;
      await this.load();
    }
  }

  // ---------------------------------------------------------------- Phase 6: review and claims

  /** SCH (or first approver) can decide the work and the claim of a completed visit */
  get canReview(): boolean {
    const v = this.visit;
    if (!v || v.service_review_status !== this.lov.label('SERVICE_REVIEW', 'PENDING')) return false;
    const me = this.auth.me();
    const p = v.payout;
    if (p && p.status === this.lov.label('APPROVAL_STATUS', 'PENDING') && Number(p.current_seq) === 1) {
      return Number(p.current_assignee_user_id) === me?.id || !!me?.isAdmin;
    }
    return Number(v.sch_user_id) === me?.id || !!me?.isAdmin;
  }
  get canResubmit(): boolean {
    return !!this.visit && this.isMine && this.visit.service_review_status === this.lov.label('SERVICE_REVIEW', 'REJECTED');
  }
  get canNormalClaim(): boolean {
    const v = this.visit;
    return !!v && this.isMine && v.payout_type === this.lov.label('PAYOUT_TYPE', 'NORMAL') && !v.claim_expense_id;
  }

  decideVisit(service: 'ACCEPT' | 'REJECT'): Promise<void> {
    const claim = service === 'REJECT' ? 'PAY' : this.review.claim;
    if ((service === 'REJECT' || claim === 'NON_PAYABLE') && !String(this.review.remarks || '').trim()) {
      this.error = 'Write a reason first';
      return Promise.resolve();
    }
    return this.act(`/api/closure/visits/${this.visit.id}/review`, { service, claim, remarks: this.review.remarks }, (r) =>
      `Work: ${r.service_review_status}. Claim: ${r.claim_status}.`
    ).then(() => { this.review = { claim: 'PAY', remarks: '' }; });
  }

  resubmitVisit(): Promise<void> {
    return this.act(
      `/api/closure/visits/${this.visit.id}/resubmit`,
      { work_done: this.claimForm.work_done, report_attachment_id: this.photoId, remarks: this.claimForm.remarks },
      () => 'Resubmitted to the SCH.'
    ).then(() => { this.claimForm = {}; });
  }

  normalClaim(): Promise<void> {
    return this.act(`/api/closure/visits/${this.visit.id}/normal-claim`, this.claimForm, (r) => `Expense ${r.expense_number} raised and sent to the SCH.`)
      .then(() => { this.claimForm = {}; });
  }

  photoUrl(id: number): string { return `/api/field/attachments/${id}`; }

  async viewPhoto(id: number): Promise<void> {
    const blob = await this.inZone(firstValueFrom(this.http.get(this.photoUrl(id), { responseType: 'blob' })));
    window.open(URL.createObjectURL(blob), '_blank');
  }
}
