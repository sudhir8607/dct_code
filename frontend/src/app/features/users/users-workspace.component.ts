import { CommonModule } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { FormBuilder, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { PaginationMeta } from '../../core/models/module.model';
import { ApiService } from '../../core/services/api.service';
import { PaginationComponent } from '../../shared/components/pagination/pagination.component';
import { LovService } from '../../core/services/lov.service';

@Component({
  selector: 'engage-users-workspace',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, FormsModule, PaginationComponent],
  templateUrl: './users-workspace.component.html',
  styleUrl: './users-workspace.component.css',
})
export class UsersWorkspaceComponent implements OnInit {
  private readonly lov = inject(LovService);
  rows: any[] = [];
  filteredRows: any[] = [];
  /** From the list master (RESOURCE_TYPE) */
  get resourceTypes(): string[] {
    return this.lov.labels('RESOURCE_TYPE');
  }

  filters = {
    user_id: '',
    name: '',
    account_name: '',
    account_sap_number: '',
    employee_code: '',
    profile_name: '',
    role_name: '',
    manager_name: '',
    approver_name: '',
  };

  editing = false;
  editingId: number | null = null;
  resetPasswordOpen = false;
  disableConfirmOpen = false;
  selectedUser: any = null;
  newPassword = '';
  confirmPassword = '';
  message = '';
  profiles: any[] = [];
  roles: any[] = [];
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
    this.api.list('user_profiles', '', 1, 500).subscribe({ next: (r) => (this.profiles = r.data || []) });
    this.api.list('roles', '', 1, 500).subscribe({ next: (r) => (this.roles = r.data || []) });
  }

  load(page = this.pagination.page): void {
    const search =
      this.filters.user_id ||
      this.filters.name ||
      this.filters.account_name ||
      this.filters.employee_code ||
      '';

    this.api.list('users', search, page, this.pagination.limit).subscribe({
      next: (res) => {
        this.rows = res.data;
        this.applyClientFilters();
        this.pagination = res.pagination;
      },
      error: (err) => {
        this.errorMessage = err.error?.error || 'Unable to load users.';
      },
    });
  }

  applyClientFilters(): void {
    this.filteredRows = this.rows.filter((row) => {
      if (
        this.filters.user_id &&
        !String(row.user_id || '').toLowerCase().includes(this.filters.user_id.toLowerCase())
      ) {
        return false;
      }
      const fullName = `${row.first_name || ''} ${row.middle_name || ''} ${row.last_name || ''}`.toLowerCase();
      if (this.filters.name && !fullName.includes(this.filters.name.toLowerCase())) {
        return false;
      }
      if (
        this.filters.account_name &&
        !String(row.account_name || '').toLowerCase().includes(this.filters.account_name.toLowerCase())
      ) {
        return false;
      }
      if (
        this.filters.account_sap_number &&
        !String(row.account_sap_number || '').toLowerCase().includes(this.filters.account_sap_number.toLowerCase())
      ) {
        return false;
      }
      if (
        this.filters.employee_code &&
        !String(row.employee_code || '').toLowerCase().includes(this.filters.employee_code.toLowerCase())
      ) {
        return false;
      }
      if (
        this.filters.profile_name &&
        !String(row.profile_name || '').toLowerCase().includes(this.filters.profile_name.toLowerCase())
      ) {
        return false;
      }
      if (
        this.filters.role_name &&
        !String(row.role_name || '').toLowerCase().includes(this.filters.role_name.toLowerCase())
      ) {
        return false;
      }
      if (
        this.filters.manager_name &&
        !String(row.manager_name || '').toLowerCase().includes(this.filters.manager_name.toLowerCase())
      ) {
        return false;
      }
      if (
        this.filters.approver_name &&
        !String(row.approver_name || '').toLowerCase().includes(this.filters.approver_name.toLowerCase())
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
      user_id: '',
      name: '',
      account_name: '',
      account_sap_number: '',
      employee_code: '',
      profile_name: '',
      role_name: '',
      manager_name: '',
      approver_name: '',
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

  openDisableConfirm(row: any): void {
    this.selectedUser = row;
    this.disableConfirmOpen = true;
  }

  confirmToggleStatus(): void {
    if (!this.selectedUser) return;
    const nextActive = !this.selectedUser.is_active;
    this.api.update('users', this.selectedUser.id, { is_active: nextActive }).subscribe({
      next: () => {
        this.disableConfirmOpen = false;
        this.message = `User "${this.selectedUser.user_id}" ${nextActive ? 'enabled' : 'disabled'}.`;
        this.load();
      },
      error: (err) => {
        this.disableConfirmOpen = false;
        this.errorMessage = err.error?.error || 'Unable to update user status.';
      },
    });
  }

  openResetPassword(row: any): void {
    this.selectedUser = row;
    this.newPassword = '';
    this.confirmPassword = '';
    this.resetPasswordOpen = true;
  }

  submitResetPassword(): void {
    if (!this.selectedUser || !this.newPassword || this.newPassword !== this.confirmPassword) {
      this.errorMessage = 'Passwords must match and cannot be empty.';
      return;
    }
    this.api.resetUserPassword(this.selectedUser.id, this.newPassword).subscribe({
      next: () => {
        this.resetPasswordOpen = false;
        this.message = `Password reset for "${this.selectedUser.user_id}".`;
      },
      error: (err) => {
        this.resetPasswordOpen = false;
        this.errorMessage = err.error?.error || 'Unable to reset password.';
      },
    });
  }

  buildForm(row: any): FormGroup {
    return this.fb.group({
      user_id: [row.user_id || '', Validators.required],
      first_name: [row.first_name || '', Validators.required],
      middle_name: [row.middle_name || ''],
      last_name: [row.last_name || ''],
      account_name: [row.account_name || ''],
      account_sap_number: [row.account_sap_number || ''],
      employee_code: [row.employee_code || ''],
      business_domain: [row.business_domain || 'DCT'],
      role_id: [row.role_id ?? null],
      profile_id: [row.profile_id ?? null],
      resource_type: [row.resource_type || 'Technician'],
      manager_name: [row.manager_name || ''],
      approver_name: [row.approver_name || ''],
      is_active: [row.is_active ?? true],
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
    const payload: Record<string, unknown> = { ...this.form.value };
    // Keep the name columns in step with the chosen profile / role
    payload['profile_name'] = this.profiles.find((p) => p.id === payload['profile_id'])?.name ?? null;
    payload['role_name'] = this.roles.find((r) => r.id === payload['role_id'])?.name ?? null;
    payload['is_active'] = payload['is_active'] ? 1 : 0;

    const request$ = this.editingId
      ? this.api.update('users', this.editingId, payload)
      : this.api.create('users', payload);

    request$.subscribe({
      next: () => {
        this.saving = false;
        this.editing = false;
        this.message = this.editingId ? 'User updated.' : 'User created.';
        this.load();
      },
      error: (err) => {
        this.saving = false;
        this.errorMessage = err.error?.error || 'Unable to save user.';
      },
    });
  }

  unlock(row: any): void {
    this.api.setUserLocked(row.id, false).subscribe({
      next: () => {
        this.message = `User "${row.user_id}" unlocked.`;
        this.load();
      },
      error: (err) => (this.errorMessage = err.error?.error || 'Unable to unlock user.'),
    });
  }
}
