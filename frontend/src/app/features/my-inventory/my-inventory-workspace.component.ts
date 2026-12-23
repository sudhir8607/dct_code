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

export interface MyInventoryRecord {
  id?: number;
  part_code: string;
  description: string;
  type?: string;
  total_qty_on_hand?: number;
  total_ok_qty?: number;
  total_faulty_qty?: number;
  total_scrap_qty?: number;
  total_reject_qty?: number;
  total_customer_inventory_qty?: number;
  total_ber_qty?: number;
  serial_number?: string;
  customer_inventory?: string;
  status?: string;
  created_at?: string;
  updated_at?: string;
}

@Component({
  selector: 'app-my-inventory-workspace',
  standalone: true,
  imports: [CommonModule, FormsModule, PaginationComponent],
  templateUrl: './my-inventory-workspace.component.html',
  styleUrl: './my-inventory-workspace.component.css',
})
export class MyInventoryWorkspaceComponent implements OnInit {
  private readonly lov = inject(LovService);
  private readonly api = inject(ApiService);
  private readonly entity = 'my_inventory';

  rows: MyInventoryRecord[] = [];
  pagination: PaginationMeta = { page: 1, limit: 20, total: 0, totalPages: 1 };
  page = 1;
  limit = 20;

  filterPartCode = '';
  filterSerialNumber = '';
  filterDescription = '';
  filterStatus = '';

  /** From the list master (INVENTORY_ITEM_STATUS) */

  get statusOptions(): string[] {

    return this.lov.labels('INVENTORY_ITEM_STATUS');

  }

  loading = false;
  saving = false;
  error = '';
  success = '';

  showModal = false;
  editingId: number | null = null;
  form: MyInventoryRecord = this.emptyForm();

  ngOnInit(): void {
    this.loadRows();
  }

  emptyForm(): MyInventoryRecord {
    return {
      part_code: '',
      description: '',
      type: '',
      total_qty_on_hand: 0,
      total_ok_qty: 0,
      total_faulty_qty: 0,
      total_scrap_qty: 0,
      total_reject_qty: 0,
      total_customer_inventory_qty: 0,
      total_ber_qty: 0,
      serial_number: '',
      customer_inventory: '',
      status: 'Ok',
    };
  }

  loadRows(): void {
    this.loading = true;
    this.error = '';
    const query = [this.filterPartCode, this.filterSerialNumber, this.filterDescription, this.filterStatus]
      .map((v) => v.trim())
      .filter(Boolean)
      .join(' ');

    this.api.list(this.entity, query, this.page, this.limit).subscribe({
      next: (res) => {
        this.rows = (res.data || []) as MyInventoryRecord[];
        this.pagination = res.pagination || { page: this.page, limit: this.limit, total: this.rows.length, totalPages: 1 };
        this.loading = false;
      },
      error: (err) => {
        this.error = err?.error?.error || 'Failed to load my inventory';
        this.loading = false;
      },
    });
  }

  onSearch(): void {
    this.page = 1;
    this.loadRows();
  }

  onReset(): void {
    this.filterPartCode = '';
    this.filterSerialNumber = '';
    this.filterDescription = '';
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

  openEditModal(row: MyInventoryRecord): void {
    this.editingId = row.id ?? null;
    this.form = {
      part_code: row.part_code || '',
      description: row.description || '',
      type: row.type || '',
      total_qty_on_hand: Number(row.total_qty_on_hand ?? 0),
      total_ok_qty: Number(row.total_ok_qty ?? 0),
      total_faulty_qty: Number(row.total_faulty_qty ?? 0),
      total_scrap_qty: Number(row.total_scrap_qty ?? 0),
      total_reject_qty: Number(row.total_reject_qty ?? 0),
      total_customer_inventory_qty: Number(row.total_customer_inventory_qty ?? 0),
      total_ber_qty: Number(row.total_ber_qty ?? 0),
      serial_number: row.serial_number || '',
      customer_inventory: row.customer_inventory || '',
      status: row.status || 'Ok',
    };
    this.error = '';
    this.success = '';
    this.showModal = true;
  }

  closeModal(): void {
    this.showModal = false;
  }

  saveRecord(): void {
    if (!this.form.part_code?.trim() || !this.form.description?.trim()) {
      this.error = 'Part Code and Description are required';
      return;
    }

    this.saving = true;
    this.error = '';
    const payload: MyInventoryRecord = {
      ...this.form,
      part_code: this.form.part_code.trim(),
      description: this.form.description.trim(),
      total_qty_on_hand: Number(this.form.total_qty_on_hand ?? 0),
      total_ok_qty: Number(this.form.total_ok_qty ?? 0),
      total_faulty_qty: Number(this.form.total_faulty_qty ?? 0),
      total_scrap_qty: Number(this.form.total_scrap_qty ?? 0),
      total_reject_qty: Number(this.form.total_reject_qty ?? 0),
      total_customer_inventory_qty: Number(this.form.total_customer_inventory_qty ?? 0),
      total_ber_qty: Number(this.form.total_ber_qty ?? 0),
    };

    const req = this.editingId
      ? this.api.update(this.entity, this.editingId, payload as unknown as Record<string, unknown>)
      : this.api.create(this.entity, payload as unknown as Record<string, unknown>);

    req.subscribe({
      next: () => {
        this.saving = false;
        this.showModal = false;
        this.success = this.editingId ? 'Inventory updated successfully' : 'Inventory created successfully';
        this.loadRows();
      },
      error: (err) => {
        this.saving = false;
        this.error = err?.error?.error || 'Failed to save inventory';
      },
    });
  }
}
