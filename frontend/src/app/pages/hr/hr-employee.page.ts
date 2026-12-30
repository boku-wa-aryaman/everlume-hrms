import { DatePipe } from '@angular/common';
import { Component, effect, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { HrEmployeeProfile, HrService, openPdf } from '../../services/hr.service';
import { ProfileInformation } from '../profile/profile-information';
import { HrEmployeeRequests } from './hr-employee-requests';

@Component({
  selector: 'app-hr-employee',
  imports: [DatePipe, RouterLink, HrEmployeeRequests, ProfileInformation],
  template: `
    <header class="head">
      <h1>Employee 360° Profile</h1>
      <p><a routerLink="/hr/dashboard">Dashboard</a> › {{ profile()?.employee?.fullName }}</p>
    </header>

    @if (error()) {
      <p class="alert">{{ error() }}</p>
    }

    @if (profile(); as data) {
      @let person = data.employee;
      <section class="panel">
        <h2>{{ person.fullName }} / {{ person.employeeCode }}</h2>
        <p class="muted">
          {{ person.designation }} | {{ person.department }} | Joined
          {{ person.joiningDate | date: 'd MMM y' }} | Managers: {{ person.manager || '—' }} | {{ person.status }}
        </p>
        <a class="link" [routerLink]="['/hr/employees', person.id, 'edit']">Edit details</a>
      </section>

      <div class="tabs">
        @for (name of tabs; track name) {
          <button type="button" [class.active]="tab() === name" (click)="tab.set(name)">{{ name }}</button>
        }
      </div>

      @switch (tab()) {
        @case ('Information') {
          <app-profile-information [profile]="data" />
        }
        @case ('Requests') {
          <app-hr-employee-requests [employeeId]="person.id" [items]="data.requests" (changed)="load()" />
        }
        @case ('Documents') {
          <section class="panel table-panel">
            <table>
              <thead><tr><th>Document</th><th>Category</th><th>Verification</th><th>Action</th></tr></thead>
              <tbody>
                @for (item of data.documents; track item.id) {
                  <tr>
                    <td>{{ item.documentName }}</td>
                    <td>{{ item.category }}</td>
                    <td>{{ item.status }}</td>
                    <td>
                      <button type="button" class="link" (click)="preview(item.id)">Preview</button>
                      @if (item.status === 'Pending verification') {
                        <button type="button" class="link" (click)="tab.set('Requests')">Review</button>
                      }
                    </td>
                  </tr>
                } @empty {
                  <tr><td colspan="4" class="muted">No documents.</td></tr>
                }
              </tbody>
            </table>
          </section>
        }
      }
    }
  `,
  styleUrl: './hr.scss',
})
export class HrEmployeePage {
  private readonly hr = inject(HrService);
  private readonly params = toSignal(inject(ActivatedRoute).paramMap, { requireSync: true });
  private readonly id = signal(0);

  readonly tabs = ['Information', 'Requests', 'Documents'];
  readonly tab = signal('Information');
  readonly profile = signal<HrEmployeeProfile | null>(null);
  readonly error = signal('');
  constructor() {
    effect(() => {
      this.id.set(Number(this.params().get('id')));
      this.tab.set('Information');
      this.load();
    });
  }

  load() {
    const id = this.id();
    if (!id) {
      return;
    }
    this.hr.employee(id).subscribe({
      next: (data) => this.profile.set(data),
      error: (err) => this.error.set(err?.error?.error || 'Unable to load this employee.'),
    });
  }

  preview(documentId: number) {
    this.hr.documentFile(this.id(), documentId).subscribe({
      next: openPdf,
      error: () => this.error.set('Unable to open this document.'),
    });
  }
}
