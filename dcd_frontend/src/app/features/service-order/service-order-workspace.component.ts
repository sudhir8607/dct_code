import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../../core/services/api.service';
import { PaginationComponent } from '../../shared/components/pagination/pagination.component';

interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface ServiceOrderRecord {
  id?: number;
  service_order_number: string;
  repair_center: string;
  warehouse: string;
  total_item?: number;
  last_modified_by?: string;
  created_at?: string;
  updated_at?: string;
}

@Component({
  selector: 'app-service-order-workspace',
  standalone: true,
  imports: [CommonModule, FormsModule, PaginationComponent],
  templateUrl: './service-order-workspace.component.html',
  styleUrl: './service-order-workspace.component.css',
})
export class ServiceOrderWorkspaceComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly entity = 'service_order';

  rows: ServiceOrderRecord[] = [];
  pagination: PaginationMeta = { page: 1, limit: 20, total: 0, totalPages: 1 };
  page = 1;
  limit = 20;

  filterSoManualId = '';
  filterWarehouse = '';
  filterRepairLocation = '';

  loading = false;
  saving = false;
  error = '';
  success = '';

  showModal = false;
  editingId: number | null = null;
  form: ServiceOrderRecord = this.emptyForm();

  ngOnInit(): void {
    this.loadRows();
  }

  emptyForm(): ServiceOrderRecord {
    return {
      service_order_number: '',
      repair_center: '',
      warehouse: '',
      total_item: 0,
      last_modified_by: '',
    };
  }

  loadRows(): void {
    this.loading = true;
    this.error = '';
    const query = [this.filterSoManualId, this.filterWarehouse, this.filterRepairLocation]
      .map((v) => v.trim())
      .filter(Boolean)
      .join(' ');

    this.api.list(this.entity, query, this.page, this.limit).subscribe({
      next: (res) => {
        this.rows = (res.data || []) as ServiceOrderRecord[];
        this.pagination = res.pagination || { page: this.page, limit: this.limit, total: this.rows.length, totalPages: 1 };
        this.loading = false;
      },
      error: (err) => {
        this.error = err?.error?.error || 'Failed to load service orders';
        this.loading = false;
      },
    });
  }

  onSearch(): void {
    this.page = 1;
    this.loadRows();
  }

  onReset(): void {
    this.filterSoManualId = '';
    this.filterWarehouse = '';
    this.filterRepairLocation = '';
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

  openEditModal(row: ServiceOrderRecord): void {
    this.editingId = row.id ?? null;
    this.form = {
      service_order_number: row.service_order_number || '',
      repair_center: row.repair_center || '',
      warehouse: row.warehouse || '',
      total_item: Number(row.total_item ?? 0),
      last_modified_by: row.last_modified_by || '',
    };
    this.error = '';
    this.success = '';
    this.showModal = true;
  }

  closeModal(): void {
    this.showModal = false;
  }

  saveRecord(): void {
    if (
      !this.form.service_order_number?.trim() ||
      !this.form.repair_center?.trim() ||
      !this.form.warehouse?.trim()
    ) {
      this.error = 'Service Order Number, Repair Center, and Warehouse are required';
      return;
    }

    this.saving = true;
    this.error = '';
    const payload: ServiceOrderRecord = {
      ...this.form,
      service_order_number: this.form.service_order_number.trim(),
      repair_center: this.form.repair_center.trim(),
      warehouse: this.form.warehouse.trim(),
      total_item: Number(this.form.total_item ?? 0),
    };

    const req = this.editingId
      ? this.api.update(this.entity, this.editingId, payload as unknown as Record<string, unknown>)
      : this.api.create(this.entity, payload as unknown as Record<string, unknown>);

    req.subscribe({
      next: () => {
        this.saving = false;
        this.showModal = false;
        this.success = this.editingId ? 'Service Order updated successfully' : 'Service Order created successfully';
        this.loadRows();
      },
      error: (err) => {
        this.saving = false;
        this.error = err?.error?.error || 'Failed to save service order';
      },
    });
  }
}
