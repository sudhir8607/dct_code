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

export interface WarehouseRecord {
  id?: number;
  warehouse_name: string;
  warehouse_type: string;
  legal_entity_name?: string;
  owner?: string;
  parent_location_name?: string;
  created_at?: string;
  updated_at?: string;
}

@Component({
  selector: 'app-warehouse-workspace',
  standalone: true,
  imports: [CommonModule, FormsModule, PaginationComponent],
  templateUrl: './warehouse-workspace.component.html',
  styleUrl: './warehouse-workspace.component.css',
})
export class WarehouseWorkspaceComponent implements OnInit {
  private readonly lov = inject(LovService);
  private readonly api = inject(ApiService);
  private readonly entity = 'warehouse';

  rows: WarehouseRecord[] = [];
  pagination: PaginationMeta = { page: 1, limit: 20, total: 0, totalPages: 1 };
  page = 1;
  limit = 20;

  filterWarehouseName = '';
  filterType = '';
  filterLegalEntity = '';
  filterOwner = '';
  filterParentLocation = '';

  /** From the list master (WAREHOUSE_TYPE) */

  get typeOptions(): string[] {

    return this.lov.labels('WAREHOUSE_TYPE');

  }

  loading = false;
  saving = false;
  error = '';
  success = '';

  showModal = false;
  editingId: number | null = null;
  form: WarehouseRecord = this.emptyForm();

  ngOnInit(): void {
    this.loadRows();
  }

  emptyForm(): WarehouseRecord {
    return {
      warehouse_name: '',
      warehouse_type: 'Warehouse',
      legal_entity_name: '',
      owner: '',
      parent_location_name: '',
    };
  }

  loadRows(): void {
    this.loading = true;
    this.error = '';
    const query = [
      this.filterWarehouseName,
      this.filterType,
      this.filterLegalEntity,
      this.filterOwner,
      this.filterParentLocation,
    ]
      .map((v) => v.trim())
      .filter(Boolean)
      .join(' ');

    this.api.list(this.entity, query, this.page, this.limit).subscribe({
      next: (res) => {
        this.rows = (res.data || []) as WarehouseRecord[];
        this.pagination = res.pagination || { page: this.page, limit: this.limit, total: this.rows.length, totalPages: 1 };
        this.loading = false;
      },
      error: (err) => {
        this.error = err?.error?.error || 'Failed to load warehouses';
        this.loading = false;
      },
    });
  }

  onSearch(): void {
    this.page = 1;
    this.loadRows();
  }

  onReset(): void {
    this.filterWarehouseName = '';
    this.filterType = '';
    this.filterLegalEntity = '';
    this.filterOwner = '';
    this.filterParentLocation = '';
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

  openEditModal(row: WarehouseRecord): void {
    this.editingId = row.id ?? null;
    this.form = {
      warehouse_name: row.warehouse_name || '',
      warehouse_type: row.warehouse_type || 'Warehouse',
      legal_entity_name: row.legal_entity_name || '',
      owner: row.owner || '',
      parent_location_name: row.parent_location_name || '',
    };
    this.error = '';
    this.success = '';
    this.showModal = true;
  }

  closeModal(): void {
    this.showModal = false;
  }

  saveRecord(): void {
    if (!this.form.warehouse_name?.trim() || !this.form.warehouse_type?.trim()) {
      this.error = 'Warehouse Name and Warehouse Type are required';
      return;
    }

    this.saving = true;
    this.error = '';
    const payload: WarehouseRecord = {
      ...this.form,
      warehouse_name: this.form.warehouse_name.trim(),
      warehouse_type: this.form.warehouse_type.trim(),
    };

    const req = this.editingId
      ? this.api.update(this.entity, this.editingId, payload as unknown as Record<string, unknown>)
      : this.api.create(this.entity, payload as unknown as Record<string, unknown>);

    req.subscribe({
      next: () => {
        this.saving = false;
        this.showModal = false;
        this.success = this.editingId ? 'Warehouse updated successfully' : 'Warehouse created successfully';
        this.loadRows();
      },
      error: (err) => {
        this.saving = false;
        this.error = err?.error?.error || 'Failed to save warehouse';
      },
    });
  }
}
