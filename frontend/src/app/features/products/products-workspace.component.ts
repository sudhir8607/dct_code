import { CommonModule } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { FormBuilder, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { PaginationMeta } from '../../core/models/module.model';
import { ApiService } from '../../core/services/api.service';
import { PaginationComponent } from '../../shared/components/pagination/pagination.component';
import { LovService } from '../../core/services/lov.service';

@Component({
  selector: 'engage-products-workspace',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, FormsModule, PaginationComponent],
  templateUrl: './products-workspace.component.html',
  styleUrl: './products-workspace.component.css',
})
export class ProductsWorkspaceComponent implements OnInit {
  private readonly lov = inject(LovService);
  rows: any[] = [];
  filteredRows: any[] = [];

  /** From the list master (PRODUCT_FAMILY) */

  get productFamilies(): string[] {

    return this.lov.labels('PRODUCT_FAMILY');

  }

  /** From the list master (PRODUCT_SUB_FAMILY) */

  get productSubFamilies(): string[] {

    return this.lov.labels('PRODUCT_SUB_FAMILY');

  }

  /** From the list master (PRODUCT_TYPE) */

  get productTypes(): string[] {

    return this.lov.labels('PRODUCT_TYPE');

  }

  filters = {
    part_code: '',
    product_family: '',
    product_sub_family: '',
    type: '',
    product_description: '',
  };

  editing = false;
  editingId: number | null = null;
  message = '';
  errorMessage = '';
  saving = false;
  pagination: PaginationMeta = { page: 1, limit: 20, total: 0, totalPages: 1 };
  form!: FormGroup;

  constructor(
    private readonly api: ApiService,
    private readonly fb: FormBuilder
  ) {}

  ngOnInit(): void {
    this.load();
  }

  load(page = this.pagination.page): void {
    const search = this.filters.part_code || this.filters.product_description || '';

    this.api.list('products', search, page, this.pagination.limit).subscribe({
      next: (res) => {
        this.rows = res.data;
        this.applyClientFilters();
        this.pagination = res.pagination;
      },
      error: (err) => {
        this.errorMessage = err.error?.error || 'Unable to load products.';
      },
    });
  }

  applyClientFilters(): void {
    this.filteredRows = this.rows.filter((row) => {
      if (
        this.filters.part_code &&
        !String(row.part_code || '').toLowerCase().includes(this.filters.part_code.toLowerCase())
      ) {
        return false;
      }
      if (this.filters.product_family && row.product_family !== this.filters.product_family) {
        return false;
      }
      if (this.filters.product_sub_family && row.product_sub_family !== this.filters.product_sub_family) {
        return false;
      }
      if (this.filters.type && row.type !== this.filters.type) {
        return false;
      }
      if (
        this.filters.product_description &&
        !String(row.product_description || '').toLowerCase().includes(this.filters.product_description.toLowerCase())
      ) {
        return false;
      }
      return true;
    });
  }

  onSearch(): void {
    this.load(1);
  }

  onReset(): void {
    this.filters = {
      part_code: '',
      product_family: '',
      product_sub_family: '',
      type: '',
      product_description: '',
    };
    this.load(1);
  }

  onPageChange(page: number): void {
    this.load(page);
  }

  onLimitChange(limit: number): void {
    this.pagination.limit = limit;
    this.load(1);
  }

  newRecord(): void {
    this.editingId = null;
    this.form = this.buildForm({});
    this.editing = true;
    this.message = '';
    this.errorMessage = '';
  }

  editRecord(row: any): void {
    this.editingId = row.id;
    this.form = this.buildForm(row);
    this.editing = true;
    this.message = '';
    this.errorMessage = '';
  }

  buildForm(row: any): FormGroup {
    return this.fb.group({
      is_active: [row.is_active === undefined || row.is_active === null ? true : !!row.is_active],
      part_code: [row.part_code || '', Validators.required],
      product_family: [row.product_family || 'Power Systems'],
      product_sub_family: [row.product_sub_family || 'Other Assemblies'],
      type: [row.type || 'Component'],
      price: [row.price ?? 0],
      product_description: [row.product_description || ''],
    });
  }

  save(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.errorMessage = 'Please fill all required fields (*).';
      return;
    }

    this.saving = true;
    this.errorMessage = '';
    const payload = this.form.value;

    const request$ = this.editingId
      ? this.api.update('products', this.editingId, payload)
      : this.api.create('products', payload);

    request$.subscribe({
      next: () => {
        this.saving = false;
        this.editing = false;
        this.message = this.editingId ? 'Product updated.' : 'Product created.';
        this.load();
      },
      error: (err) => {
        this.saving = false;
        this.errorMessage = err.error?.error || 'Unable to save product.';
      },
    });
  }
}
