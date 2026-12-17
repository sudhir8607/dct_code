import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormBuilder, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { PaginationMeta } from '../../core/models/module.model';
import { ApiService } from '../../core/services/api.service';
import { PaginationComponent } from '../../shared/components/pagination/pagination.component';

@Component({
  selector: 'engage-products-workspace',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, FormsModule, PaginationComponent],
  templateUrl: './products-workspace.component.html',
  styleUrl: './products-workspace.component.css',
})
export class ProductsWorkspaceComponent implements OnInit {
  rows: any[] = [];
  filteredRows: any[] = [];

  productFamilies = [
    'Assemblies & Components',
    'Battery',
    'Cabinets',
    'Cooling',
    'Customer Premise Equipment',
    'Energy Management Systems',
    'EV-Mobility',
    'Installation Accessories',
    'Li-ion Batteries',
    'MCM',
    'Mobility Li-lon Battery',
    'Portable Charger',
    'Power Systems',
    'Renewable Energy Systems',
    'Switch Mode Rectifier',
  ];

  productSubFamilies = [
    'Assemblies',
    'Assemblies & Components',
    'Bulk Charger',
    'Cables & Related Accessories',
    'CBMS',
    'Components',
    'Controllers',
    'DC Air Con',
    'Distribution Cabinets',
    'EV-Charger',
    'Free Cooling Units',
    'Indoor Cabinets',
    'Installation Accessories',
    'ITPU-Indoor',
    'ITPU-Outdoor',
    'Li-ion Batteries',
    'Line Conditioning Units',
    'Line Protection Units',
    'MCM M1000',
    'Other Accessories',
    'Other Assemblies',
    'Outdoor IP55 Cabinets',
    'Portable Charger',
    'Power Converters',
    'Power Systems',
    'Site Automation Controllers',
    'Solar Infrastructure Solutions',
    'Switch Mode Rectifier',
    'Telephones',
    'VRLA Batteries',
  ];

  productTypes = ['Product', 'Component', 'Sub Product'];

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
