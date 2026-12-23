import { CommonModule } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { FormBuilder, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { PaginationMeta } from '../../core/models/module.model';
import { ApiService } from '../../core/services/api.service';
import { PaginationComponent } from '../../shared/components/pagination/pagination.component';
import { LovService } from '../../core/services/lov.service';

@Component({
  selector: 'engage-product-help-guide-workspace',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, FormsModule, PaginationComponent],
  templateUrl: './product-help-guide-workspace.component.html',
  styleUrl: './product-help-guide-workspace.component.css',
})
export class ProductHelpGuideWorkspaceComponent implements OnInit {
  private readonly lov = inject(LovService);
  rows: any[] = [];
  /** From the list master (HELP_PLATFORM) */
  get platforms(): string[] {
    return this.lov.labels('HELP_PLATFORM');
  }
  /** From the list master (HELP_STAKEHOLDER) */
  get stakeHolders(): string[] {
    return this.lov.labels('HELP_STAKEHOLDER');
  }
  /** From the list master (LANGUAGE) */
  get languages(): string[] {
    return this.lov.labels('LANGUAGE');
  }

  search = '';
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
    this.api.list('product_help_guide', this.search, page, this.pagination.limit).subscribe({
      next: (res) => {
        this.rows = res.data;
        this.pagination = res.pagination;
      },
      error: (err) => {
        this.errorMessage = err.error?.error || 'Unable to load tutorial topics.';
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

  buildForm(row: any): FormGroup {
    return this.fb.group({
      topic: [row.topic || '', Validators.required],
      platform: [row.platform || 'Mobile App', Validators.required],
      stake_holder: [row.stake_holder || 'Engineer'],
      language: [row.language || 'English'],
      tutorial_url: [row.tutorial_url || '', Validators.required],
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
      ? this.api.update('product_help_guide', this.editingId, payload)
      : this.api.create('product_help_guide', payload);

    request$.subscribe({
      next: () => {
        this.saving = false;
        this.editing = false;
        this.message = this.editingId ? 'Tutorial topic updated.' : 'Tutorial topic created.';
        this.load();
      },
      error: (err) => {
        this.saving = false;
        this.errorMessage = err.error?.error || 'Unable to save tutorial topic.';
      },
    });
  }
}
