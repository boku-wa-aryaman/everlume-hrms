import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { ApprovalRequest, ApprovalsService } from '../../services/approvals.service';
import { HrService } from '../../services/hr.service';
import { HrAttendanceTabs } from './hr-attendance-tabs';

const keyOf = (item: ApprovalRequest) => `${item.kind}:${item.id}`;

@Component({
  selector: 'app-hr-corrections',
  imports: [HrAttendanceTabs],
  template: `
    <header class="head">
      <h1>Employee Attendance</h1>
      <p>{{ pending() }} correction(s) waiting for HR. Approving writes the requested punches.</p>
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
      <label class="check">
        <input type="checkbox" [checked]="allSelected()" [disabled]="!selectable().length" (change)="toggleAll()" />
        Select all
      </label>
      <button type="button" class="btn btn-primary" [disabled]="!chosen().length" (click)="ask('Approved')">
        Approve ({{ chosen().length }})
      </button>
      <button type="button" class="btn btn-ghost" [disabled]="!chosen().length" (click)="ask('Rejected')">Reject</button>
      <span class="grow"></span>
      <input type="search" placeholder="Name or employee ID" [value]="search()" (keyup.enter)="find($event)" />
      <select [value]="status()" (change)="chooseStatus($event)">
        <option value="Pending">Pending</option>
        <option value="">All</option>
        <option value="Approved">Approved</option>
        <option value="Rejected">Rejected</option>
      </select>
    </div>

    <section class="panel table-panel">
      <table>
        <thead>
          <tr><th></th><th>Employee</th><th>Date</th><th>Reason</th><th>Status</th><th>Action</th></tr>
        </thead>
        <tbody>
          @for (item of requests(); track key(item)) {
            <tr [class.selected]="selected().has(key(item))">
              <td>
                <input
                  type="checkbox"
                  [attr.aria-label]="'Select ' + item.reference"
                  [disabled]="!item.canDecide"
                  [checked]="selected().has(key(item))"
                  (change)="toggle(item)"
                />
              </td>
              <td>{{ item.employeeName }}<div class="muted">{{ item.employeeCode }}</div></td>
              <td>{{ item.dates }}</td>
              <td>{{ item.description || '—' }}</td>
              <td>{{ item.status }}</td>
              <td><button type="button" class="link" (click)="opened.set(item)">Review</button></td>
            </tr>
          } @empty {
            <tr><td colspan="6" class="muted">No corrections to show.</td></tr>
          }
        </tbody>
      </table>
    </section>

    @if (opened(); as item) {
      <div class="modal-backdrop">
        <section class="panel" role="dialog" aria-modal="true">
          <h2>{{ item.reference }} — {{ item.employeeName }}</h2>
          <dl>
            @for (detail of item.details; track detail.label) {
              <dt>{{ detail.label }}</dt><dd>{{ detail.value }}</dd>
            }
            @if (item.comment) {
              <dt>Decision comment</dt><dd>{{ item.comment }}</dd>
            }
          </dl>
          @if (popupError()) {
            <p class="warning">{{ popupError() }}</p>
          }
          @if (item.canDecide) {
            <label>Comment (required to reject) <textarea #note rows="2"></textarea></label>
            <div class="bar end">
              <button type="button" class="btn btn-ghost" (click)="opened.set(null)">Back to queue</button>
              <button type="button" class="btn btn-ghost" [disabled]="busy()" (click)="send([item], 'Rejected', note.value)">Reject</button>
              <button type="button" class="btn btn-primary" [disabled]="busy()" (click)="send([item], 'Approved', note.value)">Approve</button>
            </div>
          } @else {
            <div class="bar end">
              <button type="button" class="btn btn-ghost" (click)="opened.set(null)">Back to queue</button>
            </div>
          }
        </section>
      </div>
    }

    @if (bulk(); as decision) {
      <div class="modal-backdrop">
        <section class="panel">
          <h2>{{ decision === 'Approved' ? 'Approve' : 'Reject' }} {{ chosen().length }} correction(s)?</h2>
          <label>{{ decision === 'Approved' ? 'Comment (optional)' : 'Reason for rejection' }}
            <textarea #comment rows="3"></textarea>
          </label>
          @if (popupError()) {
            <p class="warning">{{ popupError() }}</p>
          }
          <div class="bar end">
            <button type="button" class="btn btn-ghost" (click)="bulk.set(null)">Cancel</button>
            <button type="button" class="btn btn-primary" [disabled]="busy()" (click)="send(chosen(), decision, comment.value)">Confirm</button>
          </div>
        </section>
      </div>
    }
  `,
  styleUrl: './hr.scss',
})
export class HrCorrectionsPage {
  private readonly api = inject(ApprovalsService);
  private readonly hr = inject(HrService);
  private readonly route = inject(ActivatedRoute);
  private linkedRequest = Number(this.route.snapshot.queryParamMap.get('request')) || null;

