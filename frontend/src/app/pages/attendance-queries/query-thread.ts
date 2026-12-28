import { DatePipe } from '@angular/common';
import { Component, inject, input, output, signal } from '@angular/core';
import { AttendanceService, Query } from '../../services/attendance.service';

/** One HR-employee conversation about a week. Used on both sides. */
@Component({
  selector: 'app-query-thread',
  imports: [DatePipe],
  template: `
    @let item = query();
    @for (message of item.messages; track $index) {
      <div class="message" [class.theirs]="message.fromEmployee">
        <small>
          {{ message.sender }} · {{ message.createdAt | date: 'd MMM, h:mm a' }}
          @if (message.kind === 'reminder') { · reminder }
          @if (message.kind === 'action') { · record updated }
        </small>
        <p>{{ message.body }}</p>
      </div>
    }
    @if (error()) {
      <p class="problem">{{ error() }}</p>
    }
    @if (item.status === 'Open') {
      <textarea #box rows="2" maxlength="1000" placeholder="Write a reply"></textarea>
      <div class="buttons">
        @if (canResolve()) {
          <button type="button" class="btn btn-ghost" [disabled]="busy()" (click)="resolve()">Mark resolved</button>
        }
        <button type="button" class="btn btn-primary" [disabled]="busy()" (click)="send(box)">Send</button>
      </div>
    } @else {
      <p><strong>Resolved.</strong></p>
    }
  `,
  styles: `
    .message { background: var(--table-head); border-radius: 10px; padding: 8px 12px; margin: 8px 24px 8px 0; }
    .message.theirs { background: #e7f6f4; margin: 8px 0 8px 24px; }
    .message p { margin: 4px 0 0; }
    small { color: var(--muted); }
    textarea { width: 100%; border: 1px solid var(--line); border-radius: 8px; padding: 8px; margin: 8px 0; }
    .buttons { display: flex; justify-content: flex-end; gap: 8px; }
    .problem { color: var(--danger); }
  `,
})
export class QueryThread {
  private readonly api = inject(AttendanceService);

  readonly query = input.required<Query>();
  readonly canResolve = input(false);
  readonly changed = output<Query>();

  readonly busy = signal(false);
  readonly error = signal('');

  send(box: HTMLTextAreaElement) {
    const body = box.value.trim();
    if (!body) {
      this.error.set('Write a message.');
      return;
    }
    this.run(this.api.reply(this.query().id, body), () => (box.value = ''));
  }

  resolve() {
    this.run(this.api.resolve(this.query().id));
  }

  private run(request: ReturnType<AttendanceService['reply']>, done?: () => void) {
    this.busy.set(true);
    this.error.set('');
    request.subscribe({
      next: (query) => {
        this.busy.set(false);
        done?.();
        this.changed.emit(query);
      },
      error: (err) => {
        this.busy.set(false);
        this.error.set(err?.error?.error || 'Unable to save.');
      },
    });
  }
}
