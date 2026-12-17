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

export interface InventoryMgmtPlanningRecord {
  id?: number;
  part_code: string;
  product_description: string;
  product_type?: string;
  product_family?: string;
  product_sub_family?: string;
  qty_on_hand?: number;
  qty_ok?: number;
  qty_faulty?: number;
  created_at?: string;
  updated_at?: string;
}

@Component({
  selector: 'app-inventory-mgmt-planning-workspace',
  standalone: true,
  imports: [CommonModule, FormsModule, PaginationComponent],
  templateUrl: './inventory-mgmt-planning-workspace.component.html',
  styleUrl: './inventory-mgmt-planning-workspace.component.css',
})
export class InventoryMgmtPlanningWorkspaceComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly entity = 'inventory_mgmt_planning';

  activeTab: 'summary' | 'threshold' | 'planning' = 'summary';
  rows: InventoryMgmtPlanningRecord[] = [];
  pagination: PaginationMeta = { page: 1, limit: 20, total: 0, totalPages: 1 };
  page = 1;
  limit = 20;
  search = '';
  loading = false;
  saving = false;
  error = '';
  success = '';

  showModal = false;
  editingId: number | null = null;
  form: InventoryMgmtPlanningRecord = this.emptyForm();

  ngOnInit(): void {
    this.loadRows();
  }

  emptyForm(): InventoryMgmtPlanningRecord {
    return {
      part_code: '',
      product_description: '',
      product_type: '',
      product_family: '',
      product_sub_family: '',
      qty_on_hand: 0,
      qty_ok: 0,
      qty_faulty: 0,
    };
  }

  setTab(tab: 'summary' | 'threshold' | 'planning'): void {
    this.activeTab = tab;
  }

  loadRows(): void {
    this.loading = true;
    this.error = '';
    this.api.list(this.entity, this.search, this.page, this.limit).subscribe({
      next: (res) => {
        this.rows = res.data || [];
        this.pagination = res.pagination || { page: this.page, limit: this.limit, total: this.rows.length, totalPages: 1 };
        this.loading = false;
      },
      error: (err) => {
        this.error = err?.error?.error || 'Failed to load inventory planning records';
        this.loading = false;
      },
    });
  }

  onSearch(): void {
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

  openEditModal(row: InventoryMgmtPlanningRecord): void {
    this.editingId = row.id ?? null;
    this.form = {
      part_code: row.part_code || '',
      product_description: row.product_description || '',
      product_type: row.product_type || '',
      product_family: row.product_family || '',
      product_sub_family: row.product_sub_family || '',
      qty_on_hand: Number(row.qty_on_hand ?? 0),
      qty_ok: Number(row.qty_ok ?? 0),
      qty_faulty: Number(row.qty_faulty ?? 0),
    };
    this.error = '';
    this.success = '';
    this.showModal = true;
  }

  closeModal(): void {
    this.showModal = false;
  }

  saveRecord(): void {
    if (!this.form.part_code?.trim() || !this.form.product_description?.trim()) {
      this.error = 'Part Code and Product Description are required';
      return;
    }

    this.saving = true;
    this.error = '';
    const payload: InventoryMgmtPlanningRecord = {
      ...this.form,
      part_code: this.form.part_code.trim(),
      product_description: this.form.product_description.trim(),
      qty_on_hand: Number(this.form.qty_on_hand ?? 0),
      qty_ok: Number(this.form.qty_ok ?? 0),
      qty_faulty: Number(this.form.qty_faulty ?? 0),
    };

    const req = this.editingId
      ? this.api.update(this.entity, this.editingId, payload as unknown as Record<string, unknown>)
      : this.api.create(this.entity, payload as unknown as Record<string, unknown>);

    req.subscribe({
      next: () => {
        this.saving = false;
        this.showModal = false;
        this.success = this.editingId ? 'Record updated successfully' : 'Record created successfully';
        this.loadRows();
      },
      error: (err) => {
        this.saving = false;
        this.error = err?.error?.error || 'Failed to save record';
      },
    });
  }
}
