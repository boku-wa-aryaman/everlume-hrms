import { DatePipe } from '@angular/common';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { HrProfileRequest, HrService, openPdf } from '../../services/hr.service';

type Decision = 'Approved' | 'Rejected';

@Component({
  selector: 'app-hr-requests',
  imports: [DatePipe, RouterLink],
  template: `
    <header class="head">
      <h1>Profile Requests</h1>
      <p><a routerLink="/hr/dashboard">Dashboard</a> › Profile requests</p>
    </header>

    @if (error()) {
      <p class="alert">{{ error() }}</p>
    }
    @if (message()) {
      <p class="success">{{ message() }}</p>
    }
    @for (line of skipped(); track line) {
      <p class="alert">{{ line }}</p>
    }

    @if (open(); as item) {
      <div class="bar">
        <button type="button" class="btn btn-ghost" (click)="open.set(null)">Back to requests</button>
      </div>
      <section class="panel">
        <h2>{{ item.employeeName }} / {{ item.employeeCode }} — Pending HR review</h2>
        <p class="muted">{{ item.referenceCode }} · sent {{ item.createdAt | date: 'd MMM y, h:mm a' }}</p>
        <table>
          <thead><tr><th>Field</th><th>Current value</th><th>Proposed value</th></tr></thead>
          <tbody>
            <tr><td>{{ item.fieldLabel }}</td><td>{{ item.currentValue || '—' }}</td><td>{{ item.requestedValue }}</td></tr>
            <tr><td>Reason</td><td>—</td><td>{{ item.reason }}</td></tr>
          </tbody>
        </table>
        @if (item.recordChanged) {
          <p class="warning">The record now reads "{{ item.recordValue }}", so this request cannot be approved.</p>
        }
        <p>
          @if (item.hasEvidence) {
            <button type="button" class="link" (click)="evidence(item)">Open evidence</button>
          } @else {
            <span class="muted">No evidence attached.</span>
          }
        </p>
        <label>Review comments (required to reject)
          <textarea #note rows="2"></textarea>
        </label>
        <div class="bar end">
          <button type="button" class="btn btn-ghost" [disabled]="busy()" (click)="send([item.id], 'Rejected', note.value)">Reject</button>
          <button type="button" class="btn btn-primary" [disabled]="busy() || item.recordChanged" (click)="send([item.id], 'Approved', note.value)">Approve</button>
        </div>
      </section>
    } @else {
      <div class="panel bar">
        <span class="muted">{{ selected().size }} of {{ requests().length }} selected</span>
        <button type="button" class="btn btn-ghost" [disabled]="!selected().size" (click)="ask(selectedIds(), 'Rejected')">Reject selected</button>
        <button type="button" class="btn btn-primary" [disabled]="!selected().size" (click)="ask(selectedIds(), 'Approved')">Approve selected</button>
      </div>
      <section class="panel table-panel">
        <table>
          <thead>
            <tr>
              <th><input type="checkbox" aria-label="Select all" [checked]="allSelected()" (change)="toggleAll()" /></th>
              <th>Employee</th><th>Request ID</th><th>Field</th><th>Proposed value</th><th>Action</th>
            </tr>
          </thead>
          <tbody>
            @for (item of requests(); track item.id) {
              <tr [class.selected]="selected().has(item.id)">
                <td><input type="checkbox" [attr.aria-label]="'Select ' + item.referenceCode" [checked]="selected().has(item.id)" (change)="toggle(item.id)" /></td>
                <td>{{ item.employeeName }}</td>
                <td>{{ item.referenceCode }}</td>
                <td>{{ item.fieldLabel }}</td>
                <td>
                  {{ item.requestedValue }}
                  @if (item.recordChanged) {
                    <div class="warning">Record changed since this was sent</div>
                  }
                </td>
                <td>
                  <button type="button" class="link" (click)="open.set(item)">Open</button>
                  <button type="button" class="link" [disabled]="item.recordChanged" (click)="ask([item.id], 'Approved')">Approve</button>
                  <button type="button" class="link danger" (click)="ask([item.id], 'Rejected')">Reject</button>
                </td>
              </tr>
            } @empty {
              <tr><td colspan="6" class="muted">No pending profile requests.</td></tr>
            }
          </tbody>
        </table>
      </section>
    }

    @if (pending(); as action) {
      <div class="modal-backdrop">
        <section class="panel">
          <h2>{{ action.decision === 'Approved' ? 'Approve' : 'Reject' }} {{ action.ids.length }} request(s)?</h2>
          <label>{{ action.decision === 'Approved' ? 'Comment (optional)' : 'Reason for rejection' }}
            <textarea #comment rows="3"></textarea>
          </label>
          <div class="bar end">
            <button type="button" class="btn btn-ghost" (click)="pending.set(null)">Cancel</button>
            <button type="button" class="btn btn-primary" [disabled]="busy()" (click)="send(action.ids, action.decision, comment.value)">Confirm</button>
          </div>
          @if (error()) {
            <p class="warning">{{ error() }}</p>
          }
        </section>
      </div>
    }
  `,
  styleUrl: './hr.scss',
})
export class HrRequestsPage {
  private readonly hr = inject(HrService);
  private readonly route = inject(ActivatedRoute);
  private linkedRequest = Number(this.route.snapshot.queryParamMap.get('request')) || null;

