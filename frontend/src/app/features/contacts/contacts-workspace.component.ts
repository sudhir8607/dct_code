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
  selector: 'engage-contacts-workspace',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, FormsModule, PaginationComponent],
  templateUrl: './contacts-workspace.component.html',
  styleUrl: './contacts-workspace.component.css',
})
export class ContactsWorkspaceComponent implements OnInit {
  private readonly lov = inject(LovService);
  rows: any[] = [];
  accounts: any[] = [];
  grades: any[] = [];
  legalEntities: any[] = [];

  /** From the list master (CONTACT_TYPE) */

  get contactTypes(): string[] {

    return this.lov.labels('CONTACT_TYPE');

  }
  /** From the list master (SALUTATION) */
  get salutations(): string[] {
    return this.lov.labels('SALUTATION');
  }
  /** From the list master (DEPARTMENT) */
  get departments(): string[] {
    return this.lov.labels('DEPARTMENT');
  }
  /** From the list master (DESIGNATION) */
  get designations(): string[] {
    return this.lov.labels('DESIGNATION');
  }
  /** From the list master (BUSINESS_PLACE) */
  get businessPlaces(): string[] {
    return this.lov.labels('BUSINESS_PLACE');
  }
  /** From the list master (COUNTRY) */
  get countries(): string[] {
    return this.lov.labels('COUNTRY');
  }
  states = INDIAN_STATES;

  columns = [
    { key: 'id', label: 'ID' },
    { key: 'employee_code', label: 'Emp Code' },
    { key: 'first_name', label: 'First Name' },
    { key: 'last_name', label: 'Last Name' },
    { key: 'account_name', label: 'Account' },
    { key: 'contact_type', label: 'Type' },
    { key: 'mobile', label: 'Mobile' },
    { key: 'designation', label: 'Designation' },
    { key: 'is_active', label: 'Status' },
  ];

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
    this.api.getContactLookups().subscribe({
      next: (data) => {
        this.accounts = data.accounts || [];
        this.grades = data.grades || [];
        this.legalEntities = data.legalEntities || [];
      },
    });
  }

  load(page = this.pagination.page): void {
    this.api.list('contacts', this.search, page, this.pagination.limit).subscribe({
      next: (res) => {
        this.rows = res.data;
        this.pagination = res.pagination;
      },
      error: (err) => {
        this.errorMessage = err.error?.error || 'Unable to load contacts.';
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

  private buildForm(row: any): FormGroup {
    return this.fb.group({
      is_active: [row.is_active === undefined || row.is_active === null ? true : !!row.is_active],
      account_id: [row.account_id ?? '', Validators.required],
      contact_type: [row.contact_type ?? 'Employee', Validators.required],
      employee_code: [row.employee_code ?? '', Validators.required],
      salutation: [row.salutation ?? 'Mr.', Validators.required],
      first_name: [row.first_name ?? '', Validators.required],
      middle_name: [row.middle_name ?? ''],
      last_name: [row.last_name ?? '', Validators.required],
      mobile: [row.mobile ?? '', Validators.required],
      phone: [row.phone ?? ''],
      email_id: [row.email_id ?? '', [Validators.required, Validators.email]],
      department: [row.department ?? '', Validators.required],
      designation: [row.designation ?? 'CRM-Admin', Validators.required],
      grade_id: [row.grade_id ?? ''],
      legal_entity_id: [row.legal_entity_id ?? ''],
      business_place: [row.business_place ?? '1800-Odisha', Validators.required],
      address: [row.address ?? '', Validators.required],
      street: [row.street ?? ''],
      city: [row.city ?? ''],
      country: [row.country ?? '', Validators.required],
      state: [row.state ?? '', Validators.required],
      postal_code: [row.postal_code ?? '', Validators.required],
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
    for (const key of ['account_id', 'grade_id', 'legal_entity_id']) {
      raw[key] = raw[key] === '' || raw[key] === null ? null : Number(raw[key]);
    }

    this.saving = true;
    this.errorMessage = '';
    const req$ = this.editingId
      ? this.api.update('contacts', this.editingId, raw)
      : this.api.create('contacts', raw);

    req$.subscribe({
      next: () => {
        this.saving = false;
        this.editing = false;
        this.message = 'Contact saved successfully.';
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
