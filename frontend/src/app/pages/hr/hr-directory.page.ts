import { DatePipe } from '@angular/common';
import { Component, ElementRef, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DirectoryEmployee, FormOptions, HrEmployeesService } from '../../services/hr-employees.service';
import { HrService } from '../../services/hr.service';

@Component({
  selector: 'app-hr-directory',
  imports: [DatePipe, RouterLink],
  template: `
    <header class="head">
      <h1>Employees</h1>
      <p>Search for an existing employee</p>
    </header>

    <div class="tabs">
      <a routerLink="/hr/employees/new">Create Employee</a>
      <a class="active" routerLink="/hr/employees">Employees</a>
    </div>

    @if (error()) {
      <p class="alert">{{ error() }}</p>
    }

    <div class="panel bar">
      <input
        #box
        type="search"
        class="grow"
        placeholder="Search name, employee ID, email or department"
        (keyup.enter)="find(box.value)"
      />
      <button type="button" class="btn btn-primary" (click)="find(box.value)">Search</button>
      @if (options(); as lists) {
        <select #departmentBox (change)="chooseDepartment($event)">
          <option value="" [selected]="!hr.departmentId()">Department: All</option>
          @for (item of lists.departments; track item.id) {
            <option [value]="item.id" [selected]="hr.departmentId() === item.id">{{ item.name }}</option>
          }
        </select>
      }
      <select (change)="chooseStatus($event)">
        <option value="" [selected]="!status()">Status: All</option>
        @for (name of options()?.lists?.['status'] ?? []; track name) {
          <option [value]="name" [selected]="status() === name">{{ name }}</option>
        }
      </select>
      <button type="button" class="btn btn-ghost" (click)="clear(box)">Clear filters</button>
    </div>

    <section class="panel table-panel">
      <table>
        <thead>
          <tr><th>Employee ID</th><th>Name</th><th>Department</th><th>Joining date</th><th>Status</th><th>Action</th></tr>
        </thead>
        <tbody>
          @for (person of employees(); track person.id) {
            <tr>
              <td>{{ person.employeeCode }}</td>
              <td><a class="link" [routerLink]="['/hr/employees', person.id]">{{ person.fullName }}</a></td>
              <td>{{ person.department || '—' }}</td>
              <td>{{ person.joiningDate ? (person.joiningDate | date: 'd MMM y') : '—' }}</td>
              <td>{{ person.status }}</td>
              <td>
                <a class="link" [routerLink]="['/hr/employees', person.id]">View details</a>
                <a class="link" [routerLink]="['/hr/employees', person.id, 'edit']">Edit details</a>
              </td>
            </tr>
          } @empty {
            <tr><td colspan="6" class="muted">No employees match. Clear the filters and search again.</td></tr>
          }
        </tbody>
      </table>
    </section>
  `,
  styleUrl: './hr.scss',
})
export class HrDirectoryPage {
  private readonly api = inject(HrEmployeesService);
  readonly hr = inject(HrService);
  readonly options = signal<FormOptions | null>(null);
  readonly employees = signal<DirectoryEmployee[]>([]);
  readonly status = signal('');
  readonly error = signal('');
  private readonly search = signal('');
  private readonly departmentBox = viewChild<ElementRef<HTMLSelectElement>>('departmentBox');

  constructor() {
    this.api.options().subscribe((data) => this.options.set(data));
    effect(() => {
      this.hr.departmentId();
      untracked(() => this.load());
    });
    // The options arrive after the select is created, so point it at the saved department.
    effect(() => {
      const id = this.hr.departmentId();
      this.options();
      const box = this.departmentBox();
      if (box) {
        box.nativeElement.value = id ? String(id) : '';
      }
    });
  }

  find(value: string) {
    this.search.set(value.trim());
    this.load();
  }

  chooseDepartment(event: Event) {
    this.hr.departmentId.set(Number((event.target as HTMLSelectElement).value) || null);
  }

  chooseStatus(event: Event) {
    this.status.set((event.target as HTMLSelectElement).value);
    this.load();
  }

  clear(box: HTMLInputElement) {
    box.value = '';
    this.search.set('');
    this.status.set('');
    this.load();
  }

  private load() {
    this.api.search(this.search(), this.hr.departmentId(), this.status()).subscribe({
      next: (response) => this.employees.set(response.employees),
      error: (err) => this.error.set(err?.error?.error || 'Unable to load employees.'),
    });
  }
}
