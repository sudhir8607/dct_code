import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';

@Component({
  selector: 'engage-login',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './login.component.html',
  styleUrl: './login.component.css',
})
export class LoginComponent {
  userId = '';
  password = '';
  showPassword = false;
  busy = false;
  error = '';
  info = '';

  constructor(private readonly cdr: ChangeDetectorRef, private readonly auth: AuthService, private readonly router: Router, route: ActivatedRoute) {
    this.info = route.snapshot.queryParamMap.get('msg') || '';
  }

  async submit(): Promise<void> {
    if (!this.userId.trim() || !this.password) {
      this.error = 'Enter your user ID and password';
      return;
    }
    this.busy = true;
    this.error = '';
    this.info = '';
    try {
      await this.auth.login(this.userId.trim(), this.password);
      const me = this.auth.me();
      this.router.navigate([me?.mustChangePassword ? '/change-password' : '/dashboard']);
    } catch (err: any) {
      this.error = err?.error?.error || 'Could not log in. Please try again.';
      this.password = '';
    } finally {
      this.busy = false;
      this.cdr.detectChanges();
    }
  }
}
