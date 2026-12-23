import { CommonModule } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { FormBuilder, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { PaginationMeta } from '../../core/models/module.model';
import { ApiService } from '../../core/services/api.service';
import { PaginationComponent } from '../../shared/components/pagination/pagination.component';
import { LovService } from '../../core/services/lov.service';

@Component({
  selector: 'engage-service-resources-workspace',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, FormsModule, PaginationComponent],
  templateUrl: './service-resources-workspace.component.html',
  styleUrl: './service-resources-workspace.component.css',
})
export class ServiceResourcesWorkspaceComponent implements OnInit {
  private readonly lov = inject(LovService);
  rows: any[] = [];
  filteredRows: any[] = [];
  /** From the list master (RESOURCE_TYPE) */
  get resourceTypes(): string[] {
    return this.lov.labels('RESOURCE_TYPE');
  }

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

  /** Phase 4: link to the engineer's login, area (circle) for auto-assignment, and stock location */
  users: any[] = [];
  circles: any[] = [];
  locations: any[] = [];

  private loadChoices(): void {
    this.api.list('users', '', 1, 500).subscribe({ next: (r: any) => (this.users = (r.data || []).filter((u: any) => Number(u.is_active))) });
    this.api.list('circles', '', 1, 500).subscribe({ next: (r: any) => (this.circles = (r.data || []).filter((c: any) => Number(c.is_active ?? 1))) });
    this.api.list('locations', '', 1, 500).subscribe({ next: (r: any) => (this.locations = r.data || []) });
  }

  circleName(id: any): string {
    return this.circles.find((c) => Number(c.id) === Number(id))?.circle_name || '';
  }

  ngOnInit(): void {
    this.loadChoices();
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
      user_id: [row.user_id ?? null],
      circle_id: [row.circle_id ?? null],
      location_id: [row.location_id ?? null],
      is_vendor: [!!Number(row.is_vendor)],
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
    const v = this.form.value;
    const payload = { ...v, is_vendor: v.is_vendor ? 1 : 0, is_active: v.is_active ? 1 : 0 };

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
