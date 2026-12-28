import { attendanceBase } from '../attendance/attendance-base';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { EmployeeService } from '../../services/employee.service';

@Component({
  selector: 'app-attendance-correction-page',
  imports: [FormsModule, RouterLink],
  templateUrl: './attendance-correction.page.html',
  styleUrl: './attendance-correction.page.scss',
})
export class AttendanceCorrectionPage implements OnInit {
  private readonly employees = inject(EmployeeService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  readonly back = attendanceBase(this.router.url);

  readonly error = signal('');
  readonly success = signal('');
  readonly loading = signal(false);
  readonly originalIn = signal('—');
  readonly originalOut = signal('—');

  workDate = '';
  requestedPunchIn = '';
  requestedPunchOut = '';
  reason = '';

  ngOnInit() {
    this.workDate = this.route.snapshot.queryParamMap.get('date') || '';
    if (this.workDate) {
      this.loadDay();
    }
  }

  loadDay() {
    if (!this.workDate) {
      return;
    }
    this.employees.getAttendanceDay(this.workDate).subscribe({
      next: (day) => {
        this.originalIn.set(day.punchIn || '—');
        this.originalOut.set(day.punchOut || 'Missing');
      },
      error: (err) => this.error.set(err?.error?.error || 'Unable to load the selected date.'),
    });
  }

  submit() {
    this.error.set('');
    this.success.set('');
    if (!this.workDate) {
      this.error.set('Choose the date to correct.');
      return;
    }
    this.loading.set(true);
    const form = new FormData();
    form.append('workDate', this.workDate);
    form.append('requestedPunchIn', this.requestedPunchIn);
    form.append('requestedPunchOut', this.requestedPunchOut);
    form.append('reason', this.reason.trim());
    this.employees.submitCorrection(form).subscribe({
      next: (response) => {
        this.loading.set(false);
        this.success.set(response.message);
      },
      error: (err) => {
        this.loading.set(false);
        this.error.set(err?.error?.error || 'Unable to send the correction request.');
      },
    });
  }

  cancel() {
    void this.router.navigateByUrl(this.back);
  }
}
