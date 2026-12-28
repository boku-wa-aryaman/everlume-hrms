import { DatePipe } from '@angular/common';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AttendanceService, Query, ShortfallRow, thisMonth } from '../../services/attendance.service';
import { HrService } from '../../services/hr.service';
import { QueryThread } from '../attendance-queries/query-thread';

const keyOf = (row: ShortfallRow) => `${row.employeeId}:${row.weekStart}`;

@Component({
  selector: 'app-hr-shortfall',
  imports: [DatePipe, RouterLink, QueryThread],
  template: `
    <header class="head">
      <h1>Attendance Shortfall</h1>
      <p>Finished weeks with fewer hours than required</p>
    </header>

    <div class="tabs">
      <button type="button" [class.active]="view() === 'short'" (click)="view.set('short')">
        Shortfall ({{ rows().length }})
      </button>
      <button type="button" [class.active]="view() === 'queries'" (click)="view.set('queries')">
        Queries{{ waiting() ? ' (' + waiting() + ' awaiting your reply)' : '' }}
      </button>
    </div>

    @if (error()) {
      <p class="alert">{{ error() }}</p>
    }
    @if (message()) {
      <p class="success">{{ message() }}</p>
    }
    @for (line of skipped(); track line) {
      <p class="alert">{{ line }}</p>
    }

    @if (view() === 'short') {
      <div class="panel bar">
        <label class="check">
          <input type="checkbox" [checked]="allSelected()" [disabled]="!eligible().length" (change)="toggleAll()" />
          Select all
        </label>
        <button type="button" class="btn btn-primary" [disabled]="!chosen().length || busy()" (click)="send()">
          Send Mail ({{ chosen().length }})
        </button>
        <span class="grow"></span>
        <label>Month <input type="month" [value]="month()" (change)="chooseMonth($event)" /></label>
      </div>
      <section class="panel table-panel">
        <table>
          <thead>
            <tr><th></th><th>Employee</th><th>Week</th><th>Hours</th><th>Attendance issue</th><th>Action</th></tr>
          </thead>
          <tbody>
            @for (row of rows(); track key(row)) {
              <tr [class.selected]="selected().has(key(row))">
                <td>
                  <input
                    type="checkbox"
                    [attr.aria-label]="'Select ' + row.fullName + ' ' + row.weekStart"
                    [disabled]="row.isSelf || row.remindedToday"
                    [checked]="selected().has(key(row))"
                    (change)="toggle(row)"
                  />
                </td>
                <td>{{ row.fullName }}<div class="muted">{{ row.department }}</div></td>
                <td>{{ row.weekStart | date: 'd MMM' }} – {{ row.weekEnd | date: 'd MMM' }}</td>
                <td><strong class="warning">{{ row.worked }}h</strong> of {{ row.required }}h</td>
                <td>
                  @for (group of grouped(row); track group.text) {
                    <div><strong>{{ group.text }}:</strong> {{ group.days }}</div>
                  }
                  @if (row.waiting) {
                    <div class="muted">Includes {{ row.waiting }}h awaiting manager approval</div>
                  }
                </td>
                <td>
                  <a class="link" routerLink="/hr/attendance" [queryParams]="{ employee: row.employeeId, month: month() }">
                    Fix
                  </a>
                  @if (!row.isSelf) {
                    <button type="button" class="link" (click)="openRow(row)">Query</button>
                  }
                  @if (row.remindedToday) {
                    <div class="muted">Reminded today</div>
                  }
                  @if (row.awaitingHr) {
                    <div class="warning">Employee replied</div>
                  }
                </td>
              </tr>
            } @empty {
              <tr><td colspan="6" class="muted">No shortfall in finished weeks of this month.</td></tr>
            }
          </tbody>
        </table>
      </section>
    } @else {
      <section class="panel table-panel">
        <table>
          <thead><tr><th>Employee</th><th>Week of</th><th>Latest message</th><th>Status</th><th></th></tr></thead>
          <tbody>
            @for (query of queries(); track query.id) {
              <tr class="clickable" (click)="opened.set(query)">
                <td>{{ query.employeeName }}</td>
                <td>{{ query.weekStart | date: 'd MMM y' }}</td>
                <td>{{ query.messages.at(-1)?.body }}</td>
                <td>
                  {{ query.status }}
                  @if (query.awaitingHr && query.status === 'Open') {
                    <div class="warning">Awaiting your reply</div>
                  }
                </td>
                <td><button type="button" class="link">Open</button></td>
              </tr>
            } @empty {
              <tr><td colspan="5" class="muted">No queries yet.</td></tr>
            }
          </tbody>
        </table>
      </section>
    }

    @if (opened(); as query) {
      <div class="modal-backdrop" (click)="opened.set(null)">
        <section class="panel" (click)="$event.stopPropagation()">
          <h2>{{ query.employeeName }} · week of {{ query.weekStart | date: 'd MMM' }}</h2>
          <app-query-thread [query]="query" [canResolve]="true" (changed)="updated($event)" />
          <div class="bar end"><button type="button" class="btn btn-ghost" (click)="opened.set(null)">Close</button></div>
        </section>
      </div>
    }

    @if (starting(); as row) {
      <div class="modal-backdrop">
        <section class="panel">
          <h2>Query {{ row.fullName }} · week of {{ row.weekStart | date: 'd MMM' }}</h2>
          <textarea #first rows="3" maxlength="1000" placeholder="What would you like to ask?"></textarea>
          <div class="bar end">
            <button type="button" class="btn btn-ghost" (click)="starting.set(null)">Cancel</button>
            <button type="button" class="btn btn-primary" (click)="start(row, first.value)">Send</button>
          </div>
        </section>
      </div>
    }
  `,
  styleUrl: './hr.scss',
})
export class HrShortfallPage {
  private readonly api = inject(AttendanceService);
  private readonly hr = inject(HrService);

