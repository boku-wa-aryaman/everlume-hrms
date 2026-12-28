import { DatePipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AttendanceDay, Employee, Holiday, LeaveBalances } from '../../models';
import { EmployeeService } from '../../services/employee.service';
import { PhotoService } from '../../services/photo.service';

interface WeekBar {
  label: string;
  hours: number;
}

@Component({
  selector: 'app-dashboard-page',
  imports: [RouterLink, DatePipe],
  templateUrl: './dashboard.page.html',
  styleUrl: './dashboard.page.scss',
})
export class DashboardPage implements OnInit {
  private readonly employees = inject(EmployeeService);
  readonly photos = inject(PhotoService);

  readonly today = new Date();
  readonly employee = signal<Employee | null>(null);
  readonly day = signal<AttendanceDay | null>(null);
  readonly balances = signal<LeaveBalances | null>(null);
  readonly holidays = signal<Holiday[]>([]);
  readonly week = signal<WeekBar[]>([]);
  readonly error = signal('');
  readonly photoBusy = signal(false);

  readonly leaveTotal = computed(() => {
    const balance = this.balances();
    if (!balance) {
      return 0;
    }
    return balance.casual.balance + balance.earned.balance;
  });

  readonly leaveUsed = computed(() => {
    const balance = this.balances();
    if (!balance) {
      return 0;
    }
    return balance.casual.used + balance.earned.used;
  });

  readonly leavePercent = computed(() => {
    const balance = this.balances();
    if (!balance) {
      return 0;
    }
    const accrued = balance.casual.accrued + balance.earned.accrued;
    if (!accrued) {
      return 0;
    }
    return Math.max(0, Math.min(100, Math.round((this.leaveTotal() / accrued) * 100)));
  });

  ngOnInit() {
    this.employees.getProfile().subscribe({
      next: (response) => this.employee.set(response.employee),
      error: (err) => this.error.set(err?.error?.error || 'Unable to load employee information.'),
    });
    this.loadToday();
    this.employees.getLeaveBalances().subscribe({
      next: (response) => this.balances.set(response.balances),
      error: () => undefined,
    });
    this.employees.listHolidays().subscribe({
      next: (response) => {
        const today = this.today.toLocaleDateString('en-CA');
        this.holidays.set(response.holidays.filter((item) => item.date >= today).slice(0, 3));
      },
      error: () => undefined,
    });
    this.loadWeek();
  }

  loadToday() {
    this.employees.getAttendanceDay(this.today.toLocaleDateString('en-CA')).subscribe({
      next: (day) => this.day.set(day),
      error: (err) => this.error.set(err?.error?.error || 'Unable to load today’s attendance.'),
    });
  }

  locationLine(person: Employee) {
    return [person.designation, person.department, person.workLocation, person.workMode].filter(Boolean).join(' · ');
  }

  workLine(person: Employee) {
    return [person.workLocation, person.workMode].filter(Boolean).join(' / ') || '—';
  }

  punchLabel(day: AttendanceDay) {
    if (day.hidePunches) {
      return 'On leave';
    }
    if (day.punchOut) {
      return day.punchOut;
    }
    if (day.punchIn) {
      return day.punchIn;
    }
    return 'Not punched';
  }

  punchAction(day: AttendanceDay) {
    if (day.hidePunches) {
      return null;
    }
    if (day.canPunchIn) {
      return { punch: 'in', label: 'Punch in' };
    }
    if (day.canPunchOut) {
      return { punch: 'out', label: 'Punch out' };
    }
    return null;
  }

  pickPhoto(input: HTMLInputElement) {
    input.click();
  }

  onPhoto(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) {
      return;
    }
    this.photos.beginCrop(file);
  }

  barHeight(hours: number) {
    return `${Math.max(16, Math.min(100, (hours / 8) * 100))}%`;
  }

  private loadWeek() {
    const start = this.weekStart(this.today);
    const months = new Map<string, { year: number; month: number }>();
    for (let offset = 0; offset < 5; offset += 1) {
      const day = new Date(start);
      day.setDate(start.getDate() + offset);
      months.set(`${day.getFullYear()}-${day.getMonth() + 1}`, { year: day.getFullYear(), month: day.getMonth() + 1 });
    }
    const requests = [...months.values()].map((item) => this.employees.getAttendanceMonth(item.year, item.month));
    let pending = requests.length;
    const days: AttendanceDay[] = [];
    for (const request of requests) {
      request.subscribe({
        next: (response) => {
          days.push(...response.days);
          pending -= 1;
          if (pending === 0) {
            this.week.set(this.weekBars(start, days));
          }
        },
        error: () => {
          pending -= 1;
          if (pending === 0) {
            this.week.set(this.weekBars(start, days));
          }
        },
      });
    }
  }

  private weekBars(start: Date, days: AttendanceDay[]) {
    const byDate = new Map(days.map((day) => [day.date, day]));
    const labels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
    return labels.map((label, index) => {
      const date = new Date(start);
      date.setDate(start.getDate() + index);
      const key = date.toLocaleDateString('en-CA');
      const day = byDate.get(key);
      return { label, hours: day ? this.workedHours(day) : 0 };
    });
  }

  private workedHours(day: AttendanceDay) {
    if (!day.punchIn || !day.punchOut) {
      return 0;
    }
    const start = this.minutes(day.punchIn);
    const end = this.minutes(day.punchOut);
    return end > start ? (end - start) / 60 : 0;
  }

  private minutes(value: string) {
    const [hours, minutes] = value.split(':').map(Number);
    return hours * 60 + minutes;
  }

  private weekStart(today: Date) {
    const start = new Date(today);
    const weekday = (today.getDay() + 6) % 7;
    start.setDate(today.getDate() - weekday);
    start.setHours(0, 0, 0, 0);
    return start;
  }
}
