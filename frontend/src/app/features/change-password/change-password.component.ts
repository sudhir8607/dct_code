import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ChangeDetectorRef, Component } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';

@Component({
  selector: 'engage-change-password',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="card">
      <h3>Change password</h3>
      <p class="hint" *ngIf="auth.me()?.mustChangePassword">Your password was reset by the administrator. Please choose a new one to continue.</p>
      <p class="hint">At least 8 characters, with a letter and a number.</p>
      <div class="banner error" *ngIf="error">{{ error }}</div>
      <div class="banner ok" *ngIf="done">Password changed.</div>
      <form (ngSubmit)="save()">
        <label>Current password <input type="password" name="cur" [(ngModel)]="current" autocomplete="current-password" /></label>
        <label>New password <input type="password" name="new" [(ngModel)]="next" autocomplete="new-password" /></label>
        <label>Confirm new password <input type="password" name="conf" [(ngModel)]="confirm" autocomplete="new-password" /></label>
        <button type="submit" [disabled]="busy">{{ busy ? 'Saving…' : 'Change password' }}</button>
      </form>
    </div>
  `,
  styles: [`
    .card { max-width: 420px; background: #fff; border-radius: 12px; padding: 24px; box-shadow: 0 2px 10px rgba(0,0,0,.06); }
    h3 { margin: 0 0 8px; } .hint { color: #6b7a8f; font-size: 13px; margin: 0 0 10px; }
    label { display: block; font-size: 13px; font-weight: 600; color: #34465e; margin: 12px 0; }
    input { display: block; width: 100%; box-sizing: border-box; margin-top: 6px; padding: 9px 11px; border: 1px solid #cdd6e2; border-radius: 8px; }
    button { margin-top: 8px; padding: 10px 18px; border: 0; border-radius: 8px; background: #1f3b63; color: #fff; font-weight: 600; cursor: pointer; }
    .banner { padding: 9px 12px; border-radius: 8px; font-size: 13px; } .error { background: #fdecec; color: #a12626; } .ok { background: #e7f6ec; color: #1d6b36; }
  `],
})
export class ChangePasswordComponent {
  current = '';
  next = '';
  confirm = '';
  busy = false;
  error = '';
  done = false;

  constructor(private readonly cdr: ChangeDetectorRef, public readonly auth: AuthService, private readonly http: HttpClient, private readonly router: Router) {}

  async save(): Promise<void> {
    this.error = '';
    this.done = false;
    if (this.next !== this.confirm) {
      this.error = 'New passwords do not match';
      return;
    }
    this.busy = true;
    try {
      await firstValueFrom(this.http.post('/api/auth/change-password', { currentPassword: this.current, newPassword: this.next }));
      const wasForced = this.auth.me()?.mustChangePassword;
      this.auth.markPasswordChanged();
      this.done = true;
      this.current = this.next = this.confirm = '';
      if (wasForced) this.router.navigate(['/dashboard']);
    } catch (err: any) {
      this.error = err?.error?.error || 'Could not change password';
    } finally {
      this.busy = false;
      this.cdr.detectChanges();
    }
  }
}