  readonly month = signal(thisMonth());
  readonly view = signal<'short' | 'queries'>('short');
  readonly rows = signal<ShortfallRow[]>([]);
  readonly queries = signal<Query[]>([]);
  readonly selected = signal<Set<string>>(new Set());
  readonly opened = signal<Query | null>(null);
  readonly starting = signal<ShortfallRow | null>(null);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly message = signal('');
  readonly skipped = signal<string[]>([]);
  readonly key = keyOf;

  readonly eligible = computed(() => this.rows().filter((row) => !row.isSelf && !row.remindedToday));
  readonly chosen = computed(() => this.eligible().filter((row) => this.selected().has(keyOf(row))));
  readonly allSelected = computed(() => !!this.eligible().length && this.chosen().length === this.eligible().length);
  readonly waiting = computed(() => this.queries().filter((item) => item.awaitingHr && item.status === 'Open').length);

  constructor() {
    effect(() => {
      this.hr.departmentId();
      untracked(() => this.load());
    });
  }

  // Days with the same problem share one line.
  grouped(row: ShortfallRow) {
    const groups = new Map<string, string[]>();
    for (const issue of row.issues) {
      groups.set(issue.text, [...(groups.get(issue.text) ?? []), issue.label]);
    }
    return [...groups].map(([text, days]) => ({ text, days: days.join(', ') }));
  }

  chooseMonth(event: Event) {
    const value = (event.target as HTMLInputElement).value;
    if (value) {
      this.month.set(value);
      this.load();
    }
  }

  toggle(row: ShortfallRow) {
    const next = new Set(this.selected());
    if (!next.delete(keyOf(row))) {
      next.add(keyOf(row));
    }
    this.selected.set(next);
  }

  toggleAll() {
    this.selected.set(new Set(this.allSelected() ? [] : this.eligible().map(keyOf)));
  }

  send() {
    this.busy.set(true);
    this.clearMessages();
    this.api.remind(this.chosen().map(({ employeeId, weekStart }) => ({ employeeId, weekStart }))).subscribe({
      next: (result) => {
        this.busy.set(false);
        this.message.set(
          `${result.queued} reminder(s) queued. Employees can see them in the portal. Attendance records are unchanged.`,
        );
        this.skipped.set(result.skipped);
        this.load();
      },
      error: (err) => {
        this.busy.set(false);
        this.error.set(err?.error?.error || 'Unable to send reminders.');
      },
    });
  }

  openRow(row: ShortfallRow) {
    const existing = this.queries().find((item) => item.id === row.queryId);
    if (existing) {
      this.opened.set(existing);
    } else {
      this.starting.set(row);
    }
  }

  start(row: ShortfallRow, body: string) {
    if (!body.trim()) {
      return;
    }
    this.api.startQuery(row.employeeId, row.weekStart, body.trim()).subscribe({
      next: (query) => {
        this.starting.set(null);
        this.opened.set(query);
        this.load();
      },
      error: (err) => this.error.set(err?.error?.error || 'Unable to send.'),
    });
  }

  updated(query: Query) {
    this.opened.set(query);
    this.load();
  }

  private clearMessages() {
    this.error.set('');
    this.message.set('');
    this.skipped.set([]);
  }

  private load() {
    const department = this.hr.departmentId();
    this.api.shortfall(this.month(), department).subscribe({
      next: (response) => {
        this.rows.set(response.rows);
        this.selected.set(new Set());
      },
      error: (err) => this.error.set(err?.error?.error || 'Unable to load the shortfall list.'),
    });
    this.api.allQueries(department).subscribe((response) => this.queries.set(response.queries));
  }
}
