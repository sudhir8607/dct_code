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

export interface ServiceOrderReturnRecord {
  id?: number;
  service_order_return: string;
  source_location: string;
  destination_location: string;
  status?: string;
  received_quantity?: number;
  return_quantity?: number;
  created_by?: string;
  created_at?: string;
  updated_at?: string;
}

@Component({
  selector: 'app-service-order-return-workspace',
  standalone: true,
  imports: [CommonModule, FormsModule, PaginationComponent],
  templateUrl: './service-order-return-workspace.component.html',
  styleUrl: './service-order-return-workspace.component.css',
})
export class ServiceOrderReturnWorkspaceComponent implements OnInit {
  private readonly lov = inject(LovService);
  private readonly api = inject(ApiService);
  private readonly entity = 'service_order_return';

  rows: ServiceOrderReturnRecord[] = [];
  pagination: PaginationMeta = { page: 1, limit: 20, total: 0, totalPages: 1 };
  page = 1;
  limit = 20;

  filterSoManualId = '';
  filterSourceLocation = '';
  filterDestinationLocation = '';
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
  form: ServiceOrderReturnRecord = this.emptyForm();

  ngOnInit(): void {
    this.loadRows();
  }

  emptyForm(): ServiceOrderReturnRecord {
    return {
      service_order_return: '',
      source_location: '',
      destination_location: '',
      status: 'Pending to Received',
      received_quantity: 0,
      return_quantity: 0,
      created_by: '',
    };
  }

  loadRows(): void {
    this.loading = true;
    this.error = '';
    const query = [
      this.filterSoManualId,
      this.filterSourceLocation,
      this.filterDestinationLocation,
      this.filterStatus,
    ]
      .map((v) => v.trim())
      .filter(Boolean)
      .join(' ');

    this.api.list(this.entity, query, this.page, this.limit).subscribe({
      next: (res) => {
        this.rows = (res.data || []) as ServiceOrderReturnRecord[];
        this.pagination = res.pagination || { page: this.page, limit: this.limit, total: this.rows.length, totalPages: 1 };
        this.loading = false;
      },
      error: (err) => {
        this.error = err?.error?.error || 'Failed to load service order returns';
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
    this.filterSourceLocation = '';
    this.filterDestinationLocation = '';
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

  openEditModal(row: ServiceOrderReturnRecord): void {
    this.editingId = row.id ?? null;
    this.form = {
      service_order_return: row.service_order_return || '',
      source_location: row.source_location || '',
      destination_location: row.destination_location || '',
      status: row.status || 'Pending to Received',
      received_quantity: Number(row.received_quantity ?? 0),
      return_quantity: Number(row.return_quantity ?? 0),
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
      !this.form.service_order_return?.trim() ||
      !this.form.source_location?.trim() ||
      !this.form.destination_location?.trim()
    ) {
      this.error = 'Service Order Return, Source Location, and Destination Location are required';
      return;
    }

    this.saving = true;
    this.error = '';
    const payload: ServiceOrderReturnRecord = {
      ...this.form,
      service_order_return: this.form.service_order_return.trim(),
      source_location: this.form.source_location.trim(),
      destination_location: this.form.destination_location.trim(),
      status: this.form.status || 'Pending to Received',
      received_quantity: Number(this.form.received_quantity ?? 0),
      return_quantity: Number(this.form.return_quantity ?? 0),
    };

    const req = this.editingId
      ? this.api.update(this.entity, this.editingId, payload as unknown as Record<string, unknown>)
      : this.api.create(this.entity, payload as unknown as Record<string, unknown>);

    req.subscribe({
      next: () => {
        this.saving = false;
        this.showModal = false;
        this.success = this.editingId ? 'Service Order Return updated successfully' : 'Service Order Return created successfully';
        this.loadRows();
      },
      error: (err) => {
        this.saving = false;
        this.error = err?.error?.error || 'Failed to save service order return';
      },
    });
  }
}
