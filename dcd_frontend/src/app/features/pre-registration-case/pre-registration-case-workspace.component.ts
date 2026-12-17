import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormBuilder, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { PaginationMeta } from '../../core/models/module.model';
import { ApiService } from '../../core/services/api.service';
import { PaginationComponent } from '../../shared/components/pagination/pagination.component';

@Component({
  selector: 'engage-pre-registration-case-workspace',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, FormsModule, PaginationComponent],
  templateUrl: './pre-registration-case-workspace.component.html',
  styleUrl: './pre-registration-case-workspace.component.css',
})
export class PreRegistrationCaseWorkspaceComponent implements OnInit {
  rows: any[] = [];
  filteredRows: any[] = [];

  caseTypes = [
    'Exceptional Case',
    'Installation',
    'Under AMC',
    'Under Warranty',
    'Warehouse',
    'Without Warranty',
  ];

  caseReasons = [
    'Acceptance Testing',
    'Battery Bank Charging',
    'Corrective Maintenance',
    'Exceptional',
    'Fault During PM',
    'Installation',
    'Job Warranty',
    'Online Support',
    'Paid Repair',
    'Preventive Maintenance',
    'Site Survey',
    'SMPS Kitting Warehouse',
    'Upgradation',
    'Warehouse Health check-ups',
  ];

  statuses = ['New', 'In-Process', 'Closed', 'Rejected'];

  stages = [
    'Open',
    'Assigned To Dispatcher',
    'Assigned To Engineer',
    'Document Awaited - Customer',
    'Document in-Transit',
    'Invoiced',
    'Not To Be Invoiced',
    'Quote Sent',
    'Rejected',
    'Resolved',
    'To Be Invoiced',
    'Work Order Received',
  ];

  lastActions = ['Pending', 'Generate Case', 'Ignore'];

  filters = {
    pre_registration_number: '',
    site_reference: '',
    asset_serial_no: '',
    case_type: '',
    case_reason: '',
    draft_status: '',
    stage: '',
    account_name: '',
    converted_case_id: '',
    service_resource: '',
    last_action: '',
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
      this.filters.pre_registration_number ||
      this.filters.site_reference ||
      this.filters.asset_serial_no ||
      this.filters.account_name ||
      this.filters.service_resource ||
      '';

    this.api.list('pre_registration_cases', search, page, this.pagination.limit).subscribe({
      next: (res) => {
        this.rows = res.data;
        this.applyClientFilters();
        this.pagination = res.pagination;
      },
      error: (err) => {
        this.errorMessage = err.error?.error || 'Unable to load pre-registration cases.';
      },
    });
  }

  applyClientFilters(): void {
    this.filteredRows = this.rows.filter((row) => {
      if (
        this.filters.pre_registration_number &&
        !String(row.pre_registration_number || '').toLowerCase().includes(this.filters.pre_registration_number.toLowerCase())
      ) {
        return false;
      }
      if (
        this.filters.site_reference &&
        !String(row.site_reference || '').toLowerCase().includes(this.filters.site_reference.toLowerCase())
      ) {
        return false;
      }
      if (
        this.filters.asset_serial_no &&
        !String(row.asset_serial_no || '').toLowerCase().includes(this.filters.asset_serial_no.toLowerCase())
      ) {
        return false;
      }
      if (this.filters.case_type && row.case_type !== this.filters.case_type) {
        return false;
      }
      if (this.filters.case_reason && row.case_reason !== this.filters.case_reason) {
        return false;
      }
      if (this.filters.draft_status && row.draft_status !== this.filters.draft_status) {
        return false;
      }
      if (this.filters.stage && row.stage !== this.filters.stage) {
        return false;
      }
      if (
        this.filters.account_name &&
        !String(row.account_name || '').toLowerCase().includes(this.filters.account_name.toLowerCase())
      ) {
        return false;
      }
      if (
        this.filters.converted_case_id &&
        !String(row.converted_case_id || '').toLowerCase().includes(this.filters.converted_case_id.toLowerCase())
      ) {
        return false;
      }
      if (
        this.filters.service_resource &&
        !String(row.service_resource || '').toLowerCase().includes(this.filters.service_resource.toLowerCase())
      ) {
        return false;
      }
      if (this.filters.last_action && row.last_action !== this.filters.last_action) {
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
      pre_registration_number: '',
      site_reference: '',
      asset_serial_no: '',
      case_type: '',
      case_reason: '',
      draft_status: '',
      stage: '',
      account_name: '',
      converted_case_id: '',
      service_resource: '',
      last_action: '',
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
      pre_registration_number: [row.pre_registration_number || ''],
      converted_case_id: [row.converted_case_id || ''],
      last_action: [row.last_action || 'Pending'],
      site_reference: [row.site_reference || '', Validators.required],
      asset_serial_no: [row.asset_serial_no || ''],
      case_type: [row.case_type || 'Under Warranty', Validators.required],
      case_reason: [row.case_reason || 'Corrective Maintenance'],
      draft_status: [row.draft_status || 'New'],
      stage: [row.stage || 'Open'],
      account_name: [row.account_name || ''],
      service_resource: [row.service_resource || ''],
      caller_name: [row.caller_name || ''],
      caller_mobile: [row.caller_mobile || ''],
      complaint_summary: [row.complaint_summary || ''],
      decision_remarks: [row.decision_remarks || ''],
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
      ? this.api.update('pre_registration_cases', this.editingId, payload)
      : this.api.create('pre_registration_cases', payload);

    request$.subscribe({
      next: () => {
        this.saving = false;
        this.editing = false;
        this.message = this.editingId ? 'Pre-Registration Case updated.' : 'Pre-Registration Case created.';
        this.load();
      },
      error: (err) => {
        this.saving = false;
        this.errorMessage = err.error?.error || 'Unable to save pre-registration case.';
      },
    });
  }
}
