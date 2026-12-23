import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { ApiService } from '../../core/services/api.service';
import { PaginationMeta } from '../../core/models/module.model';
import { PaginationComponent } from '../../shared/components/pagination/pagination.component';
import { LovService } from '../../core/services/lov.service';

@Component({
  selector: 'app-opportunities-workspace',
  standalone: true,
  imports: [CommonModule, FormsModule, ReactiveFormsModule, PaginationComponent],
  templateUrl: './opportunities-workspace.component.html',
  styleUrls: ['./opportunities-workspace.component.css'],
})
export class OpportunitiesWorkspaceComponent implements OnInit {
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

  /** From the list master (OPPORTUNITY_STAGE) */

  get stages(): string[] {

    return this.lov.labels('OPPORTUNITY_STAGE');

  }
  /** From the list master (FORECAST_CATEGORY) */
  get forecastCategories(): string[] {
    return this.lov.labels('FORECAST_CATEGORY');
  }

  constructor(private api: ApiService, private fb: FormBuilder) {
    this.form = this.fb.group({
      opportunity_name: ['', Validators.required],
      account_id: [null],
      stage: ['Proposed/Price Quote'],
      close_date: [''],
      forecast_category: ['Pipeline'],
      amount: [0],
    });
  }

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading = true;
    this.error = '';
    this.api
      .list('opportunities', this.search, this.pagination.page, this.pagination.limit)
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
          this.error = err?.error?.error || err?.error?.message || 'Failed to load opportunities';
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
      opportunity_name: '',
      account_id: null,
      stage: 'Proposed/Price Quote',
      close_date: '',
      forecast_category: 'Pipeline',
      amount: 0,
    });
    this.error = '';
    this.editing = true;
  }

  openEdit(row: any): void {
    this.selectedId = row.id;
    this.form.patchValue({
      opportunity_name: row.opportunity_name || row.name || '',
      account_id: row.account_id ?? null,
      stage: row.stage || 'Proposed/Price Quote',
      close_date: row.close_date || '',
      forecast_category: row.forecast_category || 'Pipeline',
      amount: row.amount ?? 0,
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
      ? this.api.update('opportunities', this.selectedId, payload)
      : this.api.create('opportunities', payload);

    req.subscribe({
      next: () => {
        this.saving = false;
        this.editing = false;
        this.selectedId = null;
        this.load();
      },
      error: (err: any) => {
        this.error = err?.error?.error || err?.error?.message || 'Failed to save opportunity';
        this.saving = false;
      },
    });
  }
}
