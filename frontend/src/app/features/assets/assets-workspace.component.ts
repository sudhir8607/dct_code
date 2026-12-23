import { CommonModule } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { FormBuilder, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { PaginationMeta } from '../../core/models/module.model';
import { ApiService } from '../../core/services/api.service';
import { PaginationComponent } from '../../shared/components/pagination/pagination.component';
import { LovService } from '../../core/services/lov.service';

@Component({
  selector: 'engage-assets-workspace',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, FormsModule, PaginationComponent],
  templateUrl: './assets-workspace.component.html',
  styleUrl: './assets-workspace.component.css',
})
export class AssetsWorkspaceComponent implements OnInit {
  private readonly lov = inject(LovService);
  rows: any[] = [];
  products: any[] = [];
  accounts: any[] = [];
  sites: any[] = [];

  columns = [
    { key: 'id', label: 'ID' },
    { key: 'serial_no', label: 'Serial Number' },
    { key: 'part_code', label: 'Part Code' },
    { key: 'account_name', label: 'Account' },
    { key: 'primary_account_name', label: 'Primary Account' },
    { key: 'site_name', label: 'Site' },
    { key: 'status', label: 'Status' },
  ];

  /** From the list master (ASSET_STATUS) */

  get statuses(): string[] {

    return this.lov.labels('ASSET_STATUS');

  }

  editing = false;
  editingId: number | null = null;
  search = '';
  message = '';
  errorMessage = '';
  saving = false;
  pagination: PaginationMeta = { page: 1, limit: 20, total: 0, totalPages: 1 };
  form!: FormGroup;

  constructor(
    private readonly api: ApiService,
    private readonly fb: FormBuilder
  ) {}

  ngOnInit(): void {
    this.loadLookups();
    this.load();
  }

  loadLookups(): void {
    this.api.getAssetLookups().subscribe({
      next: (data) => {
        this.products = data.products || [];
        this.accounts = data.accounts || [];
        this.sites = data.sites || [];
      },
    });
  }

  load(page = this.pagination.page): void {
    this.api.list('assets', this.search, page, this.pagination.limit).subscribe({
      next: (res) => {
        this.rows = res.data;
        this.pagination = res.pagination;
      },
      error: (err) => {
        this.errorMessage = err.error?.error || 'Unable to load assets.';
      },
    });
  }

  onSearch(): void {
    this.load(1);
  }

  onReset(): void {
    this.search = '';
    this.load(1);
  }

  onPageChange(page: number): void {
    this.load(page);
  }

  onLimitChange(limit: number): void {
    this.pagination.limit = limit;
    this.load(1);
  }

  get selectedProductDescription(): string {
    const id = Number(this.form?.get('part_code_id')?.value);
    const match = this.products.find((p) => p.id === id);
    return match?.product_description || '';
  }

  newRecord(): void {
    this.editingId = null;
    this.form = this.buildForm({});
    this.editing = true;
    this.message = '';
    this.errorMessage = '';
  }

  editRecord(row: any): void {
    this.editingId = row.id;
    this.form = this.buildForm(row);
    this.editing = true;
    this.message = '';
    this.errorMessage = '';
  }

  private toDateInput(value: unknown): string {
    if (!value) return '';
    return String(value).slice(0, 10);
  }

  private buildForm(row: any): FormGroup {
    return this.fb.group({
      serial_no: [row.serial_no ?? '', Validators.required],
      part_code_id: [row.part_code_id ?? '', Validators.required],
      account_id: [row.account_id ?? '', Validators.required],
      primary_account_id: [row.primary_account_id ?? ''],
      site_id: [row.site_id ?? ''],
      status: [row.status ?? 'Shipped', Validators.required],
      remark: [row.remark ?? ''],
      purchase_date: [this.toDateInput(row.purchase_date)],
      install_date: [this.toDateInput(row.install_date)],
      warranty_from_dod_months: [row.warranty_from_dod_months ?? ''],
      warranty_from_install_months: [row.warranty_from_install_months ?? ''],
      warranty_expiry_date: [this.toDateInput(row.warranty_expiry_date)],
    });
  }

  save(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.errorMessage = 'Please complete all required fields (*).';
      return;
    }

    const raw = { ...this.form.value };
    for (const key of ['part_code_id', 'account_id', 'primary_account_id', 'site_id', 'warranty_from_dod_months', 'warranty_from_install_months']) {
      raw[key] = raw[key] === '' || raw[key] === null ? null : Number(raw[key]);
    }
    for (const key of ['purchase_date', 'install_date', 'warranty_expiry_date']) {
      if (raw[key] === '') raw[key] = null;
    }

    this.saving = true;
    this.errorMessage = '';
    const req$ = this.editingId
      ? this.api.update('assets', this.editingId, raw)
      : this.api.create('assets', raw);

    req$.subscribe({
      next: () => {
        this.saving = false;
        this.editing = false;
        this.message = 'Asset saved successfully.';
        this.load();
      },
      error: (err) => {
        this.saving = false;
        this.errorMessage = err.error?.error || 'Save failed. Please check the entered values.';
      },
    });
  }

  display(row: any, key: string): string {
    const v = row[key];
    return v === null || v === undefined || v === '' ? '—' : String(v);
  }
}
