import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { ApiService } from '../../core/services/api.service';
import { PaginationMeta } from '../../core/models/module.model';
import { PaginationComponent } from '../../shared/components/pagination/pagination.component';

@Component({
  selector: 'app-customer-inventory-workspace',
  standalone: true,
  imports: [CommonModule, FormsModule, ReactiveFormsModule, PaginationComponent],
  templateUrl: './customer-inventory-workspace.component.html',
  styleUrls: ['./customer-inventory-workspace.component.css'],
})
export class CustomerInventoryWorkspaceComponent implements OnInit {
  rows: any[] = [];
  pagination: PaginationMeta = { page: 1, limit: 20, total: 0, totalPages: 1 };
  search = '';
  loading = false;
  saving = false;
  editing = false;
  selectedId: number | null = null;
  error = '';
  form: FormGroup;

  constructor(private api: ApiService, private fb: FormBuilder) {
    this.form = this.fb.group({
      customer_name: ['', Validators.required],
      product_serial_number: ['', Validators.required],
      product_part_code: ['', Validators.required],
      product_description: [''],
      product_type: [''],
      circle_name: [''],
      challan_date: [''],
      challan_number: [''],
      docket_number: [''],
      product_state: [''],
      receive_date: [''],
      lot_no: [''],
      warranty_status: [''],
      remarks: [''],
    });
  }

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading = true;
    this.error = '';
    this.api
      .list('customer_inventory', this.search, this.pagination.page, this.pagination.limit)
      .subscribe({
        next: (res) => {
          this.rows = res.data || [];
          this.pagination = res.pagination || {
            page: this.pagination.page,
            limit: this.pagination.limit,
            total: this.rows.length,
            totalPages: 1,
          };
          this.loading = false;
        },
        error: (err: any) => {
          this.error = err?.error?.error || err?.error?.message || 'Failed to load customer inventory';
          this.loading = false;
        },
      });
  }

  onSearch(): void {
    this.pagination.page = 1;
    this.load();
  }

  onReset(): void {
    this.search = '';
    this.pagination.page = 1;
    this.load();
  }

  onPageChange(p: number): void {
    this.pagination.page = p;
    this.load();
  }

  onLimitChange(l: number): void {
    this.pagination.limit = l;
    this.pagination.page = 1;
    this.load();
  }

  openNew(): void {
    this.selectedId = null;
    this.form.reset({
      customer_name: '',
      product_serial_number: '',
      product_part_code: '',
      product_description: '',
      product_type: '',
      circle_name: '',
      challan_date: '',
      challan_number: '',
      docket_number: '',
      product_state: '',
      receive_date: '',
      lot_no: '',
      warranty_status: '',
      remarks: '',
    });
    this.error = '';
    this.editing = true;
  }

  openEdit(row: any): void {
    this.selectedId = row.id;
    this.form.patchValue({
      customer_name: row.customer_name || '',
      product_serial_number: row.product_serial_number || '',
      product_part_code: row.product_part_code || '',
      product_description: row.product_description || '',
      product_type: row.product_type || '',
      circle_name: row.circle_name || '',
      challan_date: row.challan_date || '',
      challan_number: row.challan_number || '',
      docket_number: row.docket_number || '',
      product_state: row.product_state || '',
      receive_date: row.receive_date || '',
      lot_no: row.lot_no || '',
      warranty_status: row.warranty_status || '',
      remarks: row.remarks || '',
    });
    this.error = '';
    this.editing = true;
  }

  cancel(): void {
    this.editing = false;
    this.selectedId = null;
  }

  save(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.error = 'Fill the required fields (marked *)';
      return;
    }
    this.saving = true;
    this.error = '';
    const payload = this.form.value;
    const req = this.selectedId
      ? this.api.update('customer_inventory', this.selectedId, payload)
      : this.api.create('customer_inventory', payload);

    req.subscribe({
      next: () => {
        this.saving = false;
        this.editing = false;
        this.selectedId = null;
        this.load();
      },
      error: (err: any) => {
        this.error = err?.error?.error || err?.error?.message || 'Failed to save customer inventory';
        this.saving = false;
      },
    });
  }
}
