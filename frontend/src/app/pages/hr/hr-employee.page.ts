import { DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { HrEmployeeProfile, HrService, openPdf } from '../../services/hr.service';
import { HrEmployeeRequests } from './hr-employee-requests';

@Component({
  selector: 'app-hr-employee',
  imports: [DatePipe, RouterLink, HrEmployeeRequests],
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
        @case ('Overview') {
          <div class="two">
            <section class="panel">
              <h2>Personal information</h2>
              <dl>
                <dt>Father's name</dt><dd>{{ person.fatherName || '—' }}</dd>
                <dt>Address</dt><dd>{{ person.address || '—' }}</dd>
                <dt>Official email</dt><dd>{{ person.officialEmail }}</dd>
                <dt>Phone</dt><dd>{{ person.phone || '—' }}</dd>
                <dt>Emergency contact</dt><dd>{{ person.emergencyContact || '—' }}</dd>
              </dl>
            </section>
            <section class="panel">
              <h2>Employment information</h2>
              <dl>
                <dt>Employee level</dt><dd>{{ person.level || '—' }}</dd>
                <dt>Grade</dt><dd>{{ person.grade || '—' }}</dd>
                <dt>Title</dt><dd>{{ person.designation || '—' }}</dd>
                <dt>Department</dt><dd>{{ person.department }}</dd>
                <dt>Managers</dt><dd>{{ person.manager || '—' }}</dd>
                <dt>Location / mode</dt><dd>{{ person.location || '—' }}</dd>
                <dt>Joining / status</dt><dd>{{ person.joiningDate | date: 'd MMM y' }} / {{ person.status }}</dd>
              </dl>
            </section>
          </div>
          <section class="panel"><strong>Employment history</strong> · {{ person.joiningDate | date: 'd MMM y' }} · Joined Everlume</section>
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
        @case ('Projects') {
          <section class="panel table-panel">
            <table>
              <thead><tr><th>Project</th><th>Role</th><th>Lead</th><th>Start</th><th>End</th><th>Status</th></tr></thead>
              <tbody>
                @for (item of data.projects; track item.id) {
                  <tr>
                    <td>{{ item.name }}</td>
                    <td>{{ item.role }}</td>
                    <td>{{ item.lead || '—' }}</td>
                    <td>{{ item.startDate | date: 'd MMM y' }}</td>
                    <td>{{ item.endDate ? (item.endDate | date: 'd MMM y') : '—' }}</td>
                    <td>{{ item.status }}</td>
                  </tr>
                } @empty {
                  <tr><td colspan="6" class="muted">No project assignments recorded.</td></tr>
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
  private readonly id = Number(inject(ActivatedRoute).snapshot.paramMap.get('id'));

  readonly tabs = ['Overview', 'Requests', 'Documents', 'Projects'];
  readonly tab = signal('Overview');
  readonly profile = signal<HrEmployeeProfile | null>(null);
  readonly error = signal('');
  constructor() {
    this.load();
  }

  load() {
    this.hr.employee(this.id).subscribe({
      next: (data) => this.profile.set(data),
      error: (err) => this.error.set(err?.error?.error || 'Unable to load this employee.'),
    });
  }

  preview(documentId: number) {
    this.hr.documentFile(this.id, documentId).subscribe({
      next: openPdf,
      error: () => this.error.set('Unable to open this document.'),
    });
  }
}
