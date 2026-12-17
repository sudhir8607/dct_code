import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormBuilder, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { PaginationMeta } from '../../core/models/module.model';
import { ApiService } from '../../core/services/api.service';
import { PaginationComponent } from '../../shared/components/pagination/pagination.component';

@Component({
  selector: 'engage-quote-templates-workspace',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, FormsModule, PaginationComponent],
  templateUrl: './quote-templates-workspace.component.html',
  styleUrl: './quote-templates-workspace.component.css',
})
export class QuoteTemplatesWorkspaceComponent implements OnInit {
  rows: any[] = [];
  search = '';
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
    this.api.list('quote_templates', this.search, page, this.pagination.limit).subscribe({
      next: (res) => {
        this.rows = res.data;
        this.pagination = res.pagination;
      },
      error: (err) => {
        this.errorMessage = err.error?.error || 'Unable to load quote templates.';
      },
    });
  }

  onSearch(): void {
    this.load(1);
  }

  onReset(): void {
    this.search = '';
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

  toggleStatus(row: any): void {
    const nextActive = row.is_active === false ? true : false;
    this.api.update('quote_templates', row.id, { is_active: nextActive }).subscribe({
      next: () => {
        this.message = `Template "${row.name}" ${nextActive ? 'enabled' : 'disabled'}.`;
        this.load();
      },
      error: (err) => {
        this.errorMessage = err.error?.error || 'Unable to update template status.';
      },
    });
  }

  buildForm(row: any): FormGroup {
    return this.fb.group({
      name: [row.name || '', Validators.required],
      terms_and_conditions: [row.terms_and_conditions || ''],
      is_active: [row.is_active ?? true],
      created_by: [row.created_by || ''],
      modified_by: [row.modified_by || ''],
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
      ? this.api.update('quote_templates', this.editingId, payload)
      : this.api.create('quote_templates', payload);

    request$.subscribe({
      next: () => {
        this.saving = false;
        this.editing = false;
        this.message = this.editingId ? 'Quote template updated.' : 'Quote template created.';
        this.load();
      },
      error: (err) => {
        this.saving = false;
        this.errorMessage = err.error?.error || 'Unable to save quote template.';
      },
    });
  }
}
