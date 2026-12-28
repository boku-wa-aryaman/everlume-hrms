import { Component, effect, inject, signal, untracked } from '@angular/core';
import { Router, RouterOutlet } from '@angular/router';
import { Department, HrService } from '../../services/hr.service';
import { PortalHeader } from '../portal-header/portal-header';

@Component({
  selector: 'app-hr-shell',
  imports: [RouterOutlet, PortalHeader],
  templateUrl: './hr-shell.html',
  styleUrls: ['../employee-shell/employee-shell.scss', './hr-shell.scss'],
})
export class HrShell {
  private readonly router = inject(Router);
  readonly hr = inject(HrService);
  readonly departments = signal<Department[]>([]);
  readonly total = signal(0);

  constructor() {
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

  hideScopeBar() {
    return this.router.url.startsWith('/hr/career-graphs');
  }

  changeDate(event: Event) {
    const value = (event.target as HTMLInputElement).value;
    if (value) {
      this.hr.date.set(value);
    }
  }

  changeDepartment(event: Event) {
    const value = Number((event.target as HTMLSelectElement).value);
    this.hr.departmentId.set(value || null);
    // The request queue just filters in place; elsewhere, show the department on the dashboard.
    // The employee list and forms stay where they are.
    if (!/^\/hr\/(profile-requests|corrections|documents|career-graphs|my-attendance|attendance|employees($|\/new|\/\d+\/edit))/.test(this.router.url)) {
      void this.router.navigateByUrl('/hr/dashboard');
    }
  }
}
