import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormBuilder, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { PaginationMeta } from '../../core/models/module.model';
import { ApiService } from '../../core/services/api.service';
import { PaginationComponent } from '../../shared/components/pagination/pagination.component';

@Component({
  selector: 'engage-service-resources-workspace',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, FormsModule, PaginationComponent],
  templateUrl: './service-resources-workspace.component.html',
  styleUrl: './service-resources-workspace.component.css',
})
export class ServiceResourcesWorkspaceComponent implements OnInit {
  rows: any[] = [];
  filteredRows: any[] = [];
  resourceTypes = ['Technician', 'Dispatcher', 'Crew', 'Agent', 'Asset'];

  filters = {
    name: '',
    user_email: '',
    resource_type: '',
    location_name: '',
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
      this.filters.name ||
      this.filters.user_email ||
      this.filters.location_name ||
      '';

    this.api.list('service_resources', search, page, this.pagination.limit).subscribe({
      next: (res) => {
        this.rows = res.data;
        this.applyClientFilters();
        this.pagination = res.pagination;
      },
      error: (err) => {
        this.errorMessage = err.error?.error || 'Unable to load service resources.';
      },
    });
  }

  applyClientFilters(): void {
    this.filteredRows = this.rows.filter((row) => {
      if (
        this.filters.name &&
        !String(row.name || '').toLowerCase().includes(this.filters.name.toLowerCase())
      ) {
        return false;
      }
      if (
        this.filters.user_email &&
        !String(row.user_email || '').toLowerCase().includes(this.filters.user_email.toLowerCase())
      ) {
        return false;
      }
      if (this.filters.resource_type && row.resource_type !== this.filters.resource_type) {
        return false;
      }
      if (
        this.filters.location_name &&
        !String(row.location_name || '').toLowerCase().includes(this.filters.location_name.toLowerCase())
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
    this.filters = { name: '', user_email: '', resource_type: '', location_name: '' };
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
      name: [row.name || '', Validators.required],
      user_email: [row.user_email || ''],
      resource_type: [row.resource_type || 'Technician', Validators.required],
      location_name: [row.location_name || ''],
      is_active: [row.is_active ?? true],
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
      ? this.api.update('service_resources', this.editingId, payload)
      : this.api.create('service_resources', payload);

    request$.subscribe({
      next: () => {
        this.saving = false;
        this.editing = false;
        this.message = this.editingId ? 'Service Resource updated.' : 'Service Resource created.';
        this.load();
      },
      error: (err) => {
        this.saving = false;
        this.errorMessage = err.error?.error || 'Unable to save service resource.';
      },
    });
  }
}
