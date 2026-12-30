import { DatePipe } from '@angular/common';
import { Component, OnDestroy, computed, effect, inject, signal, untracked } from '@angular/core';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { ActivatedRoute } from '@angular/router';
import {
  DocumentDecision,
  HrDocument,
  HrDocumentDetail,
  HrDocumentsService,
} from '../../services/hr-documents.service';
import { HrService, openPdf } from '../../services/hr.service';
import { HrDocTabs } from './hr-doc-tabs';

interface Preview {
  documentId: number;
  version: number;
  url: SafeResourceUrl;
  objectUrl: string;
}

@Component({
  selector: 'app-hr-documents',
  imports: [DatePipe, HrDocTabs],
  template: `
    <header class="head">
      <h1>Documents</h1>
      <p>{{ pendingCount() }} document request(s) pending HR verification</p>
    </header>
    <app-hr-doc-tabs />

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
      <button type="button" class="btn btn-ghost" [disabled]="!chosen().length" (click)="ask('Resubmission requested')">
        Request resubmission
      </button>
      <button type="button" class="btn btn-ghost" [disabled]="!chosen().length" (click)="ask('Rejected')">Reject</button>
      <span class="grow"></span>
      <label>
        Show
        <select [value]="status()" (change)="chooseStatus($event)">
          <option value="Pending verification">Pending verification</option>
          <option value="">All documents</option>
          <option value="Verified">Verified</option>
          <option value="Resubmission requested">Resubmission requested</option>
          <option value="Rejected">Rejected</option>
        </select>
      </label>
    </div>

    <section class="panel table-panel">
      <table>
        <thead>
          <tr><th></th><th>Employee</th><th>Document</th><th>Description / reason</th><th>Status</th><th>Action</th></tr>
        </thead>
        <tbody>
          @for (item of documents(); track item.id) {
            <tr [class.selected]="selected().has(item.id)">
              <td>
                <input
                  type="checkbox"
                  [attr.aria-label]="'Select ' + item.referenceCode"
                  [disabled]="!item.canDecide"
                  [checked]="selected().has(item.id)"
                  (change)="toggle(item.id)"
                />
              </td>
              <td>{{ item.employeeName }}</td>
              <td>{{ item.documentName }}<div class="muted">{{ item.referenceCode }} · version {{ item.currentVersion }}</div></td>
              <td>{{ item.description || '—' }}</td>
              <td>
                {{ item.status }}
                @if (item.isSelf && item.status === 'Pending verification') {
                  <div class="muted">Yours: another HR user decides</div>
                }
              </td>
              <td><button type="button" class="link" (click)="review(item)">Review PDF</button></td>
            </tr>
          } @empty {
            <tr><td colspan="6" class="muted">No documents to show.</td></tr>
          }
        </tbody>
      </table>
    </section>

    @if (detail(); as item) {
      <div class="modal-backdrop">
        <section class="panel wide-panel" role="dialog" aria-modal="true">
          <h2>{{ item.referenceCode }} — {{ item.employeeName }} / {{ item.employeeCode }}</h2>
          <p class="muted">{{ item.documentName }} / {{ item.category }} / Version {{ item.currentVersion }} / {{ item.status }}</p>
          <p>Description / reason: {{ item.description || '—' }}</p>

          <div class="bar switch">
            <button type="button" class="btn" [class]="mode() === 'new' ? 'btn-primary' : 'btn-ghost'" (click)="mode.set('new')">
              New document
            </button>
            <button type="button" class="btn" [class]="mode() === 'old' ? 'btn-primary' : 'btn-ghost'"
              [disabled]="!item.earlier.length" (click)="mode.set('old')">
              Old document
            </button>
            <button type="button" class="btn" [class]="mode() === 'both' ? 'btn-primary' : 'btn-ghost'"
              [disabled]="!item.earlier.length" (click)="mode.set('both')">
              Side by side
            </button>
            @if (!item.earlier.length) {
              <span class="muted">No old document: this is the first {{ item.category }} file from this employee.</span>
            }
          </div>

          <div class="compare" [class.single]="mode() !== 'both'">
            @if (mode() !== 'new') {
              <div>
                <div class="bar">
                  <strong>Old</strong>
                  <select aria-label="Choose an old document" (change)="chooseOlder($event)">
                    @for (file of item.earlier; track $index) {
                      <option [value]="$index">
                        {{ file.referenceCode }} · {{ file.documentName }} · version {{ file.versionNumber }} ·
                        {{ file.createdAt | date: 'd MMM y' }}
                      </option>
                    }
                  </select>
                  <span class="grow"></span>
                  @if (older(); as file) {
                    <button type="button" class="link" (click)="openFull(file.documentId, file.version)">Open full PDF</button>
                  }
                </div>
                @if (older(); as file) {
                  <iframe [src]="file.url" title="Old document"></iframe>
                }
              </div>
            }
            @if (mode() !== 'old') {
              <div>
                <div class="bar">
                  <strong>New · version {{ item.currentVersion }}</strong>
                  <span class="grow"></span>
                  <button type="button" class="link" (click)="openFull(item.id, item.currentVersion)">Open full PDF</button>
                </div>
                @if (latest(); as file) {
                  <iframe [src]="file.url" title="New document"></iframe>
                }
              </div>
            }
          </div>

          @for (entry of item.reviews; track $index) {
            <p class="muted">
              Version {{ entry.versionNumber }}: {{ entry.decision }} by {{ entry.reviewer }},
              {{ entry.reviewedAt | date: 'd MMM y, h:mm a' }}{{ entry.comment ? ' — ' + entry.comment : '' }}
            </p>
          }
          @if (popupError()) {
            <p class="warning">{{ popupError() }}</p>
          }
          @if (item.canDecide) {
            <label>HR review comments (required unless approving)
              <textarea #note rows="2"></textarea>
            </label>
            <div class="bar end">
              <button type="button" class="btn btn-ghost" (click)="close()">Back to queue</button>
              <button type="button" class="btn btn-ghost" [disabled]="busy()" (click)="send([item], 'Resubmission requested', note.value)">
                Request resubmission
              </button>
              <button type="button" class="btn btn-ghost" [disabled]="busy()" (click)="send([item], 'Rejected', note.value)">Reject</button>
              <button type="button" class="btn btn-primary" [disabled]="busy()" (click)="send([item], 'Approved', note.value)">Approve</button>
            </div>
          } @else {
            <div class="bar end"><button type="button" class="btn btn-ghost" (click)="close()">Back to queue</button></div>
          }
        </section>
      </div>
    }

    @if (bulk(); as decision) {
      <div class="modal-backdrop">
        <section class="panel">
          <h2>{{ verb(decision) }} {{ chosen().length }} document(s)?</h2>
          <label>{{ decision === 'Approved' ? 'Comment (optional)' : 'Reason' }}
            <textarea #comment rows="3"></textarea>
          </label>
          @if (popupError()) {
            <p class="warning">{{ popupError() }}</p>
          }
          <div class="bar end">
            <button type="button" class="btn btn-ghost" (click)="bulk.set(null)">Cancel</button>
            <button type="button" class="btn btn-primary" [disabled]="busy()" (click)="send(chosen(), decision, comment.value)">
              Confirm
            </button>
          </div>
        </section>
      </div>
    }
  `,
  styleUrl: './hr.scss',
  styles: `
    .modal-backdrop .wide-panel { width: min(1100px, 100%); }
    .compare { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin: 12px 0; }
    .compare.single { grid-template-columns: 1fr; }
    .switch { margin-top: 8px; }
    .compare select { max-width: 100%; }
    iframe { width: 100%; height: 48vh; border: 1px solid var(--line); border-radius: 8px; }
    @media (max-width: 800px) { .compare { grid-template-columns: 1fr; } }
  `,
})
export class HrDocumentsPage implements OnDestroy {
  private readonly api = inject(HrDocumentsService);
  private readonly hr = inject(HrService);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly route = inject(ActivatedRoute);
  private linkedRequest = Number(this.route.snapshot.queryParamMap.get('request')) || null;

