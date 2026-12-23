import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { ApiService } from '../../core/services/api.service';
import { PaginationMeta } from '../../core/models/module.model';
import { PaginationComponent } from '../../shared/components/pagination/pagination.component';
import { LovService } from '../../core/services/lov.service';

@Component({
  selector: 'app-vendor-service-appointments-workspace',
  standalone: true,
  imports: [CommonModule, FormsModule, ReactiveFormsModule, PaginationComponent],
  templateUrl: './vendor-service-appointments-workspace.component.html',
  styleUrls: ['./vendor-service-appointments-workspace.component.css'],
})
export class VendorServiceAppointmentsWorkspaceComponent implements OnInit {
  private readonly lov = inject(LovService);
  rows: any[] = [];
  pagination: PaginationMeta = { page: 1, limit: 20, total: 0, totalPages: 1 };
  search = '';
  loading = false;
  saving = false;
  editing = false;
  selectedId: number | null = null;
  error = '';
  form: FormGroup;

  /** From the list master (SA_STATUS) */

  get statuses(): string[] {

    return this.lov.labels('SA_STATUS');

  }
  /** From the list master (SA_CLAIM_STATUS) */
  get claimStatuses(): string[] {
    return this.lov.labels('SA_CLAIM_STATUS');
  }

  constructor(private api: ApiService, private fb: FormBuilder) {
    this.form = this.fb.group({
      case_id: [null, Validators.required],
      service_resource_id: [null],
      status: ['Dispatched'],
      claim_status: ['To be Claimed'],
      scheduled_start: [''],
      remarks: [''],
    });
  }

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading = true;
    this.error = '';
    this.api
      .list('vendor_service_appointments', this.search, this.pagination.page, this.pagination.limit)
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
          this.error = err?.error?.error || err?.error?.message || 'Failed to load vendor service appointments';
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
      case_id: null,
      service_resource_id: null,
      status: 'Dispatched',
      claim_status: 'To be Claimed',
      scheduled_start: '',
      remarks: '',
    });
    this.error = '';
    this.editing = true;
  }

  openEdit(row: any): void {
    this.selectedId = row.id;
    this.form.patchValue({
      case_id: row.case_id ?? null,
      service_resource_id: row.service_resource_id ?? null,
      status: row.status || 'Dispatched',
      claim_status: row.claim_status || 'To be Claimed',
      scheduled_start: row.scheduled_start || '',
      remarks: row.remarks || '',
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
      ? this.api.update('vendor_service_appointments', this.selectedId, payload)
      : this.api.create('vendor_service_appointments', payload);

    req.subscribe({
      next: () => {
        this.saving = false;
        this.editing = false;
        this.selectedId = null;
        this.load();
      },
      error: (err: any) => {
        this.error = err?.error?.error || err?.error?.message || 'Failed to save vendor service appointment';
        this.saving = false;
      },
    });
  }
}
