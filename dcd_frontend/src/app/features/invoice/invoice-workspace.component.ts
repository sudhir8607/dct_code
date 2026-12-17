import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormBuilder, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { PaginationMeta } from '../../core/models/module.model';
import { ApiService } from '../../core/services/api.service';
import { PaginationComponent } from '../../shared/components/pagination/pagination.component';

@Component({
  selector: 'engage-invoice-workspace',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, FormsModule, PaginationComponent],
  templateUrl: './invoice-workspace.component.html',
  styleUrl: './invoice-workspace.component.css',
})
export class InvoiceWorkspaceComponent implements OnInit {
  rows: any[] = [];
  filteredRows: any[] = [];

  statuses = [
    'Draft',
    'Submitted',
    'Approved By Commercial Executive',
    'Approved By Commercial Head',
    'Approved By Finance',
    'Approved By HOD',
    'Rejected By Commercial Executive',
    'Rejected By Commercial Head',
    'Rejected By Finance',
    'Rejected By HOD',
  ];

  filters = {
    invoice_number: '',
    vendor_name: '',
    vendor_code: '',
    circle_name: '',
    po_number: '',
    po_date: '',
    vendor_invoice_number: '',
    vendor_invoice_date: '',
    approval_status: '',
  };

  editing = false;
  editingId: number | null = null;
  bulkUploadOpen = false;
  selectedFileName = '';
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
      this.filters.invoice_number ||
      this.filters.vendor_name ||
      this.filters.vendor_code ||
      this.filters.po_number ||
      this.filters.vendor_invoice_number ||
      '';

    this.api.list('invoice', search, page, this.pagination.limit).subscribe({
      next: (res) => {
        this.rows = res.data;
        this.applyClientFilters();
        this.pagination = res.pagination;
      },
      error: (err) => {
        this.errorMessage = err.error?.error || 'Unable to load invoices.';
      },
    });
  }

  applyClientFilters(): void {
    this.filteredRows = this.rows.filter((row) => {
      if (
        this.filters.invoice_number &&
        !String(row.invoice_number || '').toLowerCase().includes(this.filters.invoice_number.toLowerCase())
      ) {
        return false;
      }
      if (
        this.filters.vendor_name &&
        !String(row.vendor_name || '').toLowerCase().includes(this.filters.vendor_name.toLowerCase())
      ) {
        return false;
      }
      if (
        this.filters.vendor_code &&
        !String(row.vendor_code || '').toLowerCase().includes(this.filters.vendor_code.toLowerCase())
      ) {
        return false;
      }
      if (
        this.filters.circle_name &&
        !String(row.circle_name || '').toLowerCase().includes(this.filters.circle_name.toLowerCase())
      ) {
        return false;
      }
      if (
        this.filters.po_number &&
        !String(row.po_number || '').toLowerCase().includes(this.filters.po_number.toLowerCase())
      ) {
        return false;
      }
      if (
        this.filters.vendor_invoice_number &&
        !String(row.vendor_invoice_number || '').toLowerCase().includes(this.filters.vendor_invoice_number.toLowerCase())
      ) {
        return false;
      }
      if (this.filters.approval_status && row.approval_status !== this.filters.approval_status) {
        return false;
      }
      if (this.filters.po_date && String(row.po_date || '').slice(0, 10) !== this.filters.po_date) {
        return false;
      }
      if (
        this.filters.vendor_invoice_date &&
        String(row.vendor_invoice_date || '').slice(0, 10) !== this.filters.vendor_invoice_date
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
      invoice_number: '',
      vendor_name: '',
      vendor_code: '',
      circle_name: '',
      po_number: '',
      po_date: '',
      vendor_invoice_number: '',
      vendor_invoice_date: '',
      approval_status: '',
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
      invoice_number: [row.invoice_number || ''],
      vendor_name: [row.vendor_name || '', Validators.required],
      vendor_code: [row.vendor_code || '', Validators.required],
      circle_name: [row.circle_name || ''],
      po_cost_center: [row.po_cost_center || ''],
      po_number: [row.po_number || '', Validators.required],
      po_date: [row.po_date ? String(row.po_date).slice(0, 10) : ''],
      vendor_invoice_number: [row.vendor_invoice_number || ''],
      vendor_invoice_date: [row.vendor_invoice_date ? String(row.vendor_invoice_date).slice(0, 10) : ''],
      approval_status: [row.approval_status || 'Submitted'],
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
      ? this.api.update('invoice', this.editingId, payload)
      : this.api.create('invoice', payload);

    request$.subscribe({
      next: () => {
        this.saving = false;
        this.editing = false;
        this.message = this.editingId ? 'Invoice updated.' : 'Invoice created.';
        this.load();
      },
      error: (err) => {
        this.saving = false;
        this.errorMessage = err.error?.error || 'Unable to save invoice.';
      },
    });
  }

  onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (input.files && input.files.length > 0) {
      this.selectedFileName = input.files[0].name;
      this.bulkUploadOpen = true;
    }
  }

  uploadBulkFile(): void {
    this.bulkUploadOpen = false;
    this.message = this.selectedFileName
      ? `File "${this.selectedFileName}" queued for invoice upload.`
      : 'No file selected.';
  }
}
