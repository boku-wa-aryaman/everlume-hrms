import { DatePipe } from '@angular/common';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { HrDocumentsService, Policy } from '../../services/hr-documents.service';
import { HrService, openPdf } from '../../services/hr.service';
import { HrDocTabs } from './hr-doc-tabs';

@Component({
  selector: 'app-hr-policies',
  imports: [DatePipe, HrDocTabs],
  template: `
    <header class="head">
      <h1>Documents</h1>
      <p>Upload the employee handbook, then publish the other company policies.</p>
    </header>
    <app-hr-doc-tabs />

    @if (error()) {
      <p class="alert">{{ error() }}</p>
    }
    @if (message()) {
      <p class="success">{{ message() }}</p>
    }

    <section class="panel">
      <h2>Employee handbook</h2>
      @if (handbook(); as book) {
        <p class="muted">
          {{ book.title }} · version {{ book.version }} · effective {{ book.effectiveDate | date: 'd MMM y' }} · {{ book.status }}
        </p>
        <div class="bar">
          <button type="button" class="link" (click)="view(book)">View handbook</button>
        </div>
      } @else {
        <p class="muted">No handbook has been uploaded yet.</p>
      }
    </section>

    <form class="panel" #handbookForm (submit)="publishHandbook($event, handbookForm)">
      <h2>Upload handbook</h2>
      <p class="muted">A new PDF publishes the next handbook version. The handbook is for all employees.</p>
      <div class="fields">
        <label>Handbook name
          <input name="title" maxlength="180" [value]="handbook()?.title || 'Everlume Employee Policy Handbook'" />
        </label>
        <label>Effective date <input name="effectiveDate" type="date" /></label>
        <label>Handbook PDF <input name="file" type="file" accept="application/pdf" /></label>
      </div>
      <div class="bar end">
        <button type="submit" class="btn btn-primary" [disabled]="busy()">{{ busy() ? 'Publishing…' : 'Publish handbook' }}</button>
      </div>
    </form>

    <section class="panel table-panel">
      <h2>Policies</h2>
      <table>
        <thead>
          <tr><th>Policy</th><th>Audience</th><th>Version</th><th>Effective</th><th>Status</th><th>Action</th></tr>
        </thead>
        <tbody>
          @for (policy of visiblePolicies(); track policy.id) {
            <tr [class.selected]="selected()?.id === policy.id" (click)="select(policy)">
              <td>{{ policy.title }}</td>
              <td>{{ policy.audience }}</td>
              <td>{{ policy.version }}</td>
              <td>{{ policy.effectiveDate | date: 'd MMM y' }}</td>
              <td>{{ policy.status }}</td>
              <td>
                <button type="button" class="link" (click)="view(policy); $event.stopPropagation()">View policy</button>
                <button type="button" class="link" (click)="select(policy); $event.stopPropagation()">Edit</button>
              </td>
            </tr>
          } @empty {
            <tr><td colspan="6" class="muted">No policies published yet.</td></tr>
          }
        </tbody>
      </table>
    </section>

    @if (selected(); as policy) {
      <form class="panel" #editForm (submit)="saveEdit($event, editForm)">
        <h2>Edit {{ policy.title }}</h2>
        <p class="muted">Change the name on its own, or choose a new PDF to publish the next version.</p>
        <div class="fields">
          <label>Policy name
            <input name="title" maxlength="180" [value]="policy.title" />
          </label>
          <label>New PDF (optional)
            <input name="file" type="file" accept="application/pdf" />
          </label>
        </div>
        <div class="bar end">
          <button type="button" class="btn btn-ghost" (click)="selected.set(null)">Cancel</button>
          <button type="submit" class="btn btn-primary" [disabled]="busy()">{{ busy() ? 'Saving…' : 'Save' }}</button>
        </div>
      </form>
    }

    <form class="panel" #form (submit)="publish($event, form)">
      <h2>Upload new policy or version</h2>
      <div class="fields">
        <label>Policy title
          <input name="title" list="titles" maxlength="180" placeholder="Pick an existing title for a new version" />
        </label>
        <label>Audience
          <select name="audience">
            <option value="">All employees</option>
            @for (department of departments(); track department.id) {
              <option [value]="department.id">{{ department.name }} only</option>
            }
          </select>
        </label>
        <label>Effective date <input name="effectiveDate" type="date" /></label>
        <label>Policy PDF <input name="file" type="file" accept="application/pdf" /></label>
      </div>
      <datalist id="titles">
        @for (title of titles(); track title) {
          <option [value]="title"></option>
        }
      </datalist>
      <div class="bar end">
        <button type="submit" class="btn btn-primary" [disabled]="busy()">{{ busy() ? 'Publishing…' : 'Publish' }}</button>
      </div>
    </form>
  `,
  styleUrl: './hr.scss',
})
export class HrPoliciesPage {
  private readonly api = inject(HrDocumentsService);
  private readonly hr = inject(HrService);

