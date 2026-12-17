import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormBuilder, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { PaginationMeta } from '../../core/models/module.model';
import { ApiService } from '../../core/services/api.service';
import { PaginationComponent } from '../../shared/components/pagination/pagination.component';

@Component({
  selector: 'engage-circles-workspace',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, FormsModule, PaginationComponent],
  templateUrl: './circles-workspace.component.html',
  styleUrl: './circles-workspace.component.css',
})
export class CirclesWorkspaceComponent implements OnInit {
  rows: any[] = [];
  zones: any[] = [];
  legalEntities: any[] = [];
  countries = ['India'];

  columns = [
    { key: 'id', label: 'S.No' },
    { key: 'circle_name', label: 'Circle' },
    { key: 'zone_name', label: 'Zone' },
    { key: 'country', label: 'Country' },
    { key: 'legal_entity_name', label: 'Legal Entity' },
  ];

  editing = false;
  editingId: number | null = null;
  search = '';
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
    this.loadLookups();
    this.load();
  }

  loadLookups(): void {
    this.api.getCircleLookups().subscribe({
      next: (data) => {
        this.zones = data.zones || [];
        this.legalEntities = data.legalEntities || [];
      },
    });
  }

  load(page = this.pagination.page): void {
    this.api.list('circles', this.search, page, this.pagination.limit).subscribe({
      next: (res) => {
        this.rows = res.data;
        this.pagination = res.pagination;
      },
      error: (err) => {
        this.errorMessage = err.error?.error || 'Unable to load circles.';
      },
    });
  }

  onSearch(): void {
    this.load(1);
  }

  onReset(): void {
    this.search = '';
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

  private buildForm(row: any): FormGroup {
    return this.fb.group({
      circle_name: [row.circle_name ?? '', Validators.required],
      zone_id: [row.zone_id ?? '', Validators.required],
      country: [row.country ?? '', Validators.required],
      legal_entity_id: [row.legal_entity_id ?? ''],
    });
  }

  save(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      const invalidFields = Object.keys(this.form.controls).filter(
        (key) => this.form.controls[key].invalid
      );
      this.errorMessage = `Please check required fields: ${invalidFields.join(', ')}`;
      return;
    }

    const raw = { ...this.form.value };
    for (const key of ['zone_id', 'legal_entity_id']) {
      raw[key] = raw[key] === '' || raw[key] === null ? null : Number(raw[key]);
    }

    this.saving = true;
    this.errorMessage = '';
    const req$ = this.editingId
      ? this.api.update('circles', this.editingId, raw)
      : this.api.create('circles', raw);

    req$.subscribe({
      next: () => {
        this.saving = false;
        this.editing = false;
        this.message = 'Circle saved successfully.';
        this.load();
      },
      error: (err) => {
        this.saving = false;
        this.errorMessage = err.error?.error || 'Save failed. Please check the entered values.';
      },
    });
  }

  display(row: any, key: string): string {
    const v = row[key];
    return v === null || v === undefined || v === '' ? '—' : String(v);
  }
}
