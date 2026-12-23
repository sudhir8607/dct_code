import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormBuilder, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { PaginationMeta } from '../../core/models/module.model';
import { ApiService } from '../../core/services/api.service';
import { PaginationComponent } from '../../shared/components/pagination/pagination.component';

@Component({
  selector: 'engage-repair-dct-workspace',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, FormsModule, PaginationComponent],
  templateUrl: './repair-dct-workspace.component.html',
  styleUrl: './repair-dct-workspace.component.css',
})
export class RepairDctWorkspaceComponent implements OnInit {
  rows: any[] = [];
  filteredRows: any[] = [];

  // Filter fields from Repair DCT screen
  filters = {
    job_card_number: '',
    product_serial_number: '',
    product_part_code: '',
    product_description: '',
    assigned_date_from: '',
    assigned_date_to: '',
    returned: false,
    repaired: false,
  };

  editing = false;
  editingId: number | null = null;
  bulkUploadOpen = false;
  selectedFileName = '';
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
    const search =
      this.filters.job_card_number ||
      this.filters.product_serial_number ||
      this.filters.product_part_code ||
      this.filters.product_description ||
      '';

    this.api.list('repair_dct', search, page, this.pagination.limit).subscribe({
      next: (res) => {
        this.rows = res.data;
        this.applyClientFilters();
        this.pagination = res.pagination;
      },
      error: (err) => {
        this.errorMessage = err.error?.error || 'Unable to load Repair DCT records.';
      },
    });
  }

  applyClientFilters(): void {
    this.filteredRows = this.rows.filter((row) => {
      if (
        this.filters.job_card_number &&
        !String(row.job_card_number || '').toLowerCase().includes(this.filters.job_card_number.toLowerCase())
      ) {
        return false;
      }
      if (
        this.filters.product_serial_number &&
        !String(row.product_serial_number || '').toLowerCase().includes(this.filters.product_serial_number.toLowerCase())
      ) {
        return false;
      }
      if (
        this.filters.product_part_code &&
        !String(row.product_part_code || '').toLowerCase().includes(this.filters.product_part_code.toLowerCase())
      ) {
        return false;
      }
      if (
        this.filters.product_description &&
        !String(row.product_description || '').toLowerCase().includes(this.filters.product_description.toLowerCase())
      ) {
        return false;
      }
      if (this.filters.returned && !row.returned) {
        return false;
      }
      if (this.filters.repaired && !row.repaired) {
        return false;
      }
      if (this.filters.assigned_date_from && row.assigned_date && row.assigned_date < this.filters.assigned_date_from) {
        return false;
      }
      if (this.filters.assigned_date_to && row.assigned_date && row.assigned_date > this.filters.assigned_date_to) {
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
      job_card_number: '',
      product_serial_number: '',
      product_part_code: '',
      product_description: '',
      assigned_date_from: '',
      assigned_date_to: '',
      returned: false,
      repaired: false,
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
      job_card_number: [row.job_card_number || '', Validators.required],
      product_serial_number: [row.product_serial_number || '', Validators.required],
      product_part_code: [row.product_part_code || ''],
      product_description: [row.product_description || ''],
      assigned_date: [row.assigned_date ? String(row.assigned_date).slice(0, 10) : ''],
      repaired: [Boolean(row.repaired)],
      returned: [Boolean(row.returned)],
      assigned_to: [row.assigned_to || ''],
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
      ? this.api.update('repair_dct', this.editingId, payload)
      : this.api.create('repair_dct', payload);

    request$.subscribe({
      next: () => {
        this.saving = false;
        this.editing = false;
        this.message = this.editingId ? 'Repair DCT updated.' : 'Repair DCT created.';
        this.load();
      },
      error: (err) => {
        this.saving = false;
        this.errorMessage = err.error?.error || 'Unable to save Repair DCT record.';
      },
    });
  }

  openBulkUpload(): void {
    this.selectedFileName = '';
    this.bulkUploadOpen = true;
  }

  onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (input.files && input.files.length > 0) {
      this.selectedFileName = input.files[0].name;
      this.bulkUploadOpen = true;
    }
  }

  uploadBulkFile(): void {
    this.bulkUploadOpen = false;
    this.message = this.selectedFileName
      ? `File "${this.selectedFileName}" queued for bulk upload.`
      : 'No file selected.';
  }
}
