import { Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { EmployeeService } from '../../services/employee.service';
import { PortalHeader } from '../portal-header/portal-header';

@Component({
  selector: 'app-employee-shell',
  imports: [RouterOutlet, PortalHeader],
  templateUrl: './employee-shell.html',
  styleUrl: './employee-shell.scss',
})
export class EmployeeShell {
  private readonly employees = inject(EmployeeService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    this.refreshUnread();
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => this.refreshUnread());
  }

  private refreshUnread() {
    this.employees.listNotifications().subscribe({ error: () => undefined });
  }
}
