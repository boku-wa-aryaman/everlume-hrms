import { DatePipe } from '@angular/common';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { AttendanceService, Query, ShortfallRow, thisMonth } from '../../services/attendance.service';
import { HrService } from '../../services/hr.service';
import { QueryThread } from '../attendance-queries/query-thread';
import { HrAttendanceTabs } from './hr-attendance-tabs';

const keyOf = (row: ShortfallRow) => `${row.employeeId}:${row.weekStart}`;

@Component({
  selector: 'app-hr-shortfall',
  imports: [DatePipe, RouterLink, QueryThread, HrAttendanceTabs],
  template: `
    <header class="head">
      <h1>Employee Attendance</h1>
      <p>Finished weeks with fewer hours than required</p>
    </header>
    <app-hr-attendance-tabs />

    @if (error()) {
      <p class="alert">{{ error() }}</p>
    }
    @if (message()) {
      <p class="success">{{ message() }}</p>
    }
    @for (line of skipped(); track line) {
      <p class="alert">{{ line }}</p>
    }

    <div class="panel bar">
      <input
        type="search"
        class="grow"
        placeholder="Search name or employee ID"
        [value]="search()"
        (input)="onSearch($event)"
      />
      @if (search()) {
        <button type="button" class="btn btn-ghost" (click)="search.set('')">Clear</button>
      }
      <label>Month <input type="month" [value]="month()" (change)="chooseMonth($event)" /></label>
    </div>

    <div class="panel bar">
        <label class="check">
          <input type="checkbox" [checked]="allSelected()" [disabled]="!eligible().length" (change)="toggleAll()" />
          Select all
        </label>
        <button type="button" class="btn btn-primary" [disabled]="!chosen().length || busy()" (click)="send()">
          Send Mail ({{ chosen().length }})
        </button>
      </div>
      <section class="panel table-panel">
        <table>
          <thead>
            <tr><th></th><th>Employee</th><th>Week</th><th>Hours</th><th>Attendance issue</th><th>Action</th></tr>
          </thead>
          <tbody>
            @for (row of visibleRows(); track key(row)) {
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
              <tr>
                <td colspan="6" class="muted">
                  {{ search() ? 'No shortfall for this employee in finished weeks of this month.' : 'No shortfall in finished weeks of this month.' }}
                </td>
              </tr>
            }
          </tbody>
        </table>
      </section>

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
  private readonly route = inject(ActivatedRoute);
  private linkedRequest = Number(this.route.snapshot.queryParamMap.get('request')) || null;

  readonly month = signal(thisMonth());
  readonly search = signal('');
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

  readonly visibleRows = computed(() => this.rows().filter((row) => this.matches(row.fullName, row.employeeCode)));
  readonly eligible = computed(() => this.visibleRows().filter((row) => !row.isSelf && !row.remindedToday));
  readonly chosen = computed(() => this.eligible().filter((row) => this.selected().has(keyOf(row))));
  readonly allSelected = computed(() => !!this.eligible().length && this.chosen().length === this.eligible().length);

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

  onSearch(event: Event) {
    this.search.set((event.target as HTMLInputElement).value.trim());
    this.selected.set(new Set());
  }

  private matches(name: string, code = '') {
    const text = this.search().toLowerCase();
    return !text || name.toLowerCase().includes(text) || code.toLowerCase().includes(text);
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
    this.api.allQueries(department).subscribe({
      next: (response) => {
        this.queries.set(response.queries);
        this.openLinked();
      },
      error: (err) => this.error.set(err?.error?.error || 'Unable to load attendance queries.'),
    });
  }

  private openLinked() {
    if (this.linkedRequest == null) {
      return;
    }
    const id = this.linkedRequest;
    this.linkedRequest = null;
    const query = this.queries().find((item) => item.id === id);
    if (query) {
      this.opened.set(query);
    } else {
      this.error.set('This attendance query is not in the current list.');
    }
  }
}
