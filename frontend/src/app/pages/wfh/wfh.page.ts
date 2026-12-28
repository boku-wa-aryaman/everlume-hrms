import { attendanceBase } from '../attendance/attendance-base';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../services/auth.service';
import { EmployeeService } from '../../services/employee.service';

@Component({
  selector: 'app-wfh-page',
  imports: [FormsModule, RouterLink],
  templateUrl: './wfh.page.html',
  styleUrl: './wfh.page.scss',
})
export class WfhPage implements OnInit {
  private readonly employees = inject(EmployeeService);
  readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  readonly back = attendanceBase(this.router.url);

  readonly error = signal('');
  readonly success = signal('');
  readonly loading = signal(false);

  startDate = '';
  endDate = '';
  loginTime = '09:00';
  logoutTime = '18:00';
  breakMinutes = 60;
  description = '';

  ngOnInit() {
    const date = this.route.snapshot.queryParamMap.get('date') || '';
    this.startDate = date;
    this.endDate = date;
  }

  plannedHours() {
    if (!this.loginTime || !this.logoutTime) {
      return '';
    }
    const start = this.minutes(this.loginTime);
    let end = this.minutes(this.logoutTime);
    if (end < start) {
      end += 24 * 60;
    }
    const hours = Math.max(end - start - Number(this.breakMinutes || 0), 0) / 60;
    return `${hours}h`;
  }

  submit() {
    this.error.set('');
    this.success.set('');
    if (!this.startDate || !this.endDate) {
      this.error.set('Enter the start date and end date.');
      return;
    }
    this.loading.set(true);
    const form = new FormData();
    form.append('startDate', this.startDate);
    form.append('endDate', this.endDate);
    form.append('loginTime', this.loginTime);
    form.append('logoutTime', this.logoutTime);
    form.append('breakMinutes', String(this.breakMinutes || 0));
    form.append('description', this.description.trim());
    this.employees.submitWfh(form).subscribe({
      next: (response) => {
        this.loading.set(false);
        this.success.set(response.message);
      },
      error: (err) => {
        this.loading.set(false);
        this.error.set(err?.error?.error || 'Unable to send the work from home request.');
      },
    });
  }

  cancel() {
    void this.router.navigateByUrl(this.back);
  }

  private minutes(value: string) {
    const [hours, minutes] = value.split(':').map(Number);
    return hours * 60 + minutes;
  }
}
