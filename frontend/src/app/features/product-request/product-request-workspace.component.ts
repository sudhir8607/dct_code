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

export interface ProductRequestRecord {
  id?: number;
  product_request_number: string;
  destination_warehouse: string;
  source_warehouse: string;
  status?: string;
  last_modified_by?: string;
  created_at?: string;
  updated_at?: string;
}

@Component({
  selector: 'app-product-request-workspace',
  standalone: true,
  imports: [CommonModule, FormsModule, PaginationComponent],
  templateUrl: './product-request-workspace.component.html',
  styleUrl: './product-request-workspace.component.css',
})
export class ProductRequestWorkspaceComponent implements OnInit {
  private readonly lov = inject(LovService);
  private readonly api = inject(ApiService);
  private readonly entity = 'product_request';

  rows: ProductRequestRecord[] = [];
  pagination: PaginationMeta = { page: 1, limit: 20, total: 0, totalPages: 1 };
  page = 1;
  limit = 20;

  filterPrNumber = '';
  filterSourceWarehouse = '';
  filterDestinationWarehouse = '';
  filterStatus = '';

  /** From the list master (PRODUCT_REQUEST_STATUS) */

  get statusOptions(): string[] {

    return this.lov.labels('PRODUCT_REQUEST_STATUS');

  }

  loading = false;
  saving = false;
  error = '';
  success = '';

  showModal = false;
  editingId: number | null = null;
  form: ProductRequestRecord = this.emptyForm();

  ngOnInit(): void {
    this.loadRows();
  }

  emptyForm(): ProductRequestRecord {
    return {
      product_request_number: '',
      destination_warehouse: '',
      source_warehouse: '',
      status: 'Draft',
      last_modified_by: '',
    };
  }

  loadRows(): void {
    this.loading = true;
    this.error = '';
    const query = [
      this.filterPrNumber,
      this.filterSourceWarehouse,
      this.filterDestinationWarehouse,
      this.filterStatus,
    ]
      .map((v) => v.trim())
      .filter(Boolean)
      .join(' ');

    this.api.list(this.entity, query, this.page, this.limit).subscribe({
      next: (res) => {
        this.rows = (res.data || []) as ProductRequestRecord[];
        this.pagination = res.pagination || { page: this.page, limit: this.limit, total: this.rows.length, totalPages: 1 };
        this.loading = false;
      },
      error: (err) => {
        this.error = err?.error?.error || 'Failed to load product requests';
        this.loading = false;
      },
    });
  }

  onSearch(): void {
    this.page = 1;
    this.loadRows();
  }

  onReset(): void {
    this.filterPrNumber = '';
    this.filterSourceWarehouse = '';
    this.filterDestinationWarehouse = '';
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

  openEditModal(row: ProductRequestRecord): void {
    this.editingId = row.id ?? null;
    this.form = {
      product_request_number: row.product_request_number || '',
      destination_warehouse: row.destination_warehouse || '',
      source_warehouse: row.source_warehouse || '',
      status: row.status || 'Draft',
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
      !this.form.product_request_number?.trim() ||
      !this.form.destination_warehouse?.trim() ||
      !this.form.source_warehouse?.trim()
    ) {
      this.error = 'Product Request Number, Destination Warehouse, and Source Warehouse are required';
      return;
    }

    this.saving = true;
    this.error = '';
    const payload: ProductRequestRecord = {
      ...this.form,
      product_request_number: this.form.product_request_number.trim(),
      destination_warehouse: this.form.destination_warehouse.trim(),
      source_warehouse: this.form.source_warehouse.trim(),
      status: this.form.status || 'Draft',
    };

    const req = this.editingId
      ? this.api.update(this.entity, this.editingId, payload as unknown as Record<string, unknown>)
      : this.api.create(this.entity, payload as unknown as Record<string, unknown>);

    req.subscribe({
      next: () => {
        this.saving = false;
        this.showModal = false;
        this.success = this.editingId ? 'Product Request updated successfully' : 'Product Request created successfully';
        this.loadRows();
      },
      error: (err) => {
        this.saving = false;
        this.error = err?.error?.error || 'Failed to save product request';
      },
    });
  }
}
