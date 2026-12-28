import { Component, computed, inject, signal } from '@angular/core';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { EMPLOYEE_STEPS, HR_STEPS, LOGIN_STEP } from './models';
import { ChangePasswordDialog } from './layout/change-password/change-password';
import { AuthService } from './services/auth.service';
import { ThemeService } from './services/theme.service';

@Component({
  imports: [RouterOutlet, ChangePasswordDialog],
  selector: 'app-root',
  styleUrl: './app.scss',
  templateUrl: './app.html',
})
export class App {
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly theme = inject(ThemeService);
  private readonly currentUrl = signal(this.router.url.split('?')[0]);

  readonly steps = computed(() => {
    if (!this.auth.isAuthenticated()) {
      return [LOGIN_STEP];
    }
    return this.currentUrl().startsWith('/hr') ? HR_STEPS : EMPLOYEE_STEPS;
  });
  readonly currentIndex = computed(() => {
    // One employee's profile or edit form counts as part of the employee list.
    const url = this.currentUrl().split('?')[0].replace(/^\/hr\/employees\/\d+(\/edit)?$/, '/hr/employees');
    if (!this.auth.isAuthenticated() || url.startsWith('/forgot-password') || url.startsWith('/login')) {
      return 0;
    }
    const index = this.steps().findIndex((step) => step.path === url);
    return index >= 0 ? index : 0;
  });
  readonly currentLabel = computed(() => this.steps()[this.currentIndex()]?.label ?? 'Everlume HRMS');
  readonly canGoBack = computed(() => this.currentIndex() > 0);
  readonly canGoForward = computed(() => this.currentIndex() < this.steps().length - 1);

  constructor() {
    this.theme.dark();
    if (this.auth.token()) {
      this.auth.refreshProfile().subscribe({ error: () => undefined });
    }
    this.router.events.pipe(filter((event) => event instanceof NavigationEnd)).subscribe((event) => {
      this.currentUrl.set(event.urlAfterRedirects.split('?')[0]);
    });
  }

  go(delta: number) {
    const nextIndex = this.currentIndex() + delta;
    const step = this.steps()[nextIndex];
    if (!step) {
      return;
    }
    void this.router.navigateByUrl(step.path);
  }
}
