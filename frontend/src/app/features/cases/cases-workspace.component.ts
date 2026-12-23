import { Component, OnInit, inject } from '@angular/core';
import { Router } from '@angular/router';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { ApiService } from '../../core/services/api.service';
import { PaginationMeta } from '../../core/models/module.model';
import { PaginationComponent } from '../../shared/components/pagination/pagination.component';
import { LovService } from '../../core/services/lov.service';

@Component({
  selector: 'app-cases-workspace',
  standalone: true,
  imports: [CommonModule, FormsModule, ReactiveFormsModule, PaginationComponent],
  templateUrl: './cases-workspace.component.html',
  styleUrls: ['./cases-workspace.component.css'],
})
export class CasesWorkspaceComponent implements OnInit {
  private readonly lov = inject(LovService);
  private readonly router = inject(Router);
  rows: any[] = [];
  pagination: PaginationMeta = { page: 1, limit: 20, total: 0, totalPages: 1 };
  search = '';
  loading = false;
  saving = false;
  editing = false;
  selectedId: number | null = null;
  error = '';
  form: FormGroup;

  /** From the list master */
  get statuses(): string[] {
    return this.lov.labels('CASE_STATUS');
  }
  get stages(): string[] {
    return this.lov.labels('CASE_STAGE');
  }
  get priorities(): string[] {
    return this.lov.labels('CASE_PRIORITY');
  }
  selected: any = null;

  constructor(private api: ApiService, private fb: FormBuilder) {
    this.form = this.fb.group({
      subject: ['', Validators.required],
      priority: [''],
      status: ['', Validators.required],
      stage: [''],
      description: [''],
      resolution: [''],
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
          this.error = err?.error?.error || err?.error?.error || err?.error?.message || 'Failed to load cases';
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

  /** New cases are opened through Case Registration (asset lookup, warranty, checklist, SCH assignment) */
  openNew(): void {
    this.router.navigate(['/m/case_registration']);
  }

  openEdit(row: any): void {
    this.selectedId = row.id;
    this.selected = row;
    this.form.reset({
      subject: row.subject || '',
      priority: row.priority || '',
      status: row.status || '',
      stage: row.stage || '',
      description: row.description || '',
      resolution: row.resolution || '',
      remarks: row.remarks || '',
    });
    this.error = '';
    this.editing = true;
  }

  cancel(): void {
    this.editing = false;
    this.selected = null;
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
        this.error = err?.error?.error || err?.error?.error || err?.error?.message || 'Failed to save case';
        this.saving = false;
      },
    });
  }
}
