import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormBuilder, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { PaginationMeta } from '../../core/models/module.model';
import { ApiService } from '../../core/services/api.service';
import { PaginationComponent } from '../../shared/components/pagination/pagination.component';

@Component({
  selector: 'engage-sites-workspace',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, FormsModule, PaginationComponent],
  templateUrl: './sites-workspace.component.html',
  styleUrl: './sites-workspace.component.css',
})
export class SitesWorkspaceComponent implements OnInit {
  rows: any[] = [];
  filteredRows: any[] = [];

  filters = {
    site_name: '',
    site_id: '',
    infra_id: '',
    account_name: '',
    circle_name: '',
    legal_entity: '',
    customer: '',
    indus_id: '',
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
      this.filters.site_name ||
      this.filters.site_id ||
      this.filters.infra_id ||
      this.filters.account_name ||
      this.filters.circle_name ||
      this.filters.customer ||
      '';

    this.api.list('sites', search, page, this.pagination.limit).subscribe({
      next: (res) => {
        this.rows = res.data;
        this.applyClientFilters();
        this.pagination = res.pagination;
      },
      error: (err) => {
        this.errorMessage = err.error?.error || 'Unable to load sites.';
      },
    });
  }

  applyClientFilters(): void {
    this.filteredRows = this.rows.filter((row) => {
      if (
        this.filters.site_name &&
        !String(row.site_name || '').toLowerCase().includes(this.filters.site_name.toLowerCase())
      ) {
        return false;
      }
      if (
        this.filters.site_id &&
        !String(row.site_id || '').toLowerCase().includes(this.filters.site_id.toLowerCase())
      ) {
        return false;
      }
      if (
        this.filters.infra_id &&
        !String(row.infra_id || '').toLowerCase().includes(this.filters.infra_id.toLowerCase())
      ) {
        return false;
      }
      if (
        this.filters.account_name &&
        !String(row.account_name || '').toLowerCase().includes(this.filters.account_name.toLowerCase())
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
        this.filters.legal_entity &&
        !String(row.legal_entity || '').toLowerCase().includes(this.filters.legal_entity.toLowerCase())
      ) {
        return false;
      }
      if (
        this.filters.customer &&
        !String(row.customer || '').toLowerCase().includes(this.filters.customer.toLowerCase())
      ) {
        return false;
      }
      if (
        this.filters.indus_id &&
        !String(row.indus_id || '').toLowerCase().includes(this.filters.indus_id.toLowerCase())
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
      site_name: '',
      site_id: '',
      infra_id: '',
      account_name: '',
      circle_name: '',
      legal_entity: '',
      customer: '',
      indus_id: '',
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
      is_active: [row.is_active === undefined || row.is_active === null ? true : !!row.is_active],
      site_id: [row.site_id || '', Validators.required],
      site_name: [row.site_name || '', Validators.required],
      infra_id: [row.infra_id || ''],
      indus_id: [row.indus_id || ''],
      account_name: [row.account_name || ''],
      circle_name: [row.circle_name || ''],
      ssa_name: [row.ssa_name || ''],
      district: [row.district || ''],
      customer: [row.customer || ''],
      legal_entity: [row.legal_entity || ''],
      site_address: [row.site_address || ''],
      site_description: [row.site_description || ''],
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
      ? this.api.update('sites', this.editingId, payload)
      : this.api.create('sites', payload);

    request$.subscribe({
      next: () => {
        this.saving = false;
        this.editing = false;
        this.message = this.editingId ? 'Site updated.' : 'Site created.';
        this.load();
      },
      error: (err) => {
        this.saving = false;
        this.errorMessage = err.error?.error || 'Unable to save site.';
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
      ? `File "${this.selectedFileName}" queued for bulk upload.`
      : 'No file selected.';
  }
}
