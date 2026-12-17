import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormBuilder, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { PaginationMeta } from '../../core/models/module.model';
import { ApiService } from '../../core/services/api.service';
import { PaginationComponent } from '../../shared/components/pagination/pagination.component';

@Component({
  selector: 'engage-reports-workspace',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, FormsModule, PaginationComponent],
  templateUrl: './reports-workspace.component.html',
  styleUrl: './reports-workspace.component.css',
})
export class ReportsWorkspaceComponent implements OnInit {
  rows: any[] = [];
  filteredRows: any[] = [];
  activeTab: 'execute' | 'download' = 'execute';

  filters = {
    report_name: '',
    description: '',
  };

  editing = false;
  editingId: number | null = null;
  executeModalOpen = false;
  selectedReport: any = null;
  executeFromDate = '';
  executeToDate = '';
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
    const search = this.filters.report_name || this.filters.description || '';

    this.api.list('reports', search, page, this.pagination.limit).subscribe({
      next: (res) => {
        this.rows = res.data;
        this.applyClientFilters();
        this.pagination = res.pagination;
      },
      error: (err) => {
        this.errorMessage = err.error?.error || 'Unable to load reports.';
      },
    });
  }

  applyClientFilters(): void {
    this.filteredRows = this.rows.filter((row) => {
      if (
        this.filters.report_name &&
        !String(row.report_name || '').toLowerCase().includes(this.filters.report_name.toLowerCase())
      ) {
        return false;
      }
      if (
        this.filters.description &&
        !String(row.description || '').toLowerCase().includes(this.filters.description.toLowerCase())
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
    this.filters = { report_name: '', description: '' };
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

  openExecuteModal(row: any): void {
    this.selectedReport = row;
    this.executeFromDate = '';
    this.executeToDate = '';
    this.executeModalOpen = true;
  }

  fetchReport(): void {
    if (!this.selectedReport) return;
    const now = new Date().toISOString();
    this.api.update('reports', this.selectedReport.id, { last_executed_at: now }).subscribe({
      next: () => {
        this.executeModalOpen = false;
        this.message = `Report "${this.selectedReport.report_name}" executed successfully.`;
        this.load();
      },
      error: (err) => {
        this.executeModalOpen = false;
        this.errorMessage = err.error?.error || 'Unable to execute report.';
      },
    });
  }

  buildForm(row: any): FormGroup {
    return this.fb.group({
      report_name: [row.report_name || '', Validators.required],
      description: [row.description || ''],
      query_key: [row.query_key || ''],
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
      ? this.api.update('reports', this.editingId, payload)
      : this.api.create('reports', payload);

    request$.subscribe({
      next: () => {
        this.saving = false;
        this.editing = false;
        this.message = this.editingId ? 'Report updated.' : 'Report created.';
        this.load();
      },
      error: (err) => {
        this.saving = false;
        this.errorMessage = err.error?.error || 'Unable to save report.';
      },
    });
  }
}
