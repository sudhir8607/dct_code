import { CommonModule } from '@angular/common';
import { Component } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { findModule, MODULES_REGISTRY } from './features/modules.registry';
import { AuthService } from './core/auth/auth.service';
import { ImportPanelComponent } from './shared/components/import-panel/import-panel.component';
import { BellComponent } from './shared/components/bell/bell.component';

/** Master screens that offer Excel upload (Phase 2 step 2.13). */
const IMPORTABLE = new Set([
  'accounts', 'contacts', 'sites', 'products', 'price_books', 'assets', 'locations', 'zones', 'circles',
  'cities', 'legal_entities', 'grades', 'service_resources', 'gl_codes', 'business_places', 'ssa', 'reference_values',
]);

@Component({
  selector: 'engage-root',
  standalone: true,
  imports: [CommonModule, RouterOutlet, RouterLink, RouterLinkActive, ImportPanelComponent, BellComponent],
  templateUrl: './app.component.html',
  styleUrl: './app.component.css',
})
export class AppComponent {
  modules = MODULES_REGISTRY;
  currentLabel = 'Dashboard';
  currentKey = '';
  bare = false;
  deniedNotice = '';
  /** Phase 16 – menu on phones */
  menuOpen = false;
  openGroup: 'master' | 'call_center' | 'inventory' | null = 'master';

  private readonly callCenterKeys = new Set([
    'case_registration',
    'cases',
    'pre_registration_cases',
    'field_service',
    'inventory',
    'repair',
    'vendor_claims',
    'pm',
    'paid_repair',
    'case_closure',
    'opportunities',
    'quotes',
    'service_appointments',
    'vendor_service_appointments',
  ]);
  /** Always-visible links under Workspace (not hidden in a closed group) */
  private readonly toolKeys = ['reports', 'sap_link', 'go_live'];

  private readonly inventoryKeys = new Set([
    'customer_inventory',
    'inventory_mgmt_planning',
    'msl_request',
    'manage_inventories',
    'my_inventory',
    'partcode_change_request',
    'product_request',
    'product_return',
    'product_transfer',
    'repair_engineer',
    'service_order',
    'service_order_return',
    'warehouse',
  ]);

  get masterModules() {
    return this.modules.filter((m) => m.key !== 'approvals' && !this.callCenterKeys.has(m.key) && !this.inventoryKeys.has(m.key) && !this.toolKeys.includes(m.key) && this.auth.canOpen(m.key));
  }
  get toolModules() {
    return this.toolKeys.map((k) => this.modules.find((m) => m.key === k)).filter((m): m is NonNullable<typeof m> => !!m && this.auth.canOpen(m.key));
  }

  get callCenterModules() {
    return this.modules.filter((m) => this.callCenterKeys.has(m.key) && this.auth.canOpen(m.key));
  }

  get inventoryModules() {
    return this.modules.filter((m) => this.inventoryKeys.has(m.key) && this.auth.canOpen(m.key));
  }

  toggleGroup(group: 'master' | 'call_center' | 'inventory'): void {
    this.openGroup = this.openGroup === group ? null : group;
  }

  /** Hides "New" / "Edit" buttons when the profile does not allow them. */
  get canCreateHere(): boolean {
    return !this.currentKey || this.auth.can(this.currentKey, 'create');
  }

  get canEditHere(): boolean {
    return !this.currentKey || this.auth.can(this.currentKey, 'edit');
  }

  get showImport(): boolean {
    return IMPORTABLE.has(this.currentKey) && this.auth.can(this.currentKey, 'create');
  }

  logout(): void {
    this.auth.logout();
  }

  constructor(private readonly router: Router, public readonly auth: AuthService) {
    this.router.events
      .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd))
      .subscribe((event) => {
        const url = event.urlAfterRedirects;
        this.menuOpen = false;
        this.bare = url.startsWith('/login');
        const denied = url.match(/[?&]denied=([^&#]+)/);
        this.deniedNotice = denied ? `You do not have access to "${findModule(decodeURIComponent(denied[1]))?.label ?? denied[1]}".` : '';
        this.currentKey = '';
        const match = event.urlAfterRedirects.match(/^\/m\/([^/?#]+)/);
        if (match) {
          const key = match[1];
          this.currentKey = key;
          this.currentLabel = findModule(key)?.label ?? key;
          if (this.callCenterKeys.has(key)) {
            this.openGroup = 'call_center';
          } else if (this.inventoryKeys.has(key)) {
            this.openGroup = 'inventory';
          } else if (!this.toolKeys.includes(key)) {
            this.openGroup = 'master';
          }
        } else {
          this.currentLabel = url.startsWith('/change-password') ? 'Change Password' : 'Dashboard';
        }
      });
  }
}
