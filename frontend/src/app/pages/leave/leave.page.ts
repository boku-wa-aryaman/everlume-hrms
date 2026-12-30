import { DatePipe } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { ApprovalsPage } from '../approvals/approvals.page';
import { AuthService } from '../../services/auth.service';
import {
  FloatingHoliday,
  Holiday,
  LeaveBalances,
  LeaveDraft,
  LeaveRequest,
  LeaveType,
} from '../../models';
import { EmployeeService } from '../../services/employee.service';

@Component({
  selector: 'app-leave-page',
  imports: [DatePipe, FormsModule, ApprovalsPage],
  templateUrl: './leave.page.html',
  styleUrl: './leave.page.scss',
})
export class LeavePage implements OnInit {
  private readonly employees = inject(EmployeeService);
  private readonly route = inject(ActivatedRoute);
  readonly auth = inject(AuthService);

  readonly leaveTypes = signal<LeaveType[]>([]);
  readonly activeTab = signal<'apply' | 'requests' | 'approve'>('apply');
  readonly approveRequest = signal<number | null>(null);
  readonly approveStatus = signal('Pending');
  readonly leaves = signal<LeaveRequest[]>([]);
  readonly drafts = signal<LeaveDraft[]>([]);
  readonly balances = signal<LeaveBalances | null>(null);
  readonly floatingHoliday = signal<FloatingHoliday | null>(null);
  readonly floatingHolidays = signal<FloatingHoliday[]>([]);
  readonly error = signal('');
  readonly success = signal('');
  readonly loading = signal(false);
  readonly loadingList = signal(false);
  readonly holidays = signal<Holiday[]>([]);

  leaveTypeKey = 'casual';
  startDate = '';
  endDate = '';
  durationType: 'Full Day' | 'Half Day' | 'Multiple Days' = 'Full Day';
  halfDaySession: '' | 'Morning' | 'Afternoon' = '';
  description = '';

  ngOnInit() {
    const params = this.route.snapshot.queryParamMap;
    if (params.get('tab') === 'approve' && this.auth.canApprove()) {
      this.activeTab.set('approve');
      this.approveRequest.set(Number(params.get('request')) || null);
      this.approveStatus.set(params.get('status') || 'Pending');
    }
    this.employees.listLeaveTypes().subscribe({
      next: (response) => this.leaveTypes.set(response.leaveTypes),
    });
    this.loadLeaves();
    this.loadBalances();
    this.loadFloatingHoliday();
    this.loadFloatingHolidays();
    this.employees.listHolidays().subscribe({
      next: (response) => this.holidays.set(response.holidays),
    });
  }

  selectedFloatingHoliday() {
    return this.floatingHolidays().find((holiday) => holiday.date === this.startDate) ?? null;
  }

  onFloatingDateChange() {
    this.endDate = this.startDate;
    this.durationType = 'Full Day';
    this.halfDaySession = '';
    this.error.set('');
    this.keepFutureYearLeaveType();
  }

  showTab(tab: 'apply' | 'requests' | 'approve') {
    this.activeTab.set(tab);
    this.error.set('');
    if (tab === 'requests') {
      this.loadLeaves();
    }
    if (tab !== 'approve') {
      this.approveRequest.set(null);
    }
  }

  onLeaveTypeChange() {
    this.error.set('');
    if (this.leaveTypeKey === 'floating') {
      this.applyFloatingHoliday();
    }
    this.keepFutureYearLeaveType();
  }

  availableLeaveTypes() {
    if (this.isFutureYearLeave()) {
      return this.leaveTypes().filter((option) => option.key === 'earned' || option.key === 'lwp');
    }
    return this.leaveTypes();
  }

  isFutureYearLeave() {
    const year = Number((this.startDate || '').slice(0, 4));
    return Boolean(year) && year > new Date().getFullYear();
  }

  onDatesChange() {
    this.error.set('');
    this.keepFutureYearLeaveType();
    const days = this.inclusiveDays();
    if (days == null) {
      return;
    }
    if (days > 1) {
      this.durationType = 'Multiple Days';
      this.halfDaySession = '';
      return;
    }
    if (this.durationType === 'Multiple Days') {
      this.durationType = 'Full Day';
    }
  }

  onDurationChange(value: string) {
    this.durationType = value as 'Full Day' | 'Half Day';
    if (this.durationType !== 'Half Day') {
      this.halfDaySession = '';
    }
  }

  inclusiveDays() {
    if (!this.startDate || !this.endDate) {
      return null;
    }
    const start = this.parseDate(this.startDate);
    const end = this.parseDate(this.endDate);
    return Math.round((end - start) / 86400000) + 1;
  }

  requestedUnitsLabel() {
    const days = this.inclusiveDays();
    if (days == null || days < 1) {
      return '';
    }
    if (this.durationType === 'Half Day' && days === 1) {
      return '0.5 day';
    }
    return days === 1 ? '1 day' : `${days} days`;
  }

  durationLabel(item: LeaveRequest) {
    if (item.durationType === 'Half Day' && item.halfDaySession) {
      return `Half Day (${item.halfDaySession})`;
    }
    return item.durationType;
  }

  addRequest() {
    this.error.set('');
    this.success.set('');
    const draft = this.buildDraft();
    if (!draft) {
      return;
    }
    this.drafts.update((items) => [...items, draft]);
    this.resetForm(false);
  }

  removeDraft(index: number) {
    this.drafts.update((items) => items.filter((_, itemIndex) => itemIndex !== index));
  }

