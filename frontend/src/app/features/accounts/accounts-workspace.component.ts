import { CommonModule } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { FormBuilder, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { PaginationMeta } from '../../core/models/module.model';
import { ApiService } from '../../core/services/api.service';
import { PaginationComponent } from '../../shared/components/pagination/pagination.component';
import { LovService } from '../../core/services/lov.service';

const INDIAN_STATES = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh',
  'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jharkhand',
  'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur',
  'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab', 'Rajasthan',
  'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh',
  'Uttarakhand', 'West Bengal',
];

@Component({
  selector: 'engage-accounts-workspace',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, FormsModule, PaginationComponent],
  templateUrl: './accounts-workspace.component.html',
  styleUrl: './accounts-workspace.component.css',
})
export class AccountsWorkspaceComponent implements OnInit {
  private readonly lov = inject(LovService);
  rows: any[] = [];
  parentOptions: { id: number; account_name: string }[] = [];
  columns = ['id', 'account_name', 'sap_customer_no', 'category', 'type', 'phone', 'is_active'
  ];
  /** From the list master (ACCOUNT_CATEGORY) */
  get categories(): string[] {
    return this.lov.labels('ACCOUNT_CATEGORY');
  }
  /** From the list master (ACCOUNT_TYPE) */
  get types(): string[] {
    return this.lov.labels('ACCOUNT_TYPE');
  }
  /** From the list master (COUNTRY) */
  get countries(): string[] {
    return this.lov.labels('COUNTRY');
  }
  states = INDIAN_STATES;

  editing = false;
  editingId: number | null = null;
  sameAsBilling = false;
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
    this.loadParentOptions();
    this.load();
  }

  loadParentOptions(): void {
    this.api.list('accounts', '', 1, 500).subscribe({
      next: (res) => {
        this.parentOptions = res.data.map((r) => ({ id: r.id, account_name: r.account_name }));
      },
    });
  }

  load(page = this.pagination.page): void {
    this.api.list('accounts', this.search, page, this.pagination.limit).subscribe({
      next: (res) => {
        this.rows = res.data;
        this.pagination = res.pagination;
      },
      error: (err) => {
        this.errorMessage = err.error?.error || 'Unable to load accounts.';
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

  newRecord(): void {
    this.editingId = null;
    this.sameAsBilling = false;
    this.form = this.buildForm({});
    this.editing = true;
    this.message = '';
    this.errorMessage = '';
  }

  editRecord(row: any): void {
    this.editingId = row.id;
    this.sameAsBilling = false;
    this.form = this.buildForm(row);
    this.editing = true;
    this.message = '';
    this.errorMessage = '';
  }

  private buildForm(row: any): FormGroup {
    return this.fb.group({
      is_active: [row.is_active === undefined || row.is_active === null ? true : !!row.is_active],
      account_name: [row.account_name ?? '', Validators.required],
      parent_account_id: [row.parent_account_id ?? ''],
      sap_customer_no: [row.sap_customer_no ?? '', Validators.required],
      parent_customer_id: [row.parent_customer_id ?? ''],
      category: [row.category ?? 'Battery', Validators.required],
      type: [row.type ?? '', Validators.required],
      phone: [row.phone ?? '', Validators.required],
      email_id: [row.email_id ?? '', [Validators.required, Validators.email]],
      description: [row.description ?? ''],
      billing_address: [row.billing_address ?? '', Validators.required],
      billing_street: [row.billing_street ?? ''],
      billing_city: [row.billing_city ?? '', Validators.required],
      billing_country: [row.billing_country ?? 'India', Validators.required],
      billing_state: [row.billing_state ?? '', Validators.required],
      billing_postal_code: [row.billing_postal_code ?? '', Validators.required],
      shipping_address: [row.shipping_address ?? ''],
      shipping_street: [row.shipping_street ?? ''],
      shipping_city: [row.shipping_city ?? ''],
      shipping_country: [row.shipping_country ?? 'India'],
      shipping_state: [row.shipping_state ?? ''],
      shipping_postal_code: [row.shipping_postal_code ?? ''],
    });
  }

  toggleSameAsBilling(checked: boolean): void {
    this.sameAsBilling = checked;
    if (checked) {
      this.copyBillingToShipping();
    }
  }

  onBillingChange(): void {
    if (this.sameAsBilling) {
      this.copyBillingToShipping();
    }
  }

  private copyBillingToShipping(): void {
    const v = this.form.value;
    this.form.patchValue({
      shipping_address: v.billing_address,
      shipping_street: v.billing_street,
      shipping_city: v.billing_city,
      shipping_country: v.billing_country,
      shipping_state: v.billing_state,
      shipping_postal_code: v.billing_postal_code,
    });
  }

  save(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      const invalidFields = Object.keys(this.form.controls).filter(
        (key) => this.form.controls[key].invalid
      );
      this.errorMessage = `Please check required/invalid fields: ${invalidFields.join(', ')}`;
      return;
    }

    const raw = { ...this.form.value };
    for (const key of ['parent_account_id', 'parent_customer_id']) {
      raw[key] = raw[key] === '' || raw[key] === null ? null : Number(raw[key]);
    }

    this.saving = true;
    this.errorMessage = '';
    const req$ = this.editingId
      ? this.api.update('accounts', this.editingId, raw)
      : this.api.create('accounts', raw);

    req$.subscribe({
      next: () => {
        this.saving = false;
        this.editing = false;
        this.message = 'Account saved successfully.';
        this.loadParentOptions();
        this.load();
      },
      error: (err) => {
        this.saving = false;
        this.errorMessage = err.error?.error || 'Save failed. Please check the entered values.';
      },
    });
  }

  display(row: any, key: string): string {
    if (key === 'is_active') return row.is_active === 0 || row.is_active === false ? 'Inactive' : 'Active';
    const v = row[key];
    return v === null || v === undefined || v === '' ? '—' : String(v);
  }
}
