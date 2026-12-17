import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { ApiService } from '../../core/services/api.service';
import { PaginationMeta } from '../../core/models/module.model';
import { PaginationComponent } from '../../shared/components/pagination/pagination.component';

@Component({
  selector: 'app-vendor-service-appointments-workspace',
  standalone: true,
  imports: [CommonModule, FormsModule, ReactiveFormsModule, PaginationComponent],
  templateUrl: './vendor-service-appointments-workspace.component.html',
  styleUrls: ['./vendor-service-appointments-workspace.component.css'],
})
export class VendorServiceAppointmentsWorkspaceComponent implements OnInit {
  rows: any[] = [];
  pagination: PaginationMeta = { page: 1, limit: 20, total: 0, totalPages: 1 };
  search = '';
  loading = false;
  saving = false;
  editing = false;
  selectedId: number | null = null;
  error = '';
  form: FormGroup;

  statuses = [
    'Unassigned', 'Scheduled', 'Dispatched', 'Completed',
    'Subsequently Completed', 'In-Completed', 'Cannot Complete', 'Rejected'
  ];
  claimStatuses = [
    'To be Claimed', 'Submitted', 'Approved By SCH', 'Rejected By SCH',
    'Approved By Finance', 'Rejected By Finance', 'Approved By RSH', 'Rejected By RSH', 'Posted in SAP'
  ];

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
          this.error = err?.error?.message || 'Failed to load vendor service appointments';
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
        this.error = err?.error?.message || 'Failed to save vendor service appointment';
        this.saving = false;
      },
    });
  }
}
