import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ChangeDetectorRef, Component, NgZone, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { LovService } from '../../core/services/lov.service';

type Tab = 'waiting' | 'quotes' | 'po';

/** Phase 7 – Paid Repair: quote from the price book → Store → Commercial → send → PO → visit */
@Component({
  selector: 'engage-paid-repair',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './paid-repair.component.html',
  styleUrl: '../approvals/approvals.component.css',
})
export class PaidRepairComponent implements OnInit {
  tab: Tab = 'waiting';
  rows: any[] = [];
  priceBooks: any[] = [];
  templates: any[] = [];
  /** quote being edited (new or draft / rejected) */
  editor: any = null;
  /** quote opened read-only */
  quote: any = null;
  po: any = {};
  lost: any = {};
  sendEmail = '';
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

  get canQuote(): boolean { return this.auth.can('quotes', 'create') || this.auth.can('quotes', 'edit'); }
  get canPo(): boolean { return this.auth.can('paid_repair_po', 'edit'); }

  async ngOnInit(): Promise<void> {
    this.tab = this.canQuote ? 'waiting' : 'po';
    await this.run(async () => {
      [this.priceBooks, this.templates] = await Promise.all([this.get('/api/paid-repair/price-books'), this.get('/api/paid-repair/templates')]);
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
  private say(msg: string) {
    this.done = msg;
    this.zone.run(() => this.cdr.detectChanges());
  }

  async setTab(t: Tab): Promise<void> {
    this.tab = t;
    this.editor = null;
    this.quote = null;
    this.done = '';
    await this.load();
  }

  async load(): Promise<void> {
    await this.run(async () => {
      if (this.tab === 'waiting') this.rows = await this.get('/api/paid-repair/waiting');
      if (this.tab === 'quotes') this.rows = await this.get('/api/paid-repair/quotes');
      if (this.tab === 'po') this.rows = await this.get(`/api/paid-repair/quotes?status=${encodeURIComponent(this.lov.label('QUOTE_STATUS', 'QUOTE_SENT'))}`);
    });
  }

  is(q: any, code: string): boolean { return q?.status === this.lov.label('QUOTE_STATUS', code); }
  editable(q: any): boolean { return ['DRAFT', 'REJECTED_BY_STORE', 'REJECTED_BY_COMMERCIAL'].some((c) => this.is(q, c)); }

  // ---------------------------------------------------------------- editor
  async startQuote(c: any): Promise<void> {
    this.quote = null;
    this.done = '';
    if (c.quote_id) {
      const q = await this.run(() => this.get(`/api/paid-repair/quotes/${c.quote_id}`));
      if (q) this.editQuote(q);
      return;
    }
    const std = this.priceBooks.find((p) => +p.is_standard === 1);
    this.editor = { case_id: c.id, case_number: c.case_number, header: c, price_book_id: std?.id || '', template_id: this.templates[0]?.id || '', valid_until: '', remarks: '', lines: [this.blankLine()] };
  }
  editQuote(q: any): void {
    this.quote = null;
    this.editor = {
      case_id: q.case_id, case_number: q.case_number, header: q, quote_id: q.id, quote_number: q.quote_number, status: q.status,
      price_book_id: q.price_book_id || '', template_id: q.template_id || '', valid_until: q.valid_until || '', remarks: q.remarks || '',
      lines: q.lines.map((l: any) => ({ line_type: l.line_type, part_code: l.part_code || '', description: l.description || '', quantity: +l.quantity, unit_price: +l.unit_price, tax_percent: +l.tax_percent })),
    };
  }
  blankLine() { return { line_type: 'PART', part_code: '', description: '', quantity: 1, unit_price: '', tax_percent: '' }; }
  addLine(): void { this.editor.lines.push(this.blankLine()); }
  removeLine(i: number): void { this.editor.lines.splice(i, 1); }

  /** Fill price and description from the price book when a part code is typed */
  async pricePart(l: any): Promise<void> {
    if (l.line_type !== 'PART' || !String(l.part_code || '').trim()) return;
    const qs = `part_code=${encodeURIComponent(l.part_code.trim())}${this.editor.price_book_id ? `&price_book_id=${this.editor.price_book_id}` : ''}`;
    const p = await this.run(() => this.get(`/api/paid-repair/price?${qs}`));
    if (p) {
      l.unit_price = p.unit_price;
      l.tax_percent = p.tax_percent;
      l.description = l.description || p.product_description || '';
    }
  }
  lineTotal(l: any): number {
    const amt = (+l.quantity || 0) * (+l.unit_price || 0);
    return Math.round((amt + (amt * (+l.tax_percent || 0)) / 100) * 100) / 100;
  }
  get editorTotal(): number { return Math.round(this.editor.lines.reduce((s: number, l: any) => s + this.lineTotal(l), 0) * 100) / 100; }

  async saveQuote(submit: boolean): Promise<void> {
    const e = this.editor;
    const r = await this.run(() => this.post(`/api/paid-repair/cases/${e.case_id}/quote`, {
      quote_id: e.quote_id, price_book_id: e.price_book_id || null, template_id: e.template_id || null, valid_until: e.valid_until || null, remarks: e.remarks, lines: e.lines,
    }));
    if (!r) return;
    if (submit) {
      const s = await this.run(() => this.post(`/api/paid-repair/quotes/${r.id}/submit`, { remarks: e.remarks }));
      if (!s) { e.quote_id = r.id; return; }
      this.editor = null;
      await this.load();
      this.say(`Quote ${r.quote_number} (total ${r.total}) sent for approval – now with ${s.step || 'Store'}.`);
      return;
    }
    e.quote_id = r.id;
    e.quote_number = r.quote_number;
    this.say(`Quote ${r.quote_number} saved as draft (total ${r.total}).`);
  }

  // ---------------------------------------------------------------- quote view and actions
  async open(q: any): Promise<void> {
    this.editor = null;
    this.done = '';
    this.po = {};
    this.lost = {};
    const full = await this.run(() => this.get(`/api/paid-repair/quotes/${q.id}`));
    if (full) {
      this.quote = full;
      this.sendEmail = '';
    }
  }

  async viewDocument(id: number): Promise<void> {
    const blob = await this.inZone(firstValueFrom(this.http.get(`/api/paid-repair/quotes/${id}/document`, { responseType: 'blob' })));
    window.open(URL.createObjectURL(blob), '_blank');
  }

  private async after(r: any, msg: string): Promise<void> {
    if (!r) return;
    const id = this.quote?.id;
    await this.load();
    if (id) this.quote = await this.run(() => this.get(`/api/paid-repair/quotes/${id}`));
    this.say(msg);
  }
  async send(): Promise<void> {
    const r = await this.run(() => this.post(`/api/paid-repair/quotes/${this.quote.id}/send`, { email: this.sendEmail }));
    await this.after(r, `Quote e-mail queued to ${this.sendEmail}. Status: Quote Sent. SCH to follow up for the PO.`);
  }
  async receivePo(q: any): Promise<void> {
    const r = await this.run(() => this.post(`/api/paid-repair/quotes/${q.id}/po`, this.po));
    await this.after(r, r ? `Work order received. Visit ${r.visit.appointment_number} created.` : '');
  }
  async markLost(q: any): Promise<void> {
    const r = await this.run(() => this.post(`/api/paid-repair/quotes/${q.id}/lost`, this.lost));
    await this.after(r, 'Closed Lost – case rejected.');
  }
}
