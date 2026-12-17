import { CommonModule } from '@angular/common';
import { Component } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { findModule, MODULES_REGISTRY } from './features/modules.registry';

@Component({
  selector: 'engage-root',
  standalone: true,
  imports: [CommonModule, RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './app.component.html',
  styleUrl: './app.component.css',
})
export class AppComponent {
  modules = MODULES_REGISTRY;
  currentLabel = 'Dashboard';
  openGroup: 'master' | 'call_center' | 'inventory' | null = 'master';

  private readonly callCenterKeys = new Set([
    'cases',
    'opportunities',
    'quotes',
    'service_appointments',
    'vendor_service_appointments',
  ]);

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
    return this.modules.filter((m) => !this.callCenterKeys.has(m.key) && !this.inventoryKeys.has(m.key));
  }

  get callCenterModules() {
    return this.modules.filter((m) => this.callCenterKeys.has(m.key));
  }

  get inventoryModules() {
    return this.modules.filter((m) => this.inventoryKeys.has(m.key));
  }

  toggleGroup(group: 'master' | 'call_center' | 'inventory'): void {
    this.openGroup = this.openGroup === group ? null : group;
  }

  constructor(private readonly router: Router) {
    this.router.events
      .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd))
      .subscribe((event) => {
        const match = event.urlAfterRedirects.match(/^\/m\/([^/?#]+)/);
        if (match) {
          const key = match[1];
          this.currentLabel = findModule(key)?.label ?? key;
          if (this.callCenterKeys.has(key)) {
            this.openGroup = 'call_center';
          } else if (this.inventoryKeys.has(key)) {
            this.openGroup = 'inventory';
          } else {
            this.openGroup = 'master';
          }
        } else {
          this.currentLabel = 'Dashboard';
        }
      });
  }
}
