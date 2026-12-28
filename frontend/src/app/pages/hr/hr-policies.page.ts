import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { HrDocumentsService, Policy } from '../../services/hr-documents.service';
import { openPdf } from '../../services/hr.service';
import { HrDocTabs } from './hr-doc-tabs';

@Component({
  selector: 'app-hr-policies',
  imports: [DatePipe, HrDocTabs],
  template: `
    <header class="head">
      <h1>Documents</h1>
      <p>Publish company policies. Earlier versions are kept.</p>
    </header>
    <app-hr-doc-tabs />

    @if (error()) {
      <p class="alert">{{ error() }}</p>
    }
    @if (message()) {
      <p class="success">{{ message() }}</p>
    }

    <section class="panel table-panel">
      <table>
        <thead>
          <tr><th>Policy / handbook</th><th>Audience</th><th>Version</th><th>Effective</th><th>Status</th><th>Action</th></tr>
        </thead>
        <tbody>
          @for (policy of policies(); track policy.id) {
            <tr>
              <td>{{ policy.title }}</td>
              <td>{{ policy.audience }}</td>
              <td>{{ policy.version }}</td>
              <td>{{ policy.effectiveDate | date: 'd MMM y' }}</td>
              <td>{{ policy.status }}</td>
              <td><button type="button" class="link" (click)="view(policy)">View policy</button></td>
            </tr>
          } @empty {
            <tr><td colspan="6" class="muted">No policies published yet.</td></tr>
          }
        </tbody>
      </table>
    </section>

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

  readonly policies = signal<Policy[]>([]);
  readonly departments = signal<{ id: number; name: string }[]>([]);
  readonly titles = computed(() => [...new Set(this.policies().map((item) => item.title))]);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly message = signal('');

  constructor() {
    this.load();
  }

  view(policy: Policy) {
    this.api.policyFile(policy.id).subscribe({
      next: openPdf,
      error: () => this.error.set('Unable to open this policy.'),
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
    this.api.policies().subscribe({
      next: (response) => {
        this.policies.set(response.policies);
        this.departments.set(response.departments);
      },
      error: (err) => this.error.set(err?.error?.error || 'Unable to load policies.'),
    });
  }
}
