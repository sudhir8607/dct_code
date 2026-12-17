import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormBuilder, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { PaginationMeta } from '../../core/models/module.model';
import { ApiService } from '../../core/services/api.service';
import { PaginationComponent } from '../../shared/components/pagination/pagination.component';

@Component({
  selector: 'engage-expense-management-workspace',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, FormsModule, PaginationComponent],
  templateUrl: './expense-management-workspace.component.html',
  styleUrl: './expense-management-workspace.component.css',
})
export class ExpenseManagementWorkspaceComponent implements OnInit {
  rows: any[] = [];
  filteredRows: any[] = [];

  expenseTypes = ['Tour', 'Other Than Tour'];
  statuses = [
    'Draft',
    'Submitted',
    'Approved by Circle Manager',
    'Approved by Zonal Manager',
    'Approved by CC Head',
    'Approved by HOD',
    'Approved by Finance',
    'Rejected',
    'Rejected by Circle Manager',
    'Rejected by Zonal Manager',
    'Rejected by CC Head',
    'Rejected by HOD',
    'Rejected by Finance',
  ];

  filters = {
    claim_number: '',
    employee_name: '',
    employee_code: '',
    purpose: '',
    expense_type: '',
    status: '',
    document_date: '',
  };

  editing = false;
  editingId: number | null = null;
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
    this.load();
  }

  load(page = this.pagination.page): void {
    const search =
      this.filters.claim_number ||
      this.filters.employee_name ||
      this.filters.employee_code ||
      this.filters.purpose ||
      '';

    this.api.list('expense_management', search, page, this.pagination.limit).subscribe({
      next: (res) => {
        this.rows = res.data;
        this.applyClientFilters();
        this.pagination = res.pagination;
      },
      error: (err) => {
        this.errorMessage = err.error?.error || 'Unable to load expenses.';
      },
    });
  }

  applyClientFilters(): void {
    this.filteredRows = this.rows.filter((row) => {
      if (
        this.filters.claim_number &&
        !String(row.claim_number || '').toLowerCase().includes(this.filters.claim_number.toLowerCase())
      ) {
        return false;
      }
      if (
        this.filters.employee_name &&
        !String(row.employee_name || '').toLowerCase().includes(this.filters.employee_name.toLowerCase())
      ) {
        return false;
      }
      if (
        this.filters.employee_code &&
        !String(row.employee_code || '').toLowerCase().includes(this.filters.employee_code.toLowerCase())
      ) {
        return false;
      }
      if (
        this.filters.purpose &&
        !String(row.purpose || '').toLowerCase().includes(this.filters.purpose.toLowerCase())
      ) {
        return false;
      }
      if (this.filters.expense_type && row.expense_type !== this.filters.expense_type) {
        return false;
      }
      if (this.filters.status && row.status !== this.filters.status) {
        return false;
      }
      if (
        this.filters.document_date &&
        String(row.document_date || '').slice(0, 10) !== this.filters.document_date
      ) {
        return false;
      }
      return true;
    });
  }

  onSearch(): void {
    this.load(1);
  }

  onReset(): void {
    this.filters = {
      claim_number: '',
      employee_name: '',
      employee_code: '',
      purpose: '',
      expense_type: '',
      status: '',
      document_date: '',
    };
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

  buildForm(row: any): FormGroup {
    return this.fb.group({
      claim_number: [row.claim_number || ''],
      employee_name: [row.employee_name || '', Validators.required],
      employee_code: [row.employee_code || '', Validators.required],
      expense_purpose: [row.expense_purpose || ''],
      expense_type: [row.expense_type || 'Tour', Validators.required],
      total_expense: [row.total_expense ?? 0],
      amount_to_disburse: [row.amount_to_disburse ?? 0],
      document_date: [row.document_date ? String(row.document_date).slice(0, 10) : ''],
      purpose: [row.purpose || ''],
      status: [row.status || 'Submitted'],
    });
  }

  save(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.errorMessage = 'Please fill all required fields (*).';
      return;
    }

    this.saving = true;
    this.errorMessage = '';
    const payload = this.form.value;

    const request$ = this.editingId
      ? this.api.update('expense_management', this.editingId, payload)
      : this.api.create('expense_management', payload);

    request$.subscribe({
      next: () => {
        this.saving = false;
        this.editing = false;
        this.message = this.editingId ? 'Expense updated.' : 'Expense created.';
        this.load();
      },
      error: (err) => {
        this.saving = false;
        this.errorMessage = err.error?.error || 'Unable to save expense.';
      },
    });
  }
}
