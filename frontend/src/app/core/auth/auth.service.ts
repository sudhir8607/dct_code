import { LovService } from '../services/lov.service';
import { HttpClient } from '@angular/common/http';
import { Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';

export interface ObjectPermission {
  view: boolean;
  viewAll: boolean;
  create: boolean;
  edit: boolean;
}

export interface Me {
  id: number;
  userId: string;
  name: string;
  profileName: string | null;
  roleName: string | null;
  isAdmin: boolean;
  mustChangePassword: boolean;
  idleTimeoutMinutes: number;
  objects: Record<string, ObjectPermission>;
  navigation: string[];
}

const TOKEN_KEY = 'dct.token';

/** Keeps the login token and the logged-in user's permissions. */
@Injectable({ providedIn: 'root' })
export class AuthService {
  readonly me = signal<Me | null>(null);
  private loaded = false;

  constructor(private readonly http: HttpClient, private readonly router: Router, private readonly lov: LovService) {}

  get token(): string | null {
    return localStorage.getItem(TOKEN_KEY);
  }

  async login(userId: string, password: string): Promise<void> {
    const res = await firstValueFrom(this.http.post<{ token: string }>('/api/auth/login', { userId, password }));
    localStorage.setItem(TOKEN_KEY, res.token);
    this.loaded = false;
    await this.ensureLoaded();
  }

  /** Loads the current user once; returns null when not logged in. */
  async ensureLoaded(): Promise<Me | null> {
    if (this.loaded) return this.me();
    if (!this.token) {
      this.loaded = true;
      return null;
    }
    try {
      this.me.set(await firstValueFrom(this.http.get<Me>('/api/auth/me')));
    } catch {
      this.clear();
    }
    this.loaded = true;
    return this.me();
  }

  async logout(): Promise<void> {
    try {
      if (this.token) await firstValueFrom(this.http.post('/api/auth/logout', {}));
    } catch {
      /* already ended */
    }
    this.clear();
    this.router.navigate(['/login']);
  }

  /** Called when the server says the session has ended. */
  sessionEnded(message?: string): void {
    this.clear();
    this.router.navigate(['/login'], { queryParams: message ? { msg: message } : {} });
  }

  private clear(): void {
    localStorage.removeItem(TOKEN_KEY);
    this.lov.clear();
    this.me.set(null);
    this.loaded = true;
  }

  markPasswordChanged(): void {
    const m = this.me();
    if (m) this.me.set({ ...m, mustChangePassword: false });
  }

  /** May the user open this menu item? */
  canOpen(moduleKey: string): boolean {
    const m = this.me();
    if (!m) return false;
    if (m.isAdmin || moduleKey === 'dashboard' || moduleKey === 'approvals') return true; // My Approvals shows only own items
    // Case Registration is a screen over cases: needs the menu plus create on cases or view on drafts
    if (moduleKey === 'inventory' || moduleKey === 'repair' || moduleKey === 'expense_management' || moduleKey === 'vendor_claims' || moduleKey === 'message_templates' || moduleKey === 'reports' || moduleKey === 'sap_link' || moduleKey === 'go_live') return m.navigation.includes(moduleKey);
    if (moduleKey === 'pm') {
      return m.navigation.includes(moduleKey) && ['pm_contracts', 'pm_schedule', 'pm_billing'].some((o) => this.can(o, 'view'));
    }
    if (moduleKey === 'paid_repair') {
      return m.navigation.includes(moduleKey) && (this.can('quotes', 'view') || this.can('paid_repair_po', 'view'));
    }
    if (moduleKey === 'case_closure') {
      return m.navigation.includes(moduleKey) && ['case_documents', 'case_invoicing', 'foc_billing', 'claim_posting', 'service_appointments'].some((o) => this.can(o, 'view'));
    }
    if (moduleKey === 'field_service') {
      return m.navigation.includes(moduleKey) && this.can('service_appointments', 'view');
    }
    if (moduleKey === 'case_registration') {
      return m.navigation.includes(moduleKey) && (this.can('cases', 'create') || this.can('pre_registration_cases', 'view') || this.can('cases', 'edit'));
    }
    return m.navigation.includes(moduleKey) && this.can(moduleKey, 'view');
  }

  can(objectName: string, action: 'view' | 'create' | 'edit'): boolean {
    const m = this.me();
    if (!m) return false;
    if (m.isAdmin) return true;
    const p = m.objects[objectName];
    if (!p) return false;
    return action === 'view' ? p.view || p.viewAll : p[action];
  }
}
