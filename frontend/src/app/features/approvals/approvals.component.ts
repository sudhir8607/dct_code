import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ChangeDetectorRef, Component, NgZone, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { LovService } from '../../core/services/lov.service';

type Tab = 'mine' | 'requests' | 'all' | 'rules';

/** Phase 5 – My Approvals: requests waiting for me, my own requests, all requests (admin), the rules */
@Component({
  selector: 'engage-approvals',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './approvals.component.html',
  styleUrl: './approvals.component.css',
})
export class ApprovalsComponent implements OnInit {
  tab: Tab = 'mine';
  rows: any[] = [];
  rules: any[] = [];
  open: any = null;
  remarks = '';
  busy = false;
  error = '';
  done = '';
  reminderInfo = '';

  constructor(
    private readonly http: HttpClient,
    public readonly auth: AuthService,
    public readonly lov: LovService,
    private readonly cdr: ChangeDetectorRef,
    private readonly zone: NgZone
  ) {}

  get isAdmin(): boolean { return !!this.auth.me()?.isAdmin; }

  async ngOnInit(): Promise<void> { await this.load(); }

  private inZone<T>(p: Promise<T>): Promise<T> {
    return new Promise<T>((res, rej) => p.then((v) => this.zone.run(() => res(v)), (e) => this.zone.run(() => rej(e))));
  }
  private get(url: string): Promise<any> { return this.inZone(firstValueFrom(this.http.get(url))); }
  private post(url: string, body: any): Promise<any> { return this.inZone(firstValueFrom(this.http.post(url, body))); }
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
    this.open = null;
    this.done = '';
    await this.load();
  }

  async load(): Promise<void> {
    await this.run(async () => {
      if (this.tab === 'mine') this.rows = await this.get('/api/approvals/mine');
      if (this.tab === 'requests') this.rows = await this.get('/api/approvals/my-requests');
      if (this.tab === 'all') this.rows = await this.get('/api/approvals/requests');
      if (this.tab === 'rules') this.rules = await this.get('/api/approvals/rules');
    });
  }

  async view(r: any): Promise<void> {
    this.remarks = '';
    await this.run(async () => (this.open = await this.get(`/api/approvals/requests/${r.id}`)));
  }

  is(status: string, code: string): boolean { return status === this.lov.label('APPROVAL_STATUS', code); }

  get canAct(): boolean {
    return !!this.open && this.is(this.open.status, 'PENDING') && (Number(this.open.current_assignee_user_id) === this.auth.me()?.id || this.isAdmin);
  }
  get canResubmit(): boolean {
    return !!this.open && (this.is(this.open.status, 'REJECTED') || this.is(this.open.status, 'SENT_BACK')) && Number(this.open.initiated_by) === this.auth.me()?.id;
  }

  async act(action: 'APPROVE' | 'REJECT' | 'SEND_BACK'): Promise<void> {
    if (action !== 'APPROVE' && !this.remarks.trim()) {
      this.error = 'Write a reason first';
      return;
    }
    const r = await this.run(() => this.post(`/api/approvals/requests/${this.open.id}/act`, { action, remarks: this.remarks }));
    if (r) {
      this.done = r.next_step ? `Done. Now with: ${r.next_step}.` : `Request ${r.status}.`;
      const id = this.open.id;
      await this.load();
      await this.view({ id });
      this.done = r.next_step ? `Done. Now with: ${r.next_step}.` : `Request ${r.status}.`;
    }
  }

  async resubmit(): Promise<void> {
    const r = await this.run(() => this.post(`/api/approvals/requests/${this.open.id}/resubmit`, { remarks: this.remarks }));
    if (r) {
      this.done = `Resubmitted (round ${r.round}).`;
      const id = this.open.id;
      await this.load();
      await this.view({ id });
    }
  }

  async runReminders(): Promise<void> {
    const r = await this.run(() => this.post('/api/approvals/reminders/run', {}));
    if (r) this.reminderInfo = `${r.sent} reminder(s) sent.`;
  }

  stepState(s: any): 'done' | 'now' | 'next' {
    if (!this.open) return 'next';
    if (s.stage_code === this.open.current_stage && this.is(this.open.status, 'PENDING')) return 'now';
    if (this.is(this.open.status, 'APPROVED')) return 'done';
    return s.sequence_no < (this.open.current_seq || 0) ? 'done' : 'next';
  }
}
