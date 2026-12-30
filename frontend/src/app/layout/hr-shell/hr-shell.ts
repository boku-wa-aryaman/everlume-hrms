import { Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { Department, HrService } from '../../services/hr.service';
import { EmployeeService } from '../../services/employee.service';
import { PortalHeader } from '../portal-header/portal-header';

@Component({
  selector: 'app-hr-shell',
  imports: [RouterOutlet, PortalHeader],
  templateUrl: './hr-shell.html',
  styleUrls: ['../employee-shell/employee-shell.scss', './hr-shell.scss'],
})
export class HrShell {
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly employees = inject(EmployeeService);
  readonly hr = inject(HrService);
  readonly departments = signal<Department[]>([]);
  readonly total = signal(0);
  readonly departmentValue = computed(() => {
    const id = this.hr.departmentId();
    return id ? String(id) : '';
  });

  constructor() {
    this.refreshUnread();
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => {
        this.refreshUnread();
      });
    // Headcounts depend on the chosen date, so reload them when it changes.
    effect(() => {
      this.hr.date();
      untracked(() =>
        this.hr.departments().subscribe((response) => {
          this.departments.set(response.departments);
          this.total.set(response.total);
        }),
      );
    });
  }

  private refreshUnread() {
    this.employees.listNotifications('hr').subscribe({ error: () => undefined });
  }

  changeDate(event: Event) {
    const value = (event.target as HTMLInputElement).value;
    if (value) {
      this.hr.date.set(value);
    }
  }

  changeDepartment(event: Event) {
    const value = Number((event.target as HTMLSelectElement).value) || null;
    this.hr.departmentId.set(value);
  }
}
