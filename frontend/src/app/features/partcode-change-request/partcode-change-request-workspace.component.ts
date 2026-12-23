import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../../core/services/api.service';
import { LovService } from '../../core/services/lov.service';
import { PaginationComponent } from '../../shared/components/pagination/pagination.component';

interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface PartcodeChangeRequestRecord {
  id?: number;
  ref_id: string;
  service_appointment?: string;
  circle?: string;
  location?: string;
  legal_entity?: string;
  consumed_partcode: string;
  consumed_description?: string;
  consumed_sl_no?: string;
  faulty_partcode?: string;
  faulty_description?: string;
  faulty_sl_no?: string;
  price_difference?: number;
  status?: string;
  created_at?: string;
  updated_at?: string;
}

@Component({
  selector: 'app-partcode-change-request-workspace',
  standalone: true,
  imports: [CommonModule, FormsModule, PaginationComponent],
  templateUrl: './partcode-change-request-workspace.component.html',
  styleUrl: './partcode-change-request-workspace.component.css',
})
export class PartcodeChangeRequestWorkspaceComponent implements OnInit {
  /** From the list master (PARTCODE_CHANGE_STATUS) */
  get requestStatuses(): string[] {
    return this.lov.labels('PARTCODE_CHANGE_STATUS');
  }
  private readonly lov = inject(LovService);
  private readonly api = inject(ApiService);
  private readonly entity = 'partcode_change_request';

  activeTab: 'Pending' | 'Approved' = 'Pending';
  rows: PartcodeChangeRequestRecord[] = [];
  pagination: PaginationMeta = { page: 1, limit: 20, total: 0, totalPages: 1 };
  page = 1;
  limit = 20;

  filterRefId = '';
  filterPartCode = '';
  filterSerialNumber = '';

  loading = false;
  saving = false;
  error = '';
  success = '';

  showModal = false;
  editingId: number | null = null;
  form: PartcodeChangeRequestRecord = this.emptyForm();

  ngOnInit(): void {
    this.loadRows();
  }

  emptyForm(): PartcodeChangeRequestRecord {
    return {
      ref_id: '',
      service_appointment: '',
      circle: '',
      location: '',
      legal_entity: '',
      consumed_partcode: '',
      consumed_description: '',
      consumed_sl_no: '',
      faulty_partcode: '',
      faulty_description: '',
      faulty_sl_no: '',
      price_difference: 0,
      status: 'Pending',
    };
  }

  setTab(tab: 'Pending' | 'Approved'): void {
    this.activeTab = tab;
    this.page = 1;
    this.loadRows();
  }

  loadRows(): void {
    this.loading = true;
    this.error = '';
    const query = [this.filterRefId, this.filterPartCode, this.filterSerialNumber, this.activeTab]
      .map((v) => v.trim())
      .filter(Boolean)
      .join(' ');

    this.api.list(this.entity, query, this.page, this.limit).subscribe({
      next: (res) => {
        this.rows = (res.data || []) as PartcodeChangeRequestRecord[];
        this.pagination = res.pagination || { page: this.page, limit: this.limit, total: this.rows.length, totalPages: 1 };
        this.loading = false;
      },
      error: (err) => {
        this.error = err?.error?.error || 'Failed to load partcode change requests';
        this.loading = false;
      },
    });
  }

  onSearch(): void {
    this.page = 1;
    this.loadRows();
  }

  onReset(): void {
    this.filterRefId = '';
    this.filterPartCode = '';
    this.filterSerialNumber = '';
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

  openEditModal(row: PartcodeChangeRequestRecord): void {
    this.editingId = row.id ?? null;
    this.form = {
      ref_id: row.ref_id || '',
      service_appointment: row.service_appointment || '',
      circle: row.circle || '',
      location: row.location || '',
      legal_entity: row.legal_entity || '',
      consumed_partcode: row.consumed_partcode || '',
      consumed_description: row.consumed_description || '',
      consumed_sl_no: row.consumed_sl_no || '',
      faulty_partcode: row.faulty_partcode || '',
      faulty_description: row.faulty_description || '',
      faulty_sl_no: row.faulty_sl_no || '',
      price_difference: Number(row.price_difference ?? 0),
      status: row.status || 'Pending',
    };
    this.error = '';
    this.success = '';
    this.showModal = true;
  }

  closeModal(): void {
    this.showModal = false;
  }

  saveRecord(): void {
    if (!this.form.ref_id?.trim() || !this.form.consumed_partcode?.trim()) {
      this.error = 'Ref ID and Consumed Partcode are required';
      return;
    }

    this.saving = true;
    this.error = '';
    const payload: PartcodeChangeRequestRecord = {
      ...this.form,
      ref_id: this.form.ref_id.trim(),
      consumed_partcode: this.form.consumed_partcode.trim(),
      price_difference: Number(this.form.price_difference ?? 0),
      status: this.form.status || 'Pending',
    };

    const req = this.editingId
      ? this.api.update(this.entity, this.editingId, payload as unknown as Record<string, unknown>)
      : this.api.create(this.entity, payload as unknown as Record<string, unknown>);

    req.subscribe({
      next: () => {
        this.saving = false;
        this.showModal = false;
        this.success = this.editingId ? 'Request updated successfully' : 'Request created successfully';
        this.loadRows();
      },
      error: (err) => {
        this.saving = false;
        this.error = err?.error?.error || 'Failed to save request';
      },
    });
  }
}
