import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { ApiService } from '../../core/services/api.service';
import { PaginationMeta } from '../../core/models/module.model';
import { PaginationComponent } from '../../shared/components/pagination/pagination.component';

@Component({
  selector: 'app-workflow-workspace',
  standalone: true,
  imports: [CommonModule, FormsModule, ReactiveFormsModule, PaginationComponent],
  templateUrl: './workflow-workspace.component.html',
  styleUrls: ['./workflow-workspace.component.css'],
})
export class WorkflowWorkspaceComponent implements OnInit {
  rows: any[] = [];
  pagination: PaginationMeta = { page: 1, limit: 10, total: 0, totalPages: 1 };
  search = '';
  loading = false;
  saving = false;
  editing = false;
  selectedId: number | null = null;
  error = '';
  form: FormGroup;

  constructor(private api: ApiService, private fb: FormBuilder) {
    this.form = this.fb.group({
      workflow_code: ['', Validators.required],
      object_type: ['', Validators.required],
      stage_code: ['', Validators.required],
      stage_name: ['', Validators.required],
      sequence_no: [1],
      is_mandatory: [false],
      is_active: [true],
    });
  }

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading = true;
    this.error = '';
    this.api
      .list('workflow', this.search, this.pagination.page, this.pagination.limit)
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
          this.error = err?.error?.message || 'Failed to load workflow rules';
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
      workflow_code: '',
      object_type: '',
      stage_code: '',
      stage_name: '',
      sequence_no: 1,
      is_mandatory: false,
      is_active: true,
    });
    this.error = '';
    this.editing = true;
  }

  openEdit(row: any): void {
    this.selectedId = row.id;
    this.form.patchValue({
      workflow_code: row.workflow_code || '',
      object_type: row.object_type || '',
      stage_code: row.stage_code || '',
      stage_name: row.stage_name || '',
      sequence_no: row.sequence_no ?? 1,
      is_mandatory: !!row.is_mandatory,
      is_active: row.is_active !== 0 && row.is_active !== false,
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
      return;
    }
    this.saving = true;
    this.error = '';
    const payload = this.form.value;
    const req = this.selectedId
      ? this.api.update('workflow', this.selectedId, payload)
      : this.api.create('workflow', payload);

    req.subscribe({
      next: () => {
        this.saving = false;
        this.editing = false;
        this.selectedId = null;
        this.load();
      },
      error: (err: any) => {
        this.error = err?.error?.message || 'Failed to save workflow rule';
        this.saving = false;
      },
    });
  }

  toggleActive(row: any): void {
    this.api
      .update('workflow', row.id, {
        ...row,
        is_active: !row.is_active,
      })
      .subscribe({
        next: () => this.load(),
        error: (err: any) => {
          this.error = err?.error?.message || 'Failed to update status';
        },
      });
  }
}
