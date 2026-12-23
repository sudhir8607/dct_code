import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../../core/services/api.service';
import { PaginationComponent } from '../../shared/components/pagination/pagination.component';
import { LovService } from '../../core/services/lov.service';

interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface MslRequestRecord {
  id?: number;
  name: string;
  warehouse: string;
  status?: string;
  remarks?: string;
  created_at?: string;
  updated_at?: string;
}

@Component({
  selector: 'app-msl-request-workspace',
  standalone: true,
  imports: [CommonModule, FormsModule, PaginationComponent],
  templateUrl: './msl-request-workspace.component.html',
  styleUrl: './msl-request-workspace.component.css',
})
export class MslRequestWorkspaceComponent implements OnInit {
  private readonly lov = inject(LovService);
  private readonly api = inject(ApiService);
  private readonly entity = 'msl_request';

  rows: MslRequestRecord[] = [];
  pagination: PaginationMeta = { page: 1, limit: 20, total: 0, totalPages: 1 };
  page = 1;
  limit = 20;

  filterManualId = '';
  filterWarehouse = '';
  filterStatus = '';

  loading = false;
  saving = false;
  error = '';
  success = '';

  showModal = false;
  editingId: number | null = null;
  form: MslRequestRecord = this.emptyForm();

  /** From the list master (MSL_STATUS) */

  get statusOptions(): string[] {

    return this.lov.labels('MSL_STATUS');

  }

  ngOnInit(): void {
    this.loadRows();
  }

  emptyForm(): MslRequestRecord {
    return {
      name: '',
      warehouse: '',
      status: 'Draft',
      remarks: '',
    };
  }

  loadRows(): void {
    this.loading = true;
    this.error = '';
    const query = [this.filterManualId, this.filterWarehouse, this.filterStatus]
      .map((v) => v.trim())
      .filter(Boolean)
      .join(' ');

    this.api.list(this.entity, query, this.page, this.limit).subscribe({
      next: (res) => {
        this.rows = (res.data || []) as MslRequestRecord[];
        this.pagination = res.pagination || { page: this.page, limit: this.limit, total: this.rows.length, totalPages: 1 };
        this.loading = false;
      },
      error: (err) => {
        this.error = err?.error?.error || 'Failed to load MSL requests';
        this.loading = false;
      },
    });
  }

  onSearch(): void {
    this.page = 1;
    this.loadRows();
  }

  onReset(): void {
    this.filterManualId = '';
    this.filterWarehouse = '';
    this.filterStatus = '';
    this.page = 1;
    this.loadRows();
  }

  onPageChange(newPage: number): void {
    this.page = newPage;
    this.loadRows();
  }

  onLimitChange(newLimit: number): void {
    this.limit = newLimit;
    this.page = 1;
    this.loadRows();
  }

  openCreateModal(): void {
    this.editingId = null;
    this.form = this.emptyForm();
    this.error = '';
    this.success = '';
    this.showModal = true;
  }

  openEditModal(row: MslRequestRecord): void {
    this.editingId = row.id ?? null;
    this.form = {
      name: row.name || '',
      warehouse: row.warehouse || '',
      status: row.status || 'Draft',
      remarks: row.remarks || '',
    };
    this.error = '';
    this.success = '';
    this.showModal = true;
  }

  closeModal(): void {
    this.showModal = false;
  }

  saveRecord(): void {
    if (!this.form.name?.trim() || !this.form.warehouse?.trim()) {
      this.error = 'Name and Warehouse are required';
      return;
    }

    this.saving = true;
    this.error = '';
    const payload: MslRequestRecord = {
      ...this.form,
      name: this.form.name.trim(),
      warehouse: this.form.warehouse.trim(),
      status: this.form.status || 'Draft',
    };

    const req = this.editingId
      ? this.api.update(this.entity, this.editingId, payload as unknown as Record<string, unknown>)
      : this.api.create(this.entity, payload as unknown as Record<string, unknown>);

    req.subscribe({
      next: () => {
        this.saving = false;
        this.showModal = false;
        this.success = this.editingId ? 'MSL Request updated successfully' : 'MSL Request created successfully';
        this.loadRows();
      },
      error: (err) => {
        this.saving = false;
        this.error = err?.error?.error || 'Failed to save MSL Request';
      },
    });
  }
}
