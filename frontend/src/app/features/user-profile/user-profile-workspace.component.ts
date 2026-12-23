import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { ApiService } from '../../core/services/api.service';
import { PaginationMeta } from '../../core/models/module.model';
import { PaginationComponent } from '../../shared/components/pagination/pagination.component';
import { MODULES_REGISTRY } from '../modules.registry';

interface PermRow {
  key: string;
  label: string;
  menu: boolean;
  view: boolean;
  viewAll: boolean;
  create: boolean;
  edit: boolean;
}

@Component({
  selector: 'app-user-profile-workspace',
  standalone: true,
  imports: [CommonModule, FormsModule, ReactiveFormsModule, PaginationComponent],
  templateUrl: './user-profile-workspace.component.html',
  styleUrls: ['./user-profile-workspace.component.css'],
})
export class UserProfileWorkspaceComponent implements OnInit {
  rows: any[] = [];
  pagination: PaginationMeta = { page: 1, limit: 10, total: 0, totalPages: 1 };
  search = '';
  loading = false;
  saving = false;
  editing = false;
  selectedId: number | null = null;
  error = '';
  form: FormGroup;

  // Permissions panel (Object Access + Navigation Access)
  permProfile: any = null;
  permRows: PermRow[] = [];
  permIsAdmin = false;
  permSaving = false;
  permMessage = '';
  permFilter = '';

  constructor(private api: ApiService, private fb: FormBuilder) {
    this.form = this.fb.group({
      name: ['', Validators.required],
    });
  }

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading = true;
    this.error = '';
    this.api
      .list('user_profiles', this.search, this.pagination.page, this.pagination.limit)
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
          this.error = err?.error?.error || err?.error?.error || err?.error?.message || 'Failed to load user profiles';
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
      name: '',
    });
    this.error = '';
    this.editing = true;
  }

  openEdit(row: any): void {
    this.selectedId = row.id;
    this.form.patchValue({
      name: row.name || '',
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
      ? this.api.update('user_profiles', this.selectedId, payload)
      : this.api.create('user_profiles', payload);

    req.subscribe({
      next: () => {
        this.saving = false;
        this.editing = false;
        this.selectedId = null;
        this.load();
      },
      error: (err: any) => {
        this.error = err?.error?.error || err?.error?.error || err?.error?.message || 'Failed to save user profile';
        this.saving = false;
      },
    });
  }

  openPermissions(row: any): void {
    this.permProfile = row;
    this.permMessage = '';
    this.error = '';
    this.api.getProfilePermissions(row.id).subscribe({
      next: (res) => {
        const objects = new Map<string, any>((res.objects || []).map((o: any) => [o.object_name, o]));
        const nav = new Map<string, any>((res.navigation || []).map((n: any) => [n.module_name, n]));
        this.permIsAdmin = !!res.profile?.is_admin;
        this.permRows = MODULES_REGISTRY.map((m) => {
          const o = objects.get(m.key) || {};
          return {
            key: m.key,
            label: m.label,
            menu: !!nav.get(m.key)?.is_accessible,
            view: !!o.can_view,
            viewAll: !!o.can_view_all,
            create: !!o.can_create,
            edit: !!o.can_edit,
          };
        }).sort((a, b) => a.label.localeCompare(b.label));
      },
      error: (err: any) => (this.error = err?.error?.error || 'Failed to load permissions'),
    });
  }

  get visiblePermRows(): PermRow[] {
    const f = this.permFilter.trim().toLowerCase();
    return f ? this.permRows.filter((r) => r.label.toLowerCase().includes(f)) : this.permRows;
  }

  /** Ticking Create, Edit or View All also gives View and menu access. */
  onPermChange(r: PermRow, field: keyof PermRow): void {
    if ((field === 'create' || field === 'edit' || field === 'viewAll') && r[field]) r.view = true;
    if (field === 'view' && !r.view) r.viewAll = r.create = r.edit = r.menu = false;
    if (field === 'menu' && r.menu) r.view = true;
  }

  setColumn(field: 'menu' | 'view' | 'viewAll' | 'create' | 'edit', value: boolean): void {
    for (const r of this.visiblePermRows) {
      (r as any)[field] = value;
      this.onPermChange(r, field);
    }
  }

  savePermissions(): void {
    if (!this.permProfile) return;
    this.permSaving = true;
    this.permMessage = '';
    const objects = this.permRows
      .filter((r) => r.view || r.viewAll || r.create || r.edit)
      .map((r) => ({ object_name: r.key, can_view: r.view, can_view_all: r.viewAll, can_create: r.create, can_edit: r.edit }));
    const navigation = this.permRows.filter((r) => r.menu).map((r) => ({ module_name: r.key, is_accessible: true }));
    this.api.saveProfilePermissions(this.permProfile.id, { objects, navigation, is_admin: this.permIsAdmin } as any).subscribe({
      next: () => {
        this.permSaving = false;
        this.permMessage = 'Permissions saved. Users with this profile get them at their next page load.';
      },
      error: (err: any) => {
        this.permSaving = false;
        this.error = err?.error?.error || 'Failed to save permissions';
      },
    });
  }

  closePermissions(): void {
    this.permProfile = null;
  }
}
