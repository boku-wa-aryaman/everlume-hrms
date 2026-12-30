import { Component, effect, inject, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { HrOverview, HrService, RosterEmployee } from '../../services/hr.service';

@Component({
  selector: 'app-hr-dashboard',
  imports: [RouterLink],
  template: `
    <header class="head">
      <h1>HR Dashboard</h1>
      <p>{{ hr.departmentId() ? 'Department view' : 'Company-wide view' }}</p>
    </header>

    @if (error()) {
      <p class="alert">{{ error() }}</p>
    }

    @if (overview(); as data) {
      <div class="cards">
        <section class="panel stat">
          Total headcount<strong>{{ data.headcount }}</strong>
          <span class="muted">{{ hr.departmentId() ? 'In this department' : 'All departments' }}</span>
        </section>
        <section class="panel stat">
          Probation<strong>{{ data.probation }}</strong>
          <span class="muted">Active</span>
        </section>
      </div>

      <section class="panel table-panel">
        <table>
          <thead>
            <tr><th>Work queue</th><th>Pending</th><th>Action</th></tr>
          </thead>
          <tbody>
            <tr>
              <td>Attendance queries awaiting reply</td>
              <td>{{ data.queriesAwaitingReply }}</td>
              <td><a class="link" routerLink="/hr/attendance/shortfall">Open</a></td>
            </tr>
            <tr>
              <td>Attendance corrections</td>
              <td>{{ data.pendingCorrections }}</td>
              <td><a class="link" routerLink="/hr/attendance/corrections">Review corrections</a></td>
            </tr>
            <tr>
              <td>Profile requests</td>
              <td>{{ data.pendingProfileRequests }}</td>
              <td><a class="link" routerLink="/hr/profile-requests">Review requests</a></td>
            </tr>
          </tbody>
        </table>
      </section>
    }

    @if (hr.departmentId()) {
      <h2>Team members ({{ employees().length }})</h2>
      <div class="bar">
        <input #search type="search" placeholder="Name, employee ID or email" (keyup.enter)="find(search.value)" />
        <button type="button" class="btn btn-ghost" (click)="find(search.value)">Search</button>
      </div>
      <section class="panel table-panel">
        <table>
          <thead>
            <tr><th>Employee</th><th>ID</th><th>Designation</th><th>Managers</th><th>Status</th><th>Action</th></tr>
          </thead>
          <tbody>
            @for (person of employees(); track person.id) {
              <tr>
                <td>{{ person.fullName }}</td>
                <td>{{ person.employeeCode }}</td>
                <td>{{ person.designation || '—' }}</td>
                <td>{{ person.manager || '—' }}</td>
                <td>{{ person.status }}</td>
                <td><a class="link" [routerLink]="['/hr/employees', person.id]">View profile</a></td>
              </tr>
            } @empty {
              <tr><td colspan="6" class="muted">No employees match.</td></tr>
            }
          </tbody>
        </table>
      </section>
    } @else {
      <p class="muted">Choose a department at the top to see its employees.</p>
    }
  `,
  styleUrl: './hr.scss',
})
export class HrDashboardPage {
  readonly hr = inject(HrService);
  readonly overview = signal<HrOverview | null>(null);
  readonly employees = signal<RosterEmployee[]>([]);
  readonly error = signal('');
  private search = '';

  constructor() {
    effect(() => {
      this.hr.date();
      this.hr.departmentId();
      untracked(() => this.load());
    });
  }

  find(value: string) {
    this.search = value.trim();
    this.loadRoster();
  }

  private load() {
    this.hr.overview().subscribe({
      next: (data) => this.overview.set(data),
      error: (err) => this.error.set(err?.error?.error || 'Unable to load the dashboard.'),
    });
    if (this.hr.departmentId()) {
      this.search = '';
      this.loadRoster();
    }
  }

  private loadRoster() {
    this.hr.roster(this.search).subscribe({
      next: (response) => this.employees.set(response.employees),
      error: (err) => this.error.set(err?.error?.error || 'Unable to load employees.'),
    });
  }
}
