import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormBuilder, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { PaginationMeta } from '../../core/models/module.model';
import { ApiService } from '../../core/services/api.service';
import { PaginationComponent } from '../../shared/components/pagination/pagination.component';

@Component({
  selector: 'engage-ssa-workspace',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, FormsModule, PaginationComponent],
  templateUrl: './ssa-workspace.component.html',
  styleUrl: './ssa-workspace.component.css',
})
export class SsaWorkspaceComponent implements OnInit {
  rows: any[] = [];
  filteredRows: any[] = [];
  circleOptions: string[] = [];

  filters = {
    name: '',
    circle_name: '',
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
    this.loadCircles();
    this.load();
  }

  loadCircles(): void {
    this.api.list('circles', '', 1, 500).subscribe({
      next: (res) => {
        this.circleOptions = res.data
          .map((c) => c.circle_name || c.name)
          .filter((v): v is string => Boolean(v));
      },
    });
  }

  load(page = this.pagination.page): void {
    const search = this.filters.name || this.filters.circle_name || '';

    this.api.list('ssa', search, page, this.pagination.limit).subscribe({
      next: (res) => {
        this.rows = res.data;
        this.applyClientFilters();
        this.pagination = res.pagination;
      },
      error: (err) => {
        this.errorMessage = err.error?.error || 'Unable to load SSA records.';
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
        this.filters.circle_name &&
        !String(row.circle_name || '').toLowerCase().includes(this.filters.circle_name.toLowerCase())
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
    this.filters = { name: '', circle_name: '' };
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
      name: [row.name || '', Validators.required],
      circle_name: [row.circle_name || '', Validators.required],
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
      ? this.api.update('ssa', this.editingId, payload)
      : this.api.create('ssa', payload);

    request$.subscribe({
      next: () => {
        this.saving = false;
        this.editing = false;
        this.message = this.editingId ? 'SSA updated.' : 'SSA created.';
        this.load();
      },
      error: (err) => {
        this.saving = false;
        this.errorMessage = err.error?.error || 'Unable to save SSA.';
      },
    });
  }
}
