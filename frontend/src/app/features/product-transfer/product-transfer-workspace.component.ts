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

export interface ProductTransferRecord {
  id?: number;
  product_transfer_number: string;
  product_request?: string;
  status?: string;
  destination_warehouse: string;
  source_warehouse: string;
  delivery_date?: string;
  received_date?: string;
  tracking_number?: string;
  created_by?: string;
  created_at?: string;
  updated_at?: string;
}

@Component({
  selector: 'app-product-transfer-workspace',
  standalone: true,
  imports: [CommonModule, FormsModule, PaginationComponent],
  templateUrl: './product-transfer-workspace.component.html',
  styleUrl: './product-transfer-workspace.component.css',
})
export class ProductTransferWorkspaceComponent implements OnInit {
  private readonly lov = inject(LovService);
  private readonly api = inject(ApiService);
  private readonly entity = 'product_transfer';

  rows: ProductTransferRecord[] = [];
  pagination: PaginationMeta = { page: 1, limit: 20, total: 0, totalPages: 1 };
  page = 1;
  limit = 20;

  filterTransferNumber = '';
  filterSourceWarehouse = '';
  filterDestinationWarehouse = '';
  filterProductRequest = '';
  filterStatus = '';

  /** From the list master (TRANSFER_RECEIPT_STATUS) */

  get statusOptions(): string[] {

    return this.lov.labels('TRANSFER_RECEIPT_STATUS');

  }

  loading = false;
  saving = false;
  error = '';
  success = '';

  showModal = false;
  editingId: number | null = null;
  form: ProductTransferRecord = this.emptyForm();

  ngOnInit(): void {
    this.loadRows();
  }

  emptyForm(): ProductTransferRecord {
    return {
      product_transfer_number: '',
      product_request: '',
      status: 'Pending to Received',
      destination_warehouse: '',
      source_warehouse: '',
      delivery_date: '',
      received_date: '',
      tracking_number: '',
      created_by: '',
    };
  }

  loadRows(): void {
    this.loading = true;
    this.error = '';
    const query = [
      this.filterTransferNumber,
      this.filterSourceWarehouse,
      this.filterDestinationWarehouse,
      this.filterProductRequest,
      this.filterStatus,
    ]
      .map((v) => v.trim())
      .filter(Boolean)
      .join(' ');

    this.api.list(this.entity, query, this.page, this.limit).subscribe({
      next: (res) => {
        this.rows = (res.data || []) as ProductTransferRecord[];
        this.pagination = res.pagination || { page: this.page, limit: this.limit, total: this.rows.length, totalPages: 1 };
        this.loading = false;
      },
      error: (err) => {
        this.error = err?.error?.error || 'Failed to load product transfers';
        this.loading = false;
      },
    });
  }

  onSearch(): void {
    this.page = 1;
    this.loadRows();
  }

  onReset(): void {
    this.filterTransferNumber = '';
    this.filterSourceWarehouse = '';
    this.filterDestinationWarehouse = '';
    this.filterProductRequest = '';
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

  openEditModal(row: ProductTransferRecord): void {
    this.editingId = row.id ?? null;
    this.form = {
      product_transfer_number: row.product_transfer_number || '',
      product_request: row.product_request || '',
      status: row.status || 'Pending to Received',
      destination_warehouse: row.destination_warehouse || '',
      source_warehouse: row.source_warehouse || '',
      delivery_date: row.delivery_date || '',
      received_date: row.received_date || '',
      tracking_number: row.tracking_number || '',
      created_by: row.created_by || '',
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
      !this.form.product_transfer_number?.trim() ||
      !this.form.destination_warehouse?.trim() ||
      !this.form.source_warehouse?.trim()
    ) {
      this.error = 'Product Transfer Number, Destination Warehouse, and Source Warehouse are required';
      return;
    }

    this.saving = true;
    this.error = '';
    const payload: ProductTransferRecord = {
      ...this.form,
      product_transfer_number: this.form.product_transfer_number.trim(),
      destination_warehouse: this.form.destination_warehouse.trim(),
      source_warehouse: this.form.source_warehouse.trim(),
      status: this.form.status || 'Pending to Received',
    };

    const req = this.editingId
      ? this.api.update(this.entity, this.editingId, payload as unknown as Record<string, unknown>)
      : this.api.create(this.entity, payload as unknown as Record<string, unknown>);

    req.subscribe({
      next: () => {
        this.saving = false;
        this.showModal = false;
        this.success = this.editingId ? 'Product Transfer updated successfully' : 'Product Transfer created successfully';
        this.loadRows();
      },
      error: (err) => {
        this.saving = false;
        this.error = err?.error?.error || 'Failed to save product transfer';
      },
    });
  }
}
