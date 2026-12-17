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

  constructor(private readonly router: Router) {
    this.router.events
      .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd))
      .subscribe((event) => {
        const match = event.urlAfterRedirects.match(/^\/m\/([^/?#]+)/);
        if (match) {
          this.currentLabel = findModule(match[1])?.label ?? match[1];
        } else {
          this.currentLabel = 'Dashboard';
        }
      });
  }
}
