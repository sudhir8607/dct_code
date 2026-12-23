import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ChangeDetectorRef, Component, NgZone, OnInit } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';

/** Phase 14.1 – each role's daily numbers, each tile opens the screen where the work is done */
@Component({
  selector: 'engage-dashboard',
  standalone: true,
  imports: [CommonModule, RouterLink],
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.css',
})
export class DashboardComponent implements OnInit {
  groups: { name: string; tiles: any[] }[] = [];
  scope = '';
  error = '';
  loading = true;
  /** Phase 16 – one-tap actions for the person's daily work (big buttons on a phone) */
  get actions(): { label: string; link: string }[] {
    const p = this.auth.me()?.profileName || '';
    const a: Record<string, { label: string; link: string }[]> = {
      Engineer: [{ label: '🛠 My jobs', link: '/m/field_service' }, { label: '📦 My stock / request parts', link: '/m/inventory' }, { label: '🧾 New expense', link: '/m/expense_management' }],
      Vendor: [{ label: '🛠 My jobs', link: '/m/field_service' }, { label: '📑 WCC / invoices', link: '/m/vendor_claims' }],
      'Repair Centre (NRC)': [{ label: '🔧 Repair jobs', link: '/m/repair' }, { label: '📦 Stock', link: '/m/inventory' }],
      'Call Centre': [{ label: '☎ New call', link: '/m/case_registration' }, { label: '📋 Cases', link: '/m/cases' }],
      'Service Centre Head (SCH)': [{ label: '🗂 Dispatch board', link: '/m/field_service' }, { label: '✓ My approvals', link: '/m/approvals' }, { label: '📦 Stock', link: '/m/inventory' }],
    };
    return a[p] || [];
  }

  constructor(private readonly http: HttpClient, public readonly auth: AuthService, private readonly cdr: ChangeDetectorRef, private readonly zone: NgZone) {}

  async ngOnInit(): Promise<void> {
    try {
      const r: any = await firstValueFrom(this.http.get('/api/reports/dashboard'));
      const map = new Map<string, any[]>();
      for (const t of r.tiles) map.set(t.group, [...(map.get(t.group) || []), t]);
      this.groups = [...map.entries()].map(([name, tiles]) => ({ name, tiles }));
      this.scope = r.scope;
    } catch (e: any) {
      this.error = e?.error?.error || 'Could not load the dashboard';
    } finally {
      this.loading = false;
      this.zone.run(() => this.cdr.detectChanges());
    }
  }
}
