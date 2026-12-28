import { DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { attendanceBase } from '../attendance/attendance-base';
import { AttendanceService, Query } from '../../services/attendance.service';
import { QueryThread } from './query-thread';

@Component({
  selector: 'app-attendance-queries',
  imports: [DatePipe, RouterLink, QueryThread],
  template: `
    <header>
      <h1>Attendance queries</h1>
      <p><a [routerLink]="back">Back to attendance</a> · Reply to HR about a week with missing hours.</p>
    </header>
    @if (error()) {
      <p class="alert">{{ error() }}</p>
    }
    @for (query of queries(); track query.id) {
      <section>
        <h2>Week of {{ query.weekStart | date: 'd MMM y' }} · {{ query.status }}</h2>
        <app-query-thread [query]="query" (changed)="replace($event)" />
      </section>
    } @empty {
      <section>HR has not raised any queries.</section>
    }
  `,
  styles: `
    h1, h2, p { margin: 0; }
    header { margin-bottom: 16px; }
    h2 { font-size: 16px; }
    section { background: var(--card); border-radius: 14px; box-shadow: var(--shadow); padding: 16px 20px; margin-bottom: 16px; max-width: 720px; }
  `,
})
export class AttendanceQueriesPage {
  private readonly api = inject(AttendanceService);
  readonly back = attendanceBase(inject(Router).url);
  readonly queries = signal<Query[]>([]);
  readonly error = signal('');

  constructor() {
    this.api.myQueries().subscribe({
      next: (response) => this.queries.set(response.queries),
      error: (err) => this.error.set(err?.error?.error || 'Unable to load queries.'),
    });
  }

  replace(query: Query) {
    this.queries.update((items) => items.map((item) => (item.id === query.id ? query : item)));
  }
}
