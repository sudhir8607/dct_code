import { CommonModule } from '@angular/common';
import { Component, OnDestroy, OnInit, inject } from '@angular/core';
import { FormBuilder, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { Subscription } from 'rxjs';
import { FieldDef, ModuleDef, PaginationMeta } from '../../../core/models/module.model';
import { ApiService } from '../../../core/services/api.service';
import { LovService } from '../../../core/services/lov.service';
import { findModule } from '../../../features/modules.registry';
import { PaginationComponent } from '../pagination/pagination.component';

@Component({
  selector: 'engage-crud-workspace',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, FormsModule, PaginationComponent],
  templateUrl: './crud-workspace.component.html',
  styleUrl: './crud-workspace.component.css',
})
export class CrudWorkspaceComponent implements OnInit, OnDestroy {
  module?: ModuleDef;
  rows: any[] = [];
  columns: string[] = [];
  editing = false;
  editingId: number | null = null;
  form!: FormGroup;
  search = '';
  message = '';
  errorMessage = '';
  saving = false;
  pagination: PaginationMeta = { page: 1, limit: 20, total: 0, totalPages: 1 };
  private routeSub?: Subscription;

  private readonly lov = inject(LovService);

  /** Dropdown values: from the list master when the field names a list, else the field's own fixed choices */
  itemsFor(f: FieldDef) {
    return f.lov ? this.lov.items(f.lov) : [];
  }

  optionsFor(f: FieldDef): string[] {
    return f.lov ? this.lov.labels(f.lov) : f.options || [];
  }

  constructor(
    private readonly route: ActivatedRoute,
    private readonly api: ApiService,
    private readonly fb: FormBuilder
  ) {}

  ngOnInit(): void {
    this.routeSub = this.route.paramMap.subscribe((params) => {
      const entity = params.get('entity') || '';
      const mod = findModule(entity);
      this.module = mod;
      this.editing = false;
      this.search = '';
      this.message = '';
      if (mod) {
        this.columns = ['id', ...mod.fields.slice(0, 5).map((f) => f.key)];
        this.pagination.page = 1;
        this.load();
      } else {
        this.rows = [];
        this.columns = [];
        this.message = `Unknown module: ${entity}`;
      }
    });
  }

  ngOnDestroy(): void {
    this.routeSub?.unsubscribe();
  }

  get currentFields(): FieldDef[] {
    return this.module?.fields ?? [];
  }

  load(page = this.pagination.page): void {
    if (!this.module) return;
    this.api.list(this.module.key, this.search, page, this.pagination.limit).subscribe({
      next: (res) => {
        this.rows = res.data;
        this.pagination = res.pagination;
      },
      error: (err) => {
        this.errorMessage = err.error?.error || 'Unable to load records. Check API and database.';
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

  private buildForm(row: any): FormGroup {
    const controls: Record<string, any> = {};
    for (const f of this.currentFields) {
      const initial = f.type === 'checkbox' ? Boolean(row[f.key]) : (row[f.key] ?? '');
      controls[f.key] = [initial, f.required ? Validators.required : []];
    }
    return this.fb.group(controls);
  }

  save(): void {
    if (!this.module) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.errorMessage = 'Please complete the required fields.';
      return;
    }

    this.saving = true;
    this.errorMessage = '';
    const req$ = this.editingId
      ? this.api.update(this.module.key, this.editingId, this.form.value)
      : this.api.create(this.module.key, this.form.value);

    req$.subscribe({
      next: () => {
        this.saving = false;
        this.editing = false;
        this.message = 'Record saved successfully.';
        this.load();
      },
      error: (err) => {
        this.saving = false;
        const detail = err.error?.detail ? ` (${err.error.detail})` : '';
        this.errorMessage = (err.error?.error || 'Save failed. Please check the entered values.') + detail;
      },
    });
  }

  display(row: any, key: string): string {
    const v = row[key];
    if (v === null || v === undefined || v === '') return '—';
    const field = this.currentFields.find((f) => f.key === key);
    if (field?.type === 'checkbox') {
      return v ? 'True' : 'False';
    }
    return String(v);
  }
}
