import { DatePipe } from '@angular/common';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AttendanceDay } from '../../models';
import { AttendanceService, EmployeeMonth, Person, Week, thisMonth } from '../../services/attendance.service';
import { HrService } from '../../services/hr.service';
import { HrAttendanceTabs } from './hr-attendance-tabs';

@Component({
  selector: 'app-hr-attendance',
  imports: [DatePipe, RouterLink, HrAttendanceTabs],
  template: `
    <header class="head">
      <h1>Employee Attendance</h1>
      @if (employeeId() && detail(); as data) {
        <p>
          <a routerLink="/hr/attendance" [queryParams]="{ month: month() }">All employees</a> ›
          {{ data.employee.fullName }} / {{ data.employee.employeeCode }}
        </p>
      } @else {
        <p>Weekly hours for each employee. Open a name to see their calendar.</p>
      }
    </header>
    <app-hr-attendance-tabs />

    <div class="panel bar">
      <label>Month <input type="month" [value]="month()" (change)="chooseMonth($event)" /></label>
    </div>

    @if (error()) {
      <p class="alert">{{ error() }}</p>
    }

    @if (!employeeId()) {
      <section class="panel table-panel">
        <table>
          <thead>
            <tr>
              <th>Employee</th><th>Department</th>
              @for (start of weekStarts(); track start) {
                <th>Week of {{ start | date: 'd MMM' }}</th>
              }
            </tr>
          </thead>
          <tbody>
            @for (person of people(); track person.employeeId) {
              <tr>
                <td>
                  <a class="link" routerLink="/hr/attendance" [queryParams]="{ employee: person.employeeId, month: month() }">
                    {{ person.fullName }}
                  </a>
                </td>
                <td>{{ person.department || '—' }}</td>
                @for (start of weekStarts(); track start) {
                  @let week = weekFor(person.weeks, start);
                  <td [class.warning]="week?.short">{{ week ? week.worked + 'h / ' + week.required + 'h' : '—' }}</td>
                }
              </tr>
            }
          </tbody>
        </table>
      </section>
      @if (!weekStarts().length) {
        <p class="muted">No week has finished in this month yet.</p>
      }
    } @else if (detail(); as data) {
      <div class="cards">
        @for (week of data.weeks; track week.weekStart) {
          <section class="panel stat">
            {{ week.weekStart | date: 'd MMM' }} – {{ week.weekEnd | date: 'd MMM' }}
            <strong [class.warning]="week.short">{{ week.worked }}h</strong>
            <span class="muted">of {{ week.required }}h</span>
          </section>
        }
      </div>
      @if (data.employee.isSelf) {
        <p class="warning">This is your own attendance. Mark it under <a routerLink="/attendance">Attendance</a> in the employee portal.</p>
      }
      <section class="panel">
        <div class="month">
          @for (name of weekdays; track name) {
            <span class="muted">{{ name }}</span>
          }
          @for (blank of blanks(); track $index) {
            <span></span>
          }
          @for (day of data.days; track day.date) {
            <button type="button" class="cell" [attr.data-status]="day.status" (click)="openDay(day)">
              <strong>{{ day.day }}</strong>
              <small>{{ day.hidePunches ? day.status : (day.punchIn || '—') + ' to ' + (day.punchOut || '—') }}</small>
              <small>{{ day.status }}{{ day.leaveStatus === 'Pending' ? ' · leave pending' : '' }}</small>
            </button>
          }
        </div>
      </section>
    }

    @if (day(); as picked) {
      <div class="modal-backdrop">
        <section class="panel">
          <h2>{{ picked.date | date: 'EEEE, d MMM y' }}</h2>
          <p class="muted">
            {{ picked.status }}
            @if (picked.leaveName) { · {{ picked.leaveName }} ({{ picked.leaveStatus }}) }
            @if (picked.holidayName) { · {{ picked.holidayName }} }
          </p>
          @if (!picked.hidePunches) {
            <div class="tabs">
              <button type="button" [class.active]="mode() === 'punch'" (click)="choose('punch')">Punch in / out</button>
              <button type="button" [class.active]="mode() === 'leave'" (click)="choose('leave')">Add leave</button>
            </div>
          }
          @if (picked.hidePunches) {
            <p class="warning">This day is an approved full-day leave, so punches cannot be added.</p>
            <div class="bar end">
              <button type="button" class="btn btn-ghost" (click)="day.set(null)">Close</button>
            </div>
          } @else if (mode() === 'punch') {
            <div class="fields">
              <label>Punch in <input #start type="time" [value]="picked.punchIn || ''" /></label>
              <label>Punch out <input #end type="time" [value]="picked.punchOut || ''" /></label>
              <label class="wide">Reason * <input #why type="text" maxlength="500" /></label>
            </div>
            <div class="bar end">
              <button type="button" class="btn btn-ghost" (click)="day.set(null)">Cancel</button>
              <button type="button" class="btn btn-primary" [disabled]="saving()" (click)="savePunches(start.value, end.value, why.value)">
                Save punches
              </button>
            </div>
          } @else {
            <div class="fields">
              <label>Leave type
                <select #type>
                  @for (item of hrLeaveTypes(); track item.key) {
                    <option [value]="item.key">{{ item.label }}</option>
                  }
                </select>
              </label>
              <label>Duration
                <select #length>
                  <option>Full Day</option>
                  <option>Half Day</option>
                </select>
              </label>
              <label>Half (for half day)
                <select #part>
                  <option>Morning</option>
                  <option>Afternoon</option>
                </select>
              </label>
              <label class="wide">Reason * <input #note type="text" maxlength="500" /></label>
            </div>
            <p class="muted">
              Balance: casual {{ detail()?.balances?.casual }}, earned {{ detail()?.balances?.earned }}. Leave added here
              is approved immediately.
              @if (detail()?.futureYearLeave) {
                Leave in a later year can be earned leave or leave without pay. Earned leave uses this year's earned leave balance.
              }
            </p>
            <div class="bar end">
              <button type="button" class="btn btn-ghost" (click)="day.set(null)">Cancel</button>
              <button type="button" class="btn btn-primary" [disabled]="saving()" (click)="saveLeave(type.value, length.value, part.value, note.value)">
                Add leave
              </button>
            </div>
          }
          @if (dayError()) {
            <p class="warning">{{ dayError() }}</p>
          }
        </section>
      </div>
    }
  `,
  styleUrl: './hr.scss',
})
export class HrAttendancePage {
  private readonly api = inject(AttendanceService);
  private readonly hr = inject(HrService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly params = toSignal(this.route.queryParamMap, { requireSync: true });

  readonly weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  readonly employeeId = computed(() => Number(this.params().get('employee')) || null);
  readonly month = computed(() => this.params().get('month') || thisMonth());
  readonly weekStarts = signal<string[]>([]);
  readonly people = signal<(Person & { weeks: Week[] })[]>([]);
  readonly detail = signal<EmployeeMonth | null>(null);
  readonly day = signal<AttendanceDay | null>(null);
  readonly mode = signal<'punch' | 'leave'>('punch');
  readonly saving = signal(false);
  readonly error = signal('');
  readonly dayError = signal('');
  readonly blanks = computed(() => Array(this.detail()?.days[0]?.weekday ?? 0).fill(null));

  constructor() {
    effect(() => {
      this.employeeId();
      this.month();
      this.hr.departmentId();
      untracked(() => this.load());
    });
  }

  chooseMonth(event: Event) {
    const month = (event.target as HTMLInputElement).value;
    if (month) {
      void this.router.navigate([], { relativeTo: this.route, queryParams: { month }, queryParamsHandling: 'merge' });
    }
  }

  weekFor(weeks: Week[], start: string) {
    return weeks.find((week) => week.weekStart === start);
  }

  hrLeaveTypes() {
    const types = this.detail()?.leaveTypes ?? [];
    if (this.detail()?.futureYearLeave) {
      return types.filter((item) => item.key === 'earned' || item.key === 'lwp');
    }
    return types;
  }

  openDay(day: AttendanceDay) {
    const data = this.detail();
    if (!data || data.employee.isSelf || day.date > data.today) {
      return;
    }
    this.dayError.set('');
    this.mode.set('punch');
    this.day.set(day);
  }

  choose(mode: 'punch' | 'leave') {
    this.mode.set(mode);
    this.dayError.set('');
  }

  savePunches(punchIn: string, punchOut: string, reason: string) {
    this.save(this.api.addPunches(this.employeeId()!, { date: this.day()!.date, punchIn, punchOut, reason }));
  }

  saveLeave(leaveTypeKey: string, duration: string, session: string, reason: string) {
    this.save(
      this.api.addLeave(this.employeeId()!, { date: this.day()!.date, leaveTypeKey, duration, session, reason }),
    );
  }

  private save(request: ReturnType<AttendanceService['addPunches']>) {
    this.saving.set(true);
    this.dayError.set('');
    request.subscribe({
      next: () => {
        this.saving.set(false);
        this.day.set(null);
        this.load();
      },
      error: (err) => {
        this.saving.set(false);
        this.dayError.set(err?.error?.error || 'Unable to save.');
      },
    });
  }

  private load() {
    this.error.set('');
    const failed = (err: { error?: { error?: string } }) =>
      this.error.set(err?.error?.error || 'Unable to load attendance.');
    const id = this.employeeId();
    if (id) {
      this.api.employeeMonth(id, this.month()).subscribe({ next: (data) => this.detail.set(data), error: failed });
    } else {
      this.detail.set(null);
      this.api.summary(this.month(), this.hr.departmentId()).subscribe({
        next: (response) => {
          this.weekStarts.set(response.weekStarts);
          this.people.set(response.employees);
        },
        error: failed,
      });
    }
  }
}
