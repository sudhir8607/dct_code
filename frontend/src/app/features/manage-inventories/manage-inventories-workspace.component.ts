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

export interface ManageInventoryRecord {
  id?: number;
  name: string;
  part_code: string;
  case_number?: string;
  serial_no?: string;
  product_description?: string;
  type?: string;
  status?: string;
  warehouse?: string;
  delivery_challan?: string;
  engineer?: string;
  created_at?: string;
  updated_at?: string;
}

@Component({
  selector: 'app-manage-inventories-workspace',
  standalone: true,
  imports: [CommonModule, FormsModule, PaginationComponent],
  templateUrl: './manage-inventories-workspace.component.html',
  styleUrl: './manage-inventories-workspace.component.css',
})
export class ManageInventoriesWorkspaceComponent implements OnInit {
  /** From the list master (REPAIR_ITEM_STATUS) */
  get itemStatuses(): string[] {
    return this.lov.labels('REPAIR_ITEM_STATUS');
  }
  private readonly lov = inject(LovService);
  private readonly api = inject(ApiService);
  private readonly entity = 'manage_inventories';

  rows: ManageInventoryRecord[] = [];
  pagination: PaginationMeta = { page: 1, limit: 20, total: 0, totalPages: 1 };
  page = 1;
  limit = 20;
  search = '';
  selectedView = 'All';

  /** From the list master (REPAIR_VIEW) */

  get viewOptions(): string[] {

    return this.lov.labels('REPAIR_VIEW');

  }

  loading = false;
  saving = false;
  error = '';
  success = '';

  showModal = false;
  editingId: number | null = null;
  form: ManageInventoryRecord = this.emptyForm();

  ngOnInit(): void {
    this.loadRows();
  }

  emptyForm(): ManageInventoryRecord {
    return {
      name: '',
      part_code: '',
      case_number: '',
      serial_no: '',
      product_description: '',
      type: '',
      status: 'Under Repair',
      warehouse: '',
      delivery_challan: '',
      engineer: '',
    };
  }

  loadRows(): void {
    this.loading = true;
    this.error = '';
    const query = [this.search, this.selectedView !== 'All' && this.selectedView !== 'Recently Viewed' ? this.selectedView : '']
      .map((v) => v.trim())
      .filter(Boolean)
      .join(' ');

    this.api.list(this.entity, query, this.page, this.limit).subscribe({
      next: (res) => {
        this.rows = (res.data || []) as ManageInventoryRecord[];
        this.pagination = res.pagination || { page: this.page, limit: this.limit, total: this.rows.length, totalPages: 1 };
        this.loading = false;
      },
      error: (err) => {
        this.error = err?.error?.error || 'Failed to load manage inventories';
        this.loading = false;
      },
    });
  }

  onSearch(): void {
    this.page = 1;
    this.loadRows();
  }

  onViewChange(): void {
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

  openEditModal(row: ManageInventoryRecord): void {
    this.editingId = row.id ?? null;
    this.form = {
      name: row.name || '',
      part_code: row.part_code || '',
      case_number: row.case_number || '',
      serial_no: row.serial_no || '',
      product_description: row.product_description || '',
      type: row.type || '',
      status: row.status || 'Under Repair',
      warehouse: row.warehouse || '',
      delivery_challan: row.delivery_challan || '',
      engineer: row.engineer || '',
    };
    this.error = '';
    this.success = '';
    this.showModal = true;
  }

  closeModal(): void {
    this.showModal = false;
  }

  saveRecord(): void {
    if (!this.form.name?.trim() || !this.form.part_code?.trim()) {
      this.error = 'Name and Part Code are required';
      return;
    }

    this.saving = true;
    this.error = '';
    const payload: ManageInventoryRecord = {
      ...this.form,
      name: this.form.name.trim(),
      part_code: this.form.part_code.trim(),
    };

    const req = this.editingId
      ? this.api.update(this.entity, this.editingId, payload as unknown as Record<string, unknown>)
      : this.api.create(this.entity, payload as unknown as Record<string, unknown>);

    req.subscribe({
      next: () => {
        this.saving = false;
        this.showModal = false;
        this.success = this.editingId ? 'Inventory item updated successfully' : 'Inventory item created successfully';
        this.loadRows();
      },
      error: (err) => {
        this.saving = false;
        this.error = err?.error?.error || 'Failed to save inventory item';
      },
    });
  }
}
