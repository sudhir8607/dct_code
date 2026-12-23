import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { ApiService } from '../../core/services/api.service';
import { PaginationMeta } from '../../core/models/module.model';
import { PaginationComponent } from '../../shared/components/pagination/pagination.component';
import { LovService } from '../../core/services/lov.service';

@Component({
  selector: 'app-wcc-workspace',
  standalone: true,
  imports: [CommonModule, FormsModule, ReactiveFormsModule, PaginationComponent],
  templateUrl: './wcc-workspace.component.html',
  styleUrls: ['./wcc-workspace.component.css'],
})
export class WccWorkspaceComponent implements OnInit {
  private readonly lov = inject(LovService);
  rows: any[] = [];
  pagination: PaginationMeta = { page: 1, limit: 10, total: 0, totalPages: 1 };
  search = '';
  loading = false;
  saving = false;
  editing = false;
  selectedId: number | null = null;
  error = '';
  form: FormGroup;

  /** From the list master (WCC_TYPE) */

  get wccTypes(): string[] {

    return this.lov.labels('WCC_TYPE');

  }
  /** From the list master (WCC_STATUS) */
  get approvalStatuses(): string[] {
    return this.lov.labels('WCC_STATUS');
  }

  constructor(private api: ApiService, private fb: FormBuilder) {
    this.form = this.fb.group({
      manual_id: [''],
      vendor_name: ['', Validators.required],
      vendor_code: ['', Validators.required],
      service_center: ['', Validators.required],
      wcc_type: ['WCC - AMC'],
      approval_status: ['Submitted'],
      approved_date: [''],
      is_invoiced: [false],
    });
  }

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading = true;
    this.error = '';
    this.api
      .list('wcc', this.search, this.pagination.page, this.pagination.limit)
      .subscribe({
        next: (res) => {
          this.rows = res.data || [];
          this.pagination = res.pagination || {
            page: this.pagination.page,
            limit: this.pagination.limit,
            total: this.rows.length,
            totalPages: 1,
          };
          this.loading = false;
        },
        error: (err: any) => {
          this.error = err?.error?.error || err?.error?.message || 'Failed to load WCC records';
          this.loading = false;
        },
      });
  }

  onSearch(): void {
    this.pagination.page = 1;
    this.load();
  }

  onReset(): void {
    this.search = '';
    this.pagination.page = 1;
    this.load();
  }

  onPageChange(p: number): void {
    this.pagination.page = p;
    this.load();
  }

  onLimitChange(l: number): void {
    this.pagination.limit = l;
    this.pagination.page = 1;
    this.load();
  }

  openNew(): void {
    this.selectedId = null;
    this.form.reset({
      manual_id: '',
      vendor_name: '',
      vendor_code: '',
      service_center: '',
      wcc_type: 'WCC - AMC',
      approval_status: 'Submitted',
      approved_date: '',
      is_invoiced: false,
    });
    this.error = '';
    this.editing = true;
  }

  openEdit(row: any): void {
    this.selectedId = row.id;
    this.form.patchValue({
      manual_id: row.manual_id || '',
      vendor_name: row.vendor_name || '',
      vendor_code: row.vendor_code || '',
      service_center: row.service_center || '',
      wcc_type: row.wcc_type || 'WCC - AMC',
      approval_status: row.approval_status || 'Submitted',
      approved_date: row.approved_date || '',
      is_invoiced: !!row.is_invoiced,
    });
    this.error = '';
    this.editing = true;
  }

  cancel(): void {
    this.editing = false;
    this.selectedId = null;
  }

  save(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.error = 'Fill the required fields (marked *)';
      return;
    }
    this.saving = true;
    this.error = '';
    const payload = this.form.value;
    const req = this.selectedId
      ? this.api.update('wcc', this.selectedId, payload)
      : this.api.create('wcc', payload);

    req.subscribe({
      next: () => {
        this.saving = false;
        this.editing = false;
        this.selectedId = null;
        this.load();
      },
      error: (err: any) => {
        this.error = err?.error?.error || err?.error?.message || 'Failed to save WCC record';
        this.saving = false;
      },
    });
  }
}