  submit() {
    this.error.set('');
    this.success.set('');
    const queued = [...this.drafts()];
    if (!queued.length) {
      const draft = this.buildDraft();
      if (!draft) {
        return;
      }
      queued.push(draft);
    } else if (this.hasFormValues()) {
      const draft = this.buildDraft();
      if (!draft) {
        return;
      }
      queued.push(draft);
    }

    this.loading.set(true);
    this.employees.submitLeaves(queued).subscribe({
      next: (response) => {
        this.loading.set(false);
        this.success.set(response.message);
        this.balances.set(response.balances);
        this.drafts.set([]);
        this.resetForm();
        this.loadFloatingHoliday();
        this.loadFloatingHolidays();
        this.showTab('requests');
      },
      error: (err) => {
        this.loading.set(false);
        this.error.set(err?.error?.error || 'Unable to send the leave request.');
      },
    });
  }

  cancel() {
    this.resetForm();
    this.drafts.set([]);
    this.error.set('');
    this.success.set('');
  }

  private buildDraft() {
    if (this.leaveTypeKey === 'floating') {
      this.endDate = this.startDate;
      this.durationType = 'Full Day';
      this.halfDaySession = '';
    }
    const days = this.inclusiveDays();
    if (!this.startDate || !this.endDate) {
      this.error.set('Enter the start date and end date.');
      return null;
    }
    if (days == null || days < 1) {
      this.error.set('End date must be on or after the start date.');
      return null;
    }
    if (days > 15) {
      this.error.set('Maximum 15 days allowed.');
      return null;
    }
    if (this.durationType === 'Half Day' && !this.halfDaySession) {
      this.error.set('Choose Morning or Afternoon.');
      return null;
    }
    if (this.isFutureYearLeave() && this.leaveTypeKey !== 'earned' && this.leaveTypeKey !== 'lwp') {
      this.error.set('Leave in a later year can only be earned leave or leave without pay. Earned leave uses this year\'s earned leave balance.');
      return null;
    }
    if (this.leaveTypeKey !== 'floating') {
      const holiday = this.holidayInRange();
      if (holiday) {
        this.error.set(`${holiday.name} is a fixed holiday. Leave cannot be claimed on ${holiday.date}.`);
        return null;
      }
    } else {
      const holiday = this.selectedFloatingHoliday();
      if (!holiday) {
        this.error.set('Enter a floating holiday date.');
        return null;
      }
      if (holiday.claimed) {
        this.error.set('This floating holiday has already been requested.');
        return null;
      }
    }

    const leaveType = this.leaveTypes().find((option) => option.key === this.leaveTypeKey);
    return {
      leaveTypeKey: this.leaveTypeKey,
      leaveTypeLabel: leaveType?.label || this.leaveTypeKey,
      startDate: this.startDate,
      endDate: this.endDate,
      durationType: this.durationType,
      halfDaySession: this.halfDaySession,
      description: this.description.trim(),
      unitsLabel: this.requestedUnitsLabel(),
    };
  }

  private hasFormValues() {
    if (this.leaveTypeKey === 'floating') {
      const nearest = this.floatingHoliday()?.date || '';
      return Boolean(this.description.trim() || (this.startDate && this.startDate !== nearest));
    }
    return Boolean(this.startDate || this.endDate || this.description.trim());
  }

  private keepFutureYearLeaveType() {
    if (this.isFutureYearLeave() && this.leaveTypeKey !== 'earned' && this.leaveTypeKey !== 'lwp') {
      this.leaveTypeKey = 'earned';
    }
  }

  private applyFloatingHoliday() {
    const holiday = this.floatingHoliday();
    if (!holiday) {
      this.startDate = '';
      this.endDate = '';
      return;
    }
    this.startDate = holiday.date;
    this.endDate = holiday.date;
    this.durationType = 'Full Day';
    this.halfDaySession = '';
    this.keepFutureYearLeaveType();
  }

  private loadLeaves() {
    this.loadingList.set(true);
    this.employees.listLeaves().subscribe({
      next: (response) => {
        this.leaves.set(response.leaves);
        this.loadingList.set(false);
      },
      error: (err) => {
        this.loadingList.set(false);
        this.error.set(err?.error?.error || 'Unable to load leave requests.');
      },
    });
  }

  private loadBalances() {
    this.employees.getLeaveBalances().subscribe({
      next: (response) => this.balances.set(response.balances),
      error: (err) => this.error.set(err?.error?.error || 'Unable to load leave balances.'),
    });
  }

  private loadFloatingHoliday() {
    this.employees.getNearestFloatingLeave().subscribe({
      next: (response) => {
        this.floatingHoliday.set(response.holiday);
        if (this.leaveTypeKey === 'floating') {
          this.applyFloatingHoliday();
        }
      },
    });
  }

  private loadFloatingHolidays() {
    this.employees.listFloatingHolidays().subscribe({
      next: (response) => this.floatingHolidays.set(response.holidays),
    });
  }

  private resetForm(resetType = true) {
    if (resetType) {
      this.leaveTypeKey = 'casual';
    }
    this.startDate = '';
    this.endDate = '';
    this.durationType = 'Full Day';
    this.halfDaySession = '';
    this.description = '';
    if (this.leaveTypeKey === 'floating') {
      this.applyFloatingHoliday();
    }
  }

  private parseDate(value: string) {
    const [year, month, day] = value.split('-').map(Number);
    return Date.UTC(year, month - 1, day);
  }

  private holidayInRange() {
    if (!this.startDate || !this.endDate) {
      return null;
    }
    return this.holidays().find((holiday) => holiday.date >= this.startDate && holiday.date <= this.endDate) ?? null;
  }
}
