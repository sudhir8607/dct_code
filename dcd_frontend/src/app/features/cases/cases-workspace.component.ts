import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { ApiService } from '../../core/services/api.service';
import { PaginationMeta } from '../../core/models/module.model';
import { PaginationComponent } from '../../shared/components/pagination/pagination.component';

@Component({
  selector: 'app-cases-workspace',
  standalone: true,
  imports: [CommonModule, FormsModule, ReactiveFormsModule, PaginationComponent],
  templateUrl: './cases-workspace.component.html',
  styleUrls: ['./cases-workspace.component.css'],
})
export class CasesWorkspaceComponent implements OnInit {
  rows: any[] = [];
  pagination: PaginationMeta = { page: 1, limit: 20, total: 0, totalPages: 1 };
  search = '';
  loading = false;
  saving = false;
  editing = false;
  selectedId: number | null = null;
  error = '';
  form: FormGroup;

  caseTypes = ['Exceptional Case', 'Installation', 'Under AMC', 'Under Warranty', 'Warehouse', 'Without Warranty'];
  caseReasons = [
    'Acceptance Testing', 'Battery Bank Charging', 'Corrective Maintenance', 'Exceptional',
    'Fault During PM', 'Installation', 'Job Warranty', 'Online Support', 'Paid Repair',
    'Preventive Maintenance', 'Site Survey', 'SMPS Kitting Warehouse', 'Upgradation', 'Warehouse Health check-ups'
  ];
  statuses = ['New', 'In-Process', 'Closed', 'Rejected'];
  stages = [
    'Open', 'Assigned To Dispatcher', 'Assigned To Engineer', 'Document Awaited - Customer',
    'Document in-Transit', 'Invoiced', 'Not To Be Invoiced', 'Quote Sent', 'Rejected',
    'Resolved', 'To Be Invoiced', 'Work Order Received'
  ];

  constructor(private api: ApiService, private fb: FormBuilder) {
    this.form = this.fb.group({
      case_number: [''],
      site_id: ['', Validators.required],
      asset_serial_no: [''],
      case_type: ['Under Warranty'],
      case_reason: ['Corrective Maintenance'],
      status: ['New'],
      stage: ['Open'],
      account_name: [''],
      service_resource: [''],
      vendor_name: [''],
      description: [''],
    });
  }

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading = true;
    this.error = '';
    this.api
      .list('cases', this.search, this.pagination.page, this.pagination.limit)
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
          this.error = err?.error?.message || 'Failed to load cases';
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
      case_number: '',
      site_id: '',
      asset_serial_no: '',
      case_type: 'Under Warranty',
      case_reason: 'Corrective Maintenance',
      status: 'New',
      stage: 'Open',
      account_name: '',
      service_resource: '',
      vendor_name: '',
      description: '',
    });
    this.error = '';
    this.editing = true;
  }

  openEdit(row: any): void {
    this.selectedId = row.id;
    this.form.patchValue({
      case_number: row.case_number || '',
      site_id: row.site_id || '',
      asset_serial_no: row.asset_serial_no || row.serial_no || '',
      case_type: row.case_type || 'Under Warranty',
      case_reason: row.case_reason || 'Corrective Maintenance',
      status: row.status || 'New',
      stage: row.stage || 'Open',
      account_name: row.account_name || '',
      service_resource: row.service_resource || '',
      vendor_name: row.vendor_name || '',
      description: row.description || '',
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
      ? this.api.update('cases', this.selectedId, payload)
      : this.api.create('cases', payload);

    req.subscribe({
      next: () => {
        this.saving = false;
        this.editing = false;
        this.selectedId = null;
        this.load();
      },
      error: (err: any) => {
        this.error = err?.error?.message || 'Failed to save case';
        this.saving = false;
      },
    });
  }
}