  readonly requests = signal<HrProfileRequest[]>([]);
  readonly selected = signal<Set<number>>(new Set());
  readonly open = signal<HrProfileRequest | null>(null);
  readonly pending = signal<{ ids: number[]; decision: Decision } | null>(null);
  readonly error = signal('');
  readonly message = signal('');
  readonly skipped = signal<string[]>([]);
  readonly busy = signal(false);
  readonly selectedIds = computed(() => [...this.selected()]);
  readonly allSelected = computed(() => !!this.requests().length && this.selected().size === this.requests().length);

  constructor() {
    effect(() => {
      this.hr.departmentId();
      untracked(() => {
        this.open.set(null);
        this.load();
      });
    });
  }

  toggle(id: number) {
    const next = new Set(this.selected());
    if (!next.delete(id)) {
      next.add(id);
    }
    this.selected.set(next);
  }

  toggleAll() {
    this.selected.set(new Set(this.allSelected() ? [] : this.requests().map((item) => item.id)));
  }

  ask(ids: number[], decision: Decision) {
    this.error.set('');
    this.pending.set({ ids, decision });
  }

  send(ids: number[], decision: Decision, comment: string) {
    if (decision === 'Rejected' && !comment.trim()) {
      this.error.set('Enter a reason for rejection.');
      return;
    }
    this.error.set('');
    this.message.set('');
    this.skipped.set([]);
    this.busy.set(true);
    // Read the references now; decided requests disappear after the reload.
    const references = new Map(this.requests().map((item) => [item.id, item.referenceCode]));
    // What HR was looking at, so an edit made in the meantime is not decided unseen.
    const versions = Object.fromEntries(this.requests().map((item) => [item.id, item.version]));
    this.hr.decide(ids, decision, comment.trim(), versions).subscribe({
      next: (result) => {
        this.busy.set(false);
        this.pending.set(null);
        this.open.set(null);
        if (result.decided.length) {
          this.message.set(`${result.decided.length} request(s) ${decision.toLowerCase()}.`);
        }
        this.skipped.set(result.skipped.map((item) => `${references.get(item.id) ?? item.id} skipped: ${item.reason}`));
        this.load();
      },
      error: (err) => {
        this.busy.set(false);
        this.error.set(err?.error?.error || 'Unable to save the decision.');
      },
    });
  }

  evidence(item: HrProfileRequest) {
    this.hr.evidence(item.id).subscribe({
      next: openPdf,
      error: () => this.error.set('Unable to open the evidence file.'),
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
      this.open.set(item);
    } else {
      this.error.set('This request has already been decided or is outside your current department filter.');
    }
  }

  private load() {
    this.hr.profileRequests().subscribe({
      next: (response) => {
        this.requests.set(response.requests);
        this.selected.set(new Set());
        this.openLinked();
      },
      error: (err) => this.error.set(err?.error?.error || 'Unable to load requests.'),
    });
  }
}