  readonly requests = signal<ApprovalRequest[]>([]);
  readonly pending = signal(0);
  readonly selected = signal<Set<string>>(new Set());
  readonly opened = signal<ApprovalRequest | null>(null);
  readonly bulk = signal<'Approved' | 'Rejected' | null>(null);
  readonly status = signal(this.route.snapshot.queryParamMap.get('status') ?? 'Pending');
  readonly search = signal('');
  readonly busy = signal(false);
  readonly error = signal('');
  readonly popupError = signal('');
  readonly message = signal('');
  readonly skipped = signal<string[]>([]);
  readonly key = keyOf;

  readonly selectable = computed(() => this.requests().filter((item) => item.canDecide));
  readonly chosen = computed(() => this.selectable().filter((item) => this.selected().has(keyOf(item))));
  readonly allSelected = computed(() => !!this.selectable().length && this.chosen().length === this.selectable().length);

  constructor() {
    effect(() => {
      this.hr.departmentId();
      untracked(() => this.load());
    });
  }

  find(event: Event) {
    this.search.set((event.target as HTMLInputElement).value.trim());
    this.load();
  }

  chooseStatus(event: Event) {
    this.status.set((event.target as HTMLSelectElement).value);
    this.load();
  }

  toggle(item: ApprovalRequest) {
    const next = new Set(this.selected());
    const key = keyOf(item);
    if (!next.delete(key)) {
      next.add(key);
    }
    this.selected.set(next);
  }

  toggleAll() {
    this.selected.set(new Set(this.allSelected() ? [] : this.selectable().map(keyOf)));
  }

  ask(decision: 'Approved' | 'Rejected') {
    this.popupError.set('');
    this.bulk.set(decision);
  }

  send(items: ApprovalRequest[], decision: 'Approved' | 'Rejected', comment: string) {
    if (decision === 'Rejected' && !comment.trim()) {
      this.popupError.set('Enter a reason for rejection.');
      return;
    }
    this.busy.set(true);
    this.popupError.set('');
    this.api.decideCorrections(items, decision, comment.trim()).subscribe({
      next: (result) => {
        this.busy.set(false);
        this.bulk.set(null);
        this.opened.set(null);
        this.message.set(result.decided.length ? `${result.decided.length} correction(s) ${decision.toLowerCase()}.` : '');
        this.skipped.set(result.skipped.map((skip) => `${skip.id} skipped: ${skip.reason}`));
        this.load();
      },
      error: (err) => {
        this.busy.set(false);
        this.popupError.set(err?.error?.error || 'Unable to save the decision.');
      },
    });
  }

  private openLinked() {
    if (this.linkedRequest == null) {
      return;
    }
    const id = this.linkedRequest;
    this.linkedRequest = null;
    const item = this.requests().find((other) => other.id === id);
    if (item) {
      this.opened.set(item);
    } else {
      this.error.set('This correction is not in the current list.');
    }
  }

  private load() {
    this.api.corrections(this.status(), this.search(), this.hr.departmentId()).subscribe({
      next: (response) => {
        this.requests.set(response.requests);
        this.pending.set(response.pending);
        this.selected.set(new Set());
        this.openLinked();
      },
      error: (err) => this.error.set(err?.error?.error || 'Unable to load corrections.'),
    });
  }
}