  readonly status = signal(this.route.snapshot.queryParamMap.get('status') || 'Pending verification');
  readonly documents = signal<HrDocument[]>([]);
  readonly pendingCount = signal(0);
  readonly selected = signal<Set<number>>(new Set());
  readonly detail = signal<HrDocumentDetail | null>(null);
  readonly latest = signal<Preview | null>(null);
  readonly older = signal<Preview | null>(null);
  readonly mode = signal<'new' | 'old' | 'both'>('new');
  readonly bulk = signal<DocumentDecision | null>(null);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly popupError = signal('');
  readonly message = signal('');
  readonly skipped = signal<string[]>([]);

  readonly selectable = computed(() => this.documents().filter((item) => item.canDecide));
  readonly chosen = computed(() => this.selectable().filter((item) => this.selected().has(item.id)));
  readonly allSelected = computed(() => !!this.selectable().length && this.chosen().length === this.selectable().length);

  constructor() {
    effect(() => {
      this.hr.departmentId();
      untracked(() => this.load());
    });
  }

  verb(decision: DocumentDecision) {
    return decision === 'Approved' ? 'Approve' : decision === 'Rejected' ? 'Reject' : 'Request resubmission of';
  }

  chooseStatus(event: Event) {
    this.status.set((event.target as HTMLSelectElement).value);
    this.load();
  }

