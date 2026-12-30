import { DatePipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AppNotification, NotificationRequestDetail } from '../../models';
import { EmployeeService } from '../../services/employee.service';

@Component({
  selector: 'app-notifications-page',
  imports: [DatePipe, RouterLink],
  templateUrl: './notifications.page.html',
  styleUrl: './notifications.page.scss',
})
export class NotificationsPage implements OnInit {
  private readonly employees = inject(EmployeeService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  readonly portal = this.route.snapshot.data['portal'] === 'hr' ? 'hr' : 'employee';
  readonly notifications = signal<AppNotification[]>([]);
  readonly selected = signal<Set<string>>(new Set());
  readonly selectedRequest = signal<NotificationRequestDetail | null>(null);
  readonly selectedRecord = signal('');
  readonly error = signal('');
  readonly loadingDetail = signal(false);
  readonly busy = signal(false);
  readonly unread = signal(0);
  readonly allSelected = computed(
    () => !!this.notifications().length && this.selected().size === this.notifications().length,
  );

  ngOnInit() {
    this.load();
  }

  load() {
    this.employees.listNotifications(this.portal).subscribe({
      next: (response) => {
        this.notifications.set(response.notifications);
        this.unread.set(response.unread);
        this.selected.set(new Set());
      },
      error: (err) => this.error.set(err?.error?.error || 'Unable to load notifications.'),
    });
  }

  toggle(id: string) {
    this.selected.update((current) => {
      const next = new Set(current);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  toggleAll() {
    this.selected.set(this.allSelected() ? new Set() : new Set(this.notifications().map((item) => item.id)));
  }

  markSelected(read: boolean) {
    const ids = [...this.selected()];
    if (!ids.length) {
      return;
    }
    this.error.set('');
    this.busy.set(true);
    this.employees.markNotifications(ids, read).subscribe({
      next: () => {
        this.busy.set(false);
        this.load();
      },
      error: (err) => {
        this.busy.set(false);
        this.error.set(err?.error?.error || 'Unable to update the selected notifications.');
      },
    });
  }

  onOpenRequest(item: AppNotification) {
    if (item.relatedRequestId == null) {
      return;
    }
    this.error.set('');
    this.loadingDetail.set(true);
    this.selectedRecord.set(item.relatedRecord);
    if (!item.read) {
      this.employees.markNotification(item.id, true).subscribe({ next: () => this.load() });
    }
    this.employees.getNotificationRequest(item.requestType, item.relatedRequestId).subscribe({
      next: (request) => {
        this.selectedRequest.set(request);
        this.selectedRecord.set(request.relatedRecord || item.relatedRecord);
        this.loadingDetail.set(false);
      },
      error: (err) => {
        this.loadingDetail.set(false);
        this.selectedRequest.set(null);
        this.error.set(err?.error?.error || 'Unable to open this request.');
      },
    });
  }

  goToRequest() {
    const link = this.selectedRequest()?.reviewLink;
    if (!link) {
      return;
    }
    void this.router.navigate([link.path], { queryParams: link.queryParams });
  }

  closeDetail() {
    this.selectedRequest.set(null);
    this.selectedRecord.set('');
  }
}
