import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ChangeDetectorRef, Component, NgZone, OnDestroy, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';

/** Phase 13.3 – bell with in-app messages (checks every minute) */
@Component({
  selector: 'engage-bell',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="bell">
      <button type="button" class="bell-btn" (click)="toggle()" [attr.aria-label]="unread + ' unread messages'">
        🔔<span class="count" *ngIf="unread">{{ unread > 99 ? '99+' : unread }}</span>
      </button>
      <div class="panel" *ngIf="open">
        <div class="panel-head"><b>Messages</b><button type="button" class="link" (click)="readAll()" [disabled]="!unread">Mark all read</button></div>
        <div class="alerts" *ngIf="canAlert && permission !== 'granted'">
          <button type="button" class="link" (click)="askAlerts()" [disabled]="permission === 'denied'">{{ permission === 'denied' ? 'Phone alerts are blocked in browser settings' : '🔔 Turn on phone alerts' }}</button>
        </div>
        <div class="empty" *ngIf="!items.length">No messages.</div>
        <button type="button" class="item" *ngFor="let n of items" [class.unread]="!n.read_at" (click)="go(n)">
          <b>{{ n.title }}</b><span>{{ n.message }}</span><small>{{ n.created_at }}</small>
        </button>
      </div>
    </div>
  `,
  styles: [`
    .bell { position: relative; }
    .bell-btn { position: relative; border: 1px solid #cbd5e1; background: #fff; border-radius: 8px; padding: 6px 10px; cursor: pointer; font-size: 16px; }
    .count { position: absolute; top: -6px; right: -6px; background: #dc2626; color: #fff; border-radius: 10px; font-size: 11px; padding: 1px 6px; }
    .panel { position: fixed; right: 16px; top: 72px; width: min(380px, calc(100vw - 32px)); max-height: min(480px, calc(100vh - 100px)); overflow: auto; background: #fff; border: 1px solid #e2e8f0;
             border-radius: 10px; box-shadow: 0 10px 30px rgba(15,23,42,.15); z-index: 50; }
    .panel-head { display: flex; justify-content: space-between; align-items: center; padding: 10px 12px; border-bottom: 1px solid #e2e8f0; }
    .link { border: 0; background: none; color: #1d4ed8; cursor: pointer; }
    .empty { padding: 16px; color: #64748b; }
    .alerts { padding: 8px 12px; border-bottom: 1px solid #e2e8f0; background: #f8fafc; }
    .item { display: flex; flex-direction: column; gap: 2px; width: 100%; text-align: left; border: 0; border-bottom: 1px solid #f1f5f9; background: #fff; padding: 10px 12px; cursor: pointer; }
    .item.unread { background: #eff6ff; }
    .item span { color: #334155; font-size: 13px; }
    .item small { color: #94a3b8; font-size: 11px; }
  `],
})
export class BellComponent implements OnInit, OnDestroy {
  unread = 0;
  items: any[] = [];
  open = false;
  private timer: any;
  private lastTop = 0;
  canAlert = typeof Notification !== 'undefined';
  permission: string = this.canAlert ? Notification.permission : 'denied';

  constructor(private readonly http: HttpClient, private readonly router: Router, private readonly cdr: ChangeDetectorRef, private readonly zone: NgZone) {}

  ngOnInit(): void {
    this.load();
    this.zone.runOutsideAngular(() => (this.timer = setInterval(() => this.zone.run(() => this.load()), 60_000)));
  }
  ngOnDestroy(): void { clearInterval(this.timer); }

  async load(): Promise<void> {
    try {
      const r: any = await firstValueFrom(this.http.get('/api/messages/notifications'));
      this.zone.run(() => { this.unread = r.unread; this.items = r.items; this.cdr.detectChanges(); });
      // Phase 16.6 – alert on the phone for anything new since the last check
      const top = Number(r.items[0]?.id || 0);
      if (this.lastTop && top > this.lastTop) {
        for (const n of r.items.filter((x: any) => Number(x.id) > this.lastTop && !x.read_at).slice(0, 3).reverse()) await this.alert(n);
      }
      this.lastTop = Math.max(this.lastTop, top);
    } catch { /* not logged in yet */ }
  }
  async askAlerts(): Promise<void> {
    if (!this.canAlert) return;
    this.permission = await Notification.requestPermission();
    if (this.permission === 'granted') await this.alert({ title: 'Phone alerts are on', message: 'New jobs, approvals and messages will show here.', link: '/dashboard' });
    this.cdr.detectChanges();
  }
  private async alert(n: any): Promise<void> {
    if (!this.canAlert || Notification.permission !== 'granted') return;
    const opts: any = { body: n.message, icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', tag: 'engage-' + (n.id || 'x'), data: { link: n.link || '/dashboard' } };
    const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : undefined;
    if (reg) await reg.showNotification(n.title, opts);
    else new Notification(n.title, opts);
  }
  async toggle(): Promise<void> { this.open = !this.open; if (this.open) await this.load(); }
  async readAll(): Promise<void> { await firstValueFrom(this.http.post('/api/messages/notifications/read', { id: 'all' })); await this.load(); }
  async go(n: any): Promise<void> {
    if (!n.read_at) await firstValueFrom(this.http.post('/api/messages/notifications/read', { id: n.id }));
    this.open = false;
    await this.load();
    if (n.link) this.router.navigateByUrl(n.link);
  }
}
