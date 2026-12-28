import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { AttendanceDay } from '../../models';
import { EmployeeService } from '../../services/employee.service';
import { attendanceBase } from './attendance-base';

@Component({
  selector: 'app-attendance-page',
  imports: [FormsModule],
  templateUrl: './attendance.page.html',
  styleUrl: './attendance.page.scss',
})
export class AttendancePage implements OnInit {
  private readonly employees = inject(EmployeeService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  readonly weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  readonly legends = ['Present', 'Leave', 'WFH', 'Missing punch', 'Absent', 'Weekly off', 'Scheduled', 'Holiday'];
  readonly year = signal(new Date().getFullYear());
  readonly month = signal(new Date().getMonth() + 1);
  readonly days = signal<AttendanceDay[]>([]);
  readonly today = signal('');
  readonly selected = signal<AttendanceDay | null>(null);
  readonly error = signal('');
  readonly loading = signal(false);
  readonly saving = signal(false);

  punchInEdit = '';
  punchOutEdit = '';
  private pendingPunch: string | null = null;

  readonly monthLabel = computed(() =>
    new Date(this.year(), this.month() - 1, 1).toLocaleString('en-GB', { month: 'long', year: 'numeric' }),
  );

  readonly cells = computed(() => {
    const days = this.days();
    if (!days.length) {
      return [];
    }
    const blanks = days[0].weekday;
    return [...Array(blanks).fill(null), ...days];
  });

  ngOnInit() {
    this.pendingPunch = this.route.snapshot.queryParamMap.get('punch');
    this.loadMonth();
  }

  loadMonth() {
    this.loading.set(true);
    this.error.set('');
    this.employees.getAttendanceMonth(this.year(), this.month()).subscribe({
      next: (response) => {
        this.days.set(response.days);
        this.today.set(response.today);
        const selected = this.selected();
        if (selected) {
          const next = response.days.find((day) => day.date === selected.date) ?? null;
          this.selected.set(next);
          if (next) {
            this.punchInEdit = next.punchIn || '';
            this.punchOutEdit = next.punchOut || '';
          }
        }
        this.loading.set(false);
        this.openRequestedPunch();
      },
      error: (err) => {
        this.loading.set(false);
        this.error.set(err?.error?.error || 'Unable to load attendance.');
      },
    });
  }

  private openRequestedPunch() {
    const kind = this.pendingPunch;
    if (kind !== 'in' && kind !== 'out') {
      return;
    }
    const today = this.days().find((day) => day.date === this.today());
    if (!today) {
      const now = new Date();
      if (this.year() !== now.getFullYear() || this.month() !== now.getMonth() + 1) {
        this.year.set(now.getFullYear());
        this.month.set(now.getMonth() + 1);
        this.loadMonth();
      }
      return;
    }
    this.pendingPunch = null;
    this.openDay(today);
    if (!today.hidePunches) {
      const now = new Date();
      const clock = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      if (kind === 'in' && !this.punchInEdit) {
        this.punchInEdit = clock;
      }
      if (kind === 'out' && !this.punchOutEdit) {
        this.punchOutEdit = clock;
      }
    }
    setTimeout(() => document.getElementById(kind === 'out' ? 'punchOutEdit' : 'punchInEdit')?.focus());
  }

  shiftMonth(delta: number) {
    const next = new Date(this.year(), this.month() - 1 + delta, 1);
    this.year.set(next.getFullYear());
    this.month.set(next.getMonth() + 1);
    this.selected.set(null);
    this.loadMonth();
  }

  goToday() {
    const now = new Date();
    this.year.set(now.getFullYear());
    this.month.set(now.getMonth() + 1);
    this.loadMonth();
  }

  openDay(day: AttendanceDay | null) {
    if (!day) {
      return;
    }
    this.selected.set(day);
    this.punchInEdit = day.punchIn || '';
    this.punchOutEdit = day.punchOut || '';
    this.error.set('');
  }

  closeDay() {
    this.selected.set(null);
  }

  dateLabel(value: string) {
    const [year, month, day] = value.split('-').map(Number);
    return new Date(year, month - 1, day).toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  }

  workedHours() {
    if (!this.punchInEdit || !this.punchOutEdit) {
      return 'Pending';
    }
    const start = this.minutes(this.punchInEdit);
    const end = this.minutes(this.punchOutEdit);
    if (end < start) {
      return 'Pending';
    }
    const hours = (end - start) / 60;
    return `${hours.toFixed(hours % 1 === 0 ? 0 : 1)}h`;
  }

  savePunches() {
    const day = this.selected();
    if (!day?.canEditPunches) {
      return;
    }
    this.saving.set(true);
    this.error.set('');
    this.employees.savePunches(day.date, this.punchInEdit, this.punchOutEdit).subscribe({
      next: () => {
        this.saving.set(false);
        this.loadMonth();
      },
      error: (err) => {
        this.saving.set(false);
        this.error.set(err?.error?.error || 'Unable to save punches.');
      },
    });
  }

  openRequest(path: string) {
    const date = this.selected()?.date;
    void this.router.navigate([path.replace('/attendance', attendanceBase(this.router.url))], { queryParams: date ? { date } : {} });
  }

  // Past, and older than the editing window (this week and last week).
  isLocked(day: AttendanceDay) {
    return !day.canEditPunches && day.date < this.today();
  }

  needsPunch(day: AttendanceDay) {
    return day.canEditPunches && (day.status === 'Absent' || day.status === 'Missing punch');
  }

  statusClass(status: string) {
    return status.toLowerCase().replace(/\s+/g, '-');
  }

  private minutes(value: string) {
    const [hours, minutes] = value.split(':').map(Number);
    return hours * 60 + minutes;
  }
}
