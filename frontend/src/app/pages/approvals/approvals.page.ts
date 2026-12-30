import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { ApprovalRequest, ApprovalsService } from '../../services/approvals.service';

const keyOf = (item: ApprovalRequest) => `${item.kind}:${item.id}`;

@Component({
  selector: 'app-approvals-page',
  template: `
    @if (!embedded()) {
      <header class="page-head">
        <h1>Approve requests</h1>
        <p>{{ pending() }} work from home request(s) from your direct reports are waiting.</p>
      </header>
    }

    @if (error()) {
      <p class="alert">{{ error() }}</p>
    }
    @if (message()) {
      <p class="success">{{ message() }}</p>
    }
    @for (line of skipped(); track line) {
      <p class="alert">{{ line }}</p>
    }

    <div class="toolbar">
      <label class="check">
        <input type="checkbox" [checked]="allSelected()" [disabled]="!selectable().length" (change)="toggleAll()" />
        Select all
      </label>
      <button type="button" class="btn btn-primary" [disabled]="!chosen().length" (click)="ask('Approved')">
        Approve ({{ chosen().length }})
      </button>
      <button type="button" class="btn btn-ghost" [disabled]="!chosen().length" (click)="ask('Rejected')">Reject</button>
      <input type="search" placeholder="Name or employee ID" [value]="search()" (keyup.enter)="find($event)" />
      @if (!fixedKind()) {
        <select [value]="kind()" (change)="chooseKind($event)">
          <option value="">Leave and WFH</option>
          <option value="leave">Leave</option>
          <option value="wfh">Work From Home</option>
        </select>
      }
      <select [value]="status()" (change)="chooseStatus($event)">
        <option value="Pending">Pending</option>
        <option value="">All</option>
        <option value="Approved">Approved</option>
        <option value="Rejected">Rejected</option>
      </select>
    </div>

    <div class="table-wrap">
      <table>
        <thead>
          <tr><th></th><th>Employee</th><th>Type</th><th>Dates</th><th>Days</th><th>Status</th><th>Action</th></tr>
        </thead>
        <tbody>
          @for (item of requests(); track key(item)) {
            <tr>
              <td>
                <input
                  type="checkbox"
                  [attr.aria-label]="'Select ' + item.reference"
                  [disabled]="item.status !== 'Pending' || !!item.warning"
                  [checked]="selected().has(key(item))"
                  (change)="toggle(item)"
                />
              </td>
              <td>{{ item.employeeName }}<div class="muted">{{ item.employeeCode }}</div></td>
              <td>{{ item.type }}</td>
              <td>{{ item.dates }}</td>
              <td>{{ item.days ?? '—' }}</td>
              <td>
                {{ item.status }}
                @if (item.warning) {
                  <div class="warn">{{ item.warning }}</div>
                }
              </td>
              <td><button type="button" class="link" (click)="opened.set(item)">Review</button></td>
            </tr>
          } @empty {
            <tr><td colspan="7" class="muted">No requests to show.</td></tr>
          }
        </tbody>
      </table>
    </div>

    @if (opened(); as item) {
      <div class="backdrop">
        <section class="dialog" role="dialog" aria-modal="true">
          <h2>{{ item.employeeName }} / {{ item.employeeCode }}</h2>
          <p class="muted">{{ item.reference }} · {{ item.status }}</p>
          <dl>
            @for (detail of item.details; track detail.label) {
              <dt>{{ detail.label }}</dt><dd>{{ detail.value }}</dd>
            }
            @if (item.comment) {
              <dt>Decision comment</dt><dd>{{ item.comment }}</dd>
            }
          </dl>
          @if (item.warning) {
            <p class="warn">{{ item.warning }}</p>
          }
          @if (popupError()) {
            <p class="warn">{{ popupError() }}</p>
          }
          @if (item.status === 'Pending') {
            <label>Comment (required to reject) <textarea #note rows="2"></textarea></label>
            <div class="actions">
              <button type="button" class="btn btn-ghost" (click)="opened.set(null)">Back to requests</button>
              <button type="button" class="btn btn-ghost" [disabled]="busy()" (click)="send([item], 'Rejected', note.value)">Reject</button>
              <button type="button" class="btn btn-primary" [disabled]="busy() || !!item.warning" (click)="send([item], 'Approved', note.value)">
                Approve
              </button>
            </div>
          } @else {
            <div class="actions">
              <button type="button" class="btn btn-ghost" (click)="opened.set(null)">Back to requests</button>
            </div>
          }
        </section>
      </div>
    }

    @if (bulk(); as decision) {
      <div class="backdrop">
        <section class="dialog">
          <h2>{{ decision === 'Approved' ? 'Approve' : 'Reject' }} {{ chosen().length }} request(s)?</h2>
          <label>{{ decision === 'Approved' ? 'Comment (optional)' : 'Reason for rejection' }}
            <textarea #comment rows="3"></textarea>
          </label>
          @if (popupError()) {
            <p class="warn">{{ popupError() }}</p>
          }
          <div class="actions">
            <button type="button" class="btn btn-ghost" (click)="bulk.set(null)">Cancel</button>
            <button type="button" class="btn btn-primary" [disabled]="busy()" (click)="send(chosen(), decision, comment.value)">Confirm</button>
          </div>
        </section>
      </div>
    }
  `,
  styles: `
    .page-head h1, .page-head p, h2 { margin: 0; }
    .page-head { margin-bottom: 16px; }
    .page-head p, .muted, dt { color: var(--muted); }
    .toolbar, .actions { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin-bottom: 14px; }
    .actions { justify-content: flex-end; margin: 12px 0 0; }
    .check { display: flex; gap: 8px; align-items: center; font-weight: 600; }
    .table-wrap { background: var(--card); border-radius: 14px; box-shadow: var(--shadow); overflow: auto; }
    table { width: 100%; border-collapse: collapse; }
    th, td { padding: 11px 14px; text-align: left; vertical-align: top; border-bottom: 1px solid var(--line); }
    th { background: var(--table-head); color: var(--muted); }
    .link { border: 0; background: none; padding: 0; color: var(--teal); font-weight: 600; cursor: pointer; }
    .warn { color: #9a3412; }
    .backdrop { position: fixed; inset: 0; background: rgb(15 23 42 / 45%); display: grid; place-items: center; padding: 20px; }
    .dialog { width: min(560px, 100%); max-height: 90vh; overflow: auto; background: var(--card); border-radius: 14px; padding: 20px; }
    dl { display: grid; grid-template-columns: 140px 1fr; gap: 6px 12px; }
    dd { margin: 0; }
    label { display: grid; gap: 6px; margin-top: 10px; }
    textarea, input, select { font: inherit; }
  `,
})
export class ApprovalsPage implements OnInit {
  private readonly api = inject(ApprovalsService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly embedded = input(false);
  readonly fixedKind = input('');
  readonly linkedRequestInput = input<number | null>(null, { alias: 'linkedRequest' });
  readonly initialStatus = input('Pending');

  readonly requests = signal<ApprovalRequest[]>([]);
  readonly pending = signal(0);
  readonly selected = signal<Set<string>>(new Set());
  readonly opened = signal<ApprovalRequest | null>(null);
  readonly bulk = signal<'Approved' | 'Rejected' | null>(null);
  readonly status = signal('Pending');
  readonly kind = signal('');
  private linkedRequest: number | null = null;
  readonly search = signal('');
  readonly busy = signal(false);
  readonly error = signal('');
  readonly popupError = signal('');
  readonly message = signal('');
  readonly skipped = signal<string[]>([]);
  readonly key = keyOf;

  readonly selectable = computed(() => this.requests().filter((item) => item.status === 'Pending' && !item.warning));
  readonly chosen = computed(() => this.selectable().filter((item) => this.selected().has(keyOf(item))));
  readonly allSelected = computed(() => !!this.selectable().length && this.chosen().length === this.selectable().length);

  ngOnInit() {
    if (!this.embedded() && this.route.snapshot.queryParamMap.get('kind') !== 'wfh') {
      const params = this.route.snapshot.queryParamMap;
      void this.router.navigate(['/leave'], {
        queryParams: {
          tab: 'approve',
          request: params.get('request') || undefined,
          status: params.get('status') || undefined,
        },
      });
      return;
    }
    this.kind.set(this.fixedKind() || this.route.snapshot.queryParamMap.get('kind') || '');
    this.status.set(this.embedded() ? this.initialStatus() : this.route.snapshot.queryParamMap.get('status') ?? 'Pending');
    this.linkedRequest = this.embedded()
      ? this.linkedRequestInput()
      : Number(this.route.snapshot.queryParamMap.get('request')) || null;
    this.load();
  }

  find(event: Event) {
    this.search.set((event.target as HTMLInputElement).value.trim());
    this.load();
  }

  chooseKind(event: Event) {
    this.kind.set((event.target as HTMLSelectElement).value);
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
    this.api.decideAsManager(items, decision, comment.trim()).subscribe({
      next: (result) => {
        this.busy.set(false);
        this.bulk.set(null);
        this.opened.set(null);
        this.message.set(result.decided.length ? `${result.decided.length} request(s) ${decision.toLowerCase()}.` : '');
        this.skipped.set(result.skipped.map((skip) => {
          const item = items.find((other) => other.kind === skip.kind && other.id === skip.id);
          return `${item?.reference ?? skip.id} skipped: ${skip.reason}`;
        }));
        this.load();
      },
      error: (err) => {
        this.busy.set(false);
        this.popupError.set(err?.error?.error || 'Unable to save the decision.');
      },
    });
  }

  private load() {
    this.api.managerQueue(this.status(), this.search(), this.kind()).subscribe({
      next: (response) => {
        this.requests.set(response.requests);
        this.pending.set(response.pending);
        this.selected.set(new Set());
        this.openLinked();
      },
      error: (err) => this.error.set(err?.error?.error || 'Unable to load requests.'),
    });
  }

  private openLinked() {
    if (this.linkedRequest == null) {
      return;
    }
    const id = this.linkedRequest;
    this.linkedRequest = null;
    const item = this.requests().find((other) => other.id === id && (!this.kind() || other.kind === this.kind()));
    if (item) {
      this.opened.set(item);
    } else {
      this.error.set('This request is not in the current list.');
    }
  }
}
