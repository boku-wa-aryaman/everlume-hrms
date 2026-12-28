import { DatePipe } from '@angular/common';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { HrRequestHistory, HrService, openPdf } from '../../services/hr.service';

type Decision = 'Approved' | 'Rejected';

const keyOf = (item: HrRequestHistory) => `${item.kind}:${item.id}`;

@Component({
  selector: 'app-hr-employee-requests',
  imports: [DatePipe],
  template: `
    @if (error()) {
      <p class="alert">{{ error() }}</p>
    }
    @if (message()) {
      <p class="success">{{ message() }}</p>
    }
    @for (line of skipped(); track line) {
      <p class="alert">{{ line }}</p>
    }

    <div class="tabs">
      <button type="button" [class.active]="view() === 'active'" (click)="show('active')">
        Active requests ({{ activeCount() }})
      </button>
      <button type="button" [class.active]="view() === 'past'" (click)="show('past')">
        Past requests ({{ items().length - activeCount() }})
      </button>
    </div>

    <div class="panel bar">
      @if (view() === 'active') {
        <label class="check">
          <input type="checkbox" [checked]="allSelected()" [disabled]="!selectable().length" (change)="toggleAll()" />
          Select all
        </label>
        <button type="button" class="btn btn-primary" [disabled]="!chosen().length" (click)="ask('Approved')">
          Approve selected ({{ chosen().length }})
        </button>
        <button type="button" class="btn btn-ghost" [disabled]="!chosen().length" (click)="ask('Rejected')">
          Reject selected
        </button>
      }
      <span class="grow"></span>
      <select (change)="chooseKind($event)">
        <option value="">All request types</option>
        <option value="profile">Profile update</option>
        <option value="leave">Leave</option>
        <option value="wfh">Work From Home</option>
        <option value="correction">Attendance Correction</option>
        <option value="document">Document</option>
      </select>
    </div>

    <section class="panel table-panel">
      <table>
        <thead>
          <tr>
            @if (view() === 'active') {
              <th></th>
            }
            <th>Reference</th><th>Request type</th><th>Relevant date</th><th>Status</th>
          </tr>
        </thead>
        <tbody>
          @for (item of visible(); track item.kind + item.id) {
            <tr class="clickable" [class.selected]="selected().has(key(item))" (click)="openItem(item)">
              @if (view() === 'active') {
                <td (click)="$event.stopPropagation()">
                  <input
                    type="checkbox"
                    [attr.aria-label]="'Select ' + item.reference"
                    [disabled]="!item.canDecide"
                    [checked]="selected().has(key(item))"
                    (change)="toggle(item)"
                  />
                </td>
              }
              <td><button type="button" class="link">{{ item.reference }}</button></td>
              <td>{{ item.type }}</td>
              <td>{{ item.relevantDate | date: 'd MMM y' }}</td>
              <td>
                {{ item.status }}
                @if (item.active && item.needsManager) {
                  <div class="muted">Waiting for manager</div>
                }
                @if (item.warning) {
                  <div class="warning">Record changed</div>
                }
              </td>
            </tr>
          } @empty {
            <tr><td colspan="5" class="muted">No {{ view() === 'active' ? 'active' : 'past' }} requests.</td></tr>
          }
        </tbody>
      </table>
    </section>

    @if (opened(); as item) {
      <div class="modal-backdrop" (click)="opened.set(null)">
        <section class="panel" role="dialog" aria-modal="true" (click)="$event.stopPropagation()">
          <h2>{{ item.type }}</h2>
          <p class="muted">{{ item.reference }} · sent {{ item.createdAt | date: 'd MMM y, h:mm a' }} · {{ item.status }}</p>
          <dl>
            @for (detail of item.details; track detail.label) {
              <dt>{{ detail.label }}</dt><dd>{{ detail.value }}</dd>
            }
            @if (item.comment) {
              <dt>Decision comment</dt><dd>{{ item.comment }}</dd>
            }
          </dl>
          @if (item.warning) {
            <p class="warning">{{ item.warning }}</p>
          }
          @if (item.fileName) {
            <p><button type="button" class="link" (click)="openFile(item)">Open attached file</button></p>
          }
          @if (item.active && item.needsManager) {
            <p class="muted">A manager will approve this type of request.</p>
          }
          @if (item.canDecide) {
            <label>Comment (required to reject)
              <textarea #note rows="2"></textarea>
            </label>
            @if (error()) {
              <p class="warning">{{ error() }}</p>
            }
            <div class="bar end">
              <button type="button" class="btn btn-ghost" (click)="opened.set(null)">Close</button>
              <button type="button" class="btn btn-ghost" [disabled]="busy()" (click)="send([item], 'Rejected', note.value)">Reject</button>
              <button type="button" class="btn btn-primary" [disabled]="busy() || !!item.warning" (click)="send([item], 'Approved', note.value)">Approve</button>
            </div>
          } @else {
            <div class="bar end">
              <button type="button" class="btn btn-ghost" (click)="opened.set(null)">Close</button>
            </div>
          }
        </section>
      </div>
    }

    @if (bulk(); as decision) {
      <div class="modal-backdrop">
        <section class="panel">
          <h2>{{ decision === 'Approved' ? 'Approve' : 'Reject' }} {{ chosen().length }} request(s)?</h2>
          <label>{{ decision === 'Approved' ? 'Comment (optional)' : 'Reason for rejection' }}
            <textarea #comment rows="3"></textarea>
          </label>
          @if (error()) {
            <p class="warning">{{ error() }}</p>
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
export class HrEmployeeRequests {
  private readonly hr = inject(HrService);

  readonly employeeId = input.required<number>();
  readonly items = input.required<HrRequestHistory[]>();
  readonly changed = output<void>();

  readonly view = signal<'active' | 'past'>('active');
  readonly kind = signal('');
  readonly selected = signal<Set<string>>(new Set());
  readonly opened = signal<HrRequestHistory | null>(null);
  readonly bulk = signal<Decision | null>(null);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly message = signal('');
  readonly skipped = signal<string[]>([]);
  readonly key = keyOf;

  readonly activeCount = computed(() => this.items().filter((item) => item.active).length);
  readonly visible = computed(() =>
    this.items().filter(
      (item) => item.active === (this.view() === 'active') && (!this.kind() || item.kind === this.kind()),
    ),
  );
  readonly selectable = computed(() => this.visible().filter((item) => item.canDecide));
  readonly chosen = computed(() => this.selectable().filter((item) => this.selected().has(keyOf(item))));
  readonly allSelected = computed(() => !!this.selectable().length && this.chosen().length === this.selectable().length);

  show(view: 'active' | 'past') {
    this.view.set(view);
    this.selected.set(new Set());
  }

  chooseKind(event: Event) {
    this.kind.set((event.target as HTMLSelectElement).value);
    this.selected.set(new Set());
  }

  toggle(item: HrRequestHistory) {
    const next = new Set(this.selected());
    if (!next.delete(keyOf(item))) {
      next.add(keyOf(item));
    }
    this.selected.set(next);
  }

  toggleAll() {
    this.selected.set(new Set(this.allSelected() ? [] : this.selectable().map(keyOf)));
  }

  openItem(item: HrRequestHistory) {
    this.error.set('');
    this.opened.set(item);
  }

  ask(decision: Decision) {
    this.error.set('');
    this.bulk.set(decision);
  }

  send(items: HrRequestHistory[], decision: Decision, comment: string) {
    if (decision === 'Rejected' && !comment.trim()) {
      this.error.set('Enter a reason for rejection.');
      return;
    }
    this.error.set('');
    this.message.set('');
    this.skipped.set([]);
    this.busy.set(true);
    this.hr.decideRequests(items, decision, comment.trim()).subscribe({
      next: (result) => {
        this.busy.set(false);
        this.bulk.set(null);
        this.opened.set(null);
        this.selected.set(new Set());
        if (result.decided.length) {
          this.message.set(`${result.decided.length} request(s) ${decision.toLowerCase()}.`);
        }
        this.skipped.set(
          result.skipped.map((skip) => {
            const item = items.find((other) => other.kind === skip.kind && other.id === skip.id);
            return `${item?.reference ?? skip.id} skipped: ${skip.reason}`;
          }),
        );
        this.changed.emit();
      },
      error: (err) => {
        this.busy.set(false);
        this.error.set(err?.error?.error || 'Unable to save the decision.');
      },
    });
  }

  openFile(item: HrRequestHistory) {
    const file =
      item.kind === 'profile' ? this.hr.evidence(item.id) : this.hr.documentFile(this.employeeId(), item.id);
    file.subscribe({ next: openPdf, error: () => this.error.set('Unable to open the file.') });
  }
}
