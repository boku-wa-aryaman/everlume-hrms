import { Component } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';

@Component({
  selector: 'app-hr-attendance-tabs',
  imports: [RouterLink, RouterLinkActive],
  template: `
    <nav>
      <a routerLink="/hr/attendance" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: true }">Attendance</a>
      <a routerLink="/hr/attendance/corrections" routerLinkActive="active">Corrections</a>
      <a routerLink="/hr/attendance/shortfall" routerLinkActive="active">Shortfall</a>
    </nav>
  `,
  styles: `
    nav { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 14px; }
    a { border-radius: 999px; padding: 8px 14px; background: var(--card); color: inherit; font-weight: 600; text-decoration: none; }
    a.active { background: var(--teal); color: #fff; }
  `,
})
export class HrAttendanceTabs {}