  toggle(id: number) {
    const next = new Set(this.selected());
    if (!next.delete(id)) {
      next.add(id);
    }
    this.selected.set(next);
  }

  toggleAll() {
    this.selected.set(new Set(this.allSelected() ? [] : this.selectable().map((item) => item.id)));
  }

  review(item: HrDocument) {
    this.close();
    this.api.detail(item.id).subscribe({
      next: (detail) => {
        this.detail.set(detail);
        this.mode.set('new');
        this.show(this.latest, detail.id, detail.versions[0].versionNumber);
        const previous = detail.earlier[0];
        if (previous) {
          this.show(this.older, previous.documentId, previous.versionNumber);
        }
      },
      error: (err) => this.error.set(err?.error?.error || 'Unable to open this document.'),
    });
  }

  openFull(id: number, version: number) {
    this.api.versionFile(id, version).subscribe({
      next: openPdf,
      error: () => this.popupError.set(`Version ${version} could not be opened.`),
    });
  }

  chooseOlder(event: Event) {
    const file = this.detail()!.earlier[Number((event.target as HTMLSelectElement).value)];
    this.show(this.older, file.documentId, file.versionNumber);
  }

  close() {
    this.release(this.latest);
    this.release(this.older);
    this.detail.set(null);
    this.popupError.set('');
  }

  ngOnDestroy() {
    this.close();
  }

  ask(decision: DocumentDecision) {
    this.popupError.set('');
    this.bulk.set(decision);
  }

  send(items: HrDocument[], decision: DocumentDecision, comment: string) {
    if (decision !== 'Approved' && !comment.trim()) {
      this.popupError.set('Enter a reason.');
      return;
    }
    this.popupError.set('');
    this.error.set('');
    this.message.set('');
    this.skipped.set([]);
    this.busy.set(true);
    this.api.decide(items, decision, comment.trim()).subscribe({
      next: (result) => {
        this.busy.set(false);
        this.bulk.set(null);
        this.close();
        if (result.decided.length) {
          const done = decision === 'Approved' ? 'verified' : decision === 'Rejected' ? 'rejected' : 'sent back for resubmission';
          this.message.set(`${result.decided.length} document(s) ${done}.`);
        }
        this.skipped.set(
          result.skipped.map((skip) => {
            const item = items.find((other) => other.id === skip.id);
            return `${item?.referenceCode ?? skip.id} skipped: ${skip.reason}`;
          }),
        );
        this.load();
      },
      error: (err) => {
        this.busy.set(false);
        this.popupError.set(err?.error?.error || 'Unable to save the decision.');
      },
    });
  }

  private show(target: typeof this.latest, id: number, version: number) {
    const reviewing = this.detail()?.id;
    this.api.versionFile(id, version).subscribe({
      next: (blob) => {
        // Ignore a file that arrives after the popup was closed or switched.
        if (this.detail()?.id !== reviewing) {
          return;
        }
        this.release(target);
        const objectUrl = URL.createObjectURL(blob);
        target.set({ documentId: id, version, objectUrl, url: this.sanitizer.bypassSecurityTrustResourceUrl(objectUrl) });
      },
      error: () => this.popupError.set(`Version ${version} could not be opened.`),
    });
  }

  private release(target: typeof this.latest) {
    const file = target();
    if (file) {
      URL.revokeObjectURL(file.objectUrl);
      target.set(null);
    }
  }

  private openLinked() {
    if (this.linkedRequest == null) {
      return;
    }
    const id = this.linkedRequest;
    this.linkedRequest = null;
    const item = this.documents().find((other) => other.id === id);
    if (item) {
      this.review(item);
    } else {
      this.error.set('This document is not in the current list.');
    }
  }

  private load() {
    this.api.queue(this.status(), this.hr.departmentId()).subscribe({
      next: (response) => {
        this.documents.set(response.documents);
        this.pendingCount.set(response.pending);
        this.selected.set(new Set());
        this.openLinked();
      },
      error: (err) => this.error.set(err?.error?.error || 'Unable to load documents.'),
    });
  }
}