  readonly handbook = signal<Policy | null>(null);
  readonly policies = signal<Policy[]>([]);
  readonly departments = signal<{ id: number; name: string }[]>([]);
  readonly titles = computed(() => [...new Set(this.visiblePolicies().map((item) => item.title))]);
  readonly visiblePolicies = computed(() => {
    const handbookTitle = this.handbook()?.title;
    const departmentId = this.hr.departmentId();
    return this.policies().filter((policy) => {
      if (handbookTitle && policy.title === handbookTitle) {
        return false;
      }
      return !departmentId || policy.audienceDepartmentId == null || policy.audienceDepartmentId === departmentId;
    });
  });
  readonly selected = signal<Policy | null>(null);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly message = signal('');

  constructor() {
    effect(() => {
      this.hr.departmentId();
      untracked(() => this.load());
    });
  }

  select(policy: Policy) {
    this.selected.set(policy);
    this.error.set('');
    this.message.set('');
  }

  view(policy: Policy) {
    this.api.policyFile(policy.id).subscribe({
      next: openPdf,
      error: () => this.error.set('Unable to open this policy.'),
    });
  }

  saveEdit(event: Event, form: HTMLFormElement) {
    event.preventDefault();
    const policy = this.selected();
    if (!policy) {
      return;
    }
    this.error.set('');
    this.message.set('');
    this.busy.set(true);
    this.api.updatePolicy(policy.id, new FormData(form)).subscribe({
      next: (response) => {
        this.busy.set(false);
        this.message.set(
          response.versioned
            ? `Version ${response.version} saved. Employees see it from its effective date.`
            : 'Policy name updated.',
        );
        this.selected.set(null);
        this.load();
      },
      error: (err) => {
        this.busy.set(false);
        this.error.set(err?.error?.error || 'Unable to save this policy.');
      },
    });
  }

  publishHandbook(event: Event, form: HTMLFormElement) {
    event.preventDefault();
    this.error.set('');
    this.message.set('');
    this.busy.set(true);
    this.api.publishHandbook(new FormData(form)).subscribe({
      next: (response) => {
        this.busy.set(false);
        this.message.set(`Handbook version ${response.version} saved. Employees see it from its effective date.`);
        form.reset();
        this.load();
      },
      error: (err) => {
        this.busy.set(false);
        this.error.set(err?.error?.error || 'Unable to publish the handbook.');
      },
    });
  }

  publish(event: Event, form: HTMLFormElement) {
    event.preventDefault();
    this.error.set('');
    this.message.set('');
    this.busy.set(true);
    this.api.publish(new FormData(form)).subscribe({
      next: (response) => {
        this.busy.set(false);
        this.message.set(`Version ${response.version} saved. Employees see it from its effective date.`);
        form.reset();
        this.load();
      },
      error: (err) => {
        this.busy.set(false);
        this.error.set(err?.error?.error || 'Unable to publish.');
      },
    });
  }

  private load() {
    this.api.handbook().subscribe({
      next: (response) => this.handbook.set(response.handbook),
      error: (err) => this.error.set(err?.error?.error || 'Unable to load the handbook.'),
    });
    this.api.policies().subscribe({
      next: (response) => {
        this.policies.set(response.policies);
        this.departments.set(response.departments);
        const selected = this.selected();
        if (selected) {
          this.selected.set(response.policies.find((item) => item.id === selected.id) ?? null);
        }
      },
      error: (err) => this.error.set(err?.error?.error || 'Unable to load policies.'),
    });
  }
}
