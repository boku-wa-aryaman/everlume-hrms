import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  CreatedEmployee,
  EditableRecord,
  FormOptions,
  HrEmployeesService,
  NewDocument,
  UpdateResult,
} from '../../services/hr-employees.service';

interface Field {
  key: string;
  label: string;
  type: 'text' | 'email' | 'date' | 'number' | 'select';
  required?: boolean;
}

const SECTIONS: { title: string; fields: Field[] }[] = [
  {
    title: 'Personal details',
    fields: [
      { key: 'fullName', label: 'Legal name', type: 'text', required: true },
      { key: 'officialEmail', label: 'Official email', type: 'email', required: true },
      { key: 'personalEmail', label: 'Personal email', type: 'email' },
      { key: 'contactNumber', label: 'Contact number', type: 'text', required: true },
      { key: 'emergencyContact', label: 'Emergency contact', type: 'text' },
      { key: 'dateOfBirth', label: 'Date of birth', type: 'date', required: true },
      { key: 'fatherName', label: "Father's name", type: 'text' },
      { key: 'address', label: 'Address', type: 'text' },
    ],
  },
  {
    title: 'Employment details',
    fields: [
      { key: 'employeeCode', label: 'Employee ID', type: 'text', required: true },
      { key: 'joiningDate', label: 'Joining date', type: 'date', required: true },
      { key: 'departmentId', label: 'Department', type: 'select', required: true },
      { key: 'level', label: 'Level', type: 'select', required: true },
      { key: 'grade', label: 'Grade', type: 'select', required: true },
      { key: 'designation', label: 'Designation', type: 'select', required: true },
      { key: 'managerId', label: 'Reporting manager', type: 'select', required: true },
      { key: 'managerId2', label: 'Second reporting manager', type: 'select' },
      { key: 'hrContactId', label: 'HR contact', type: 'select' },
      { key: 'status', label: 'Employment status', type: 'select' },
      { key: 'employmentType', label: 'Employment type', type: 'select' },
      { key: 'probationMonths', label: 'Probation (months)', type: 'number' },
    ],
  },
  {
    title: 'Work details',
    fields: [
      { key: 'workLocation', label: 'Work location', type: 'select' },
      { key: 'workMode', label: 'Work mode', type: 'select' },
      { key: 'shift', label: 'Shift', type: 'select' },
    ],
  },
];

const OPTION_LISTS: Record<string, string> = {
  level: 'level',
  status: 'status',
  workLocation: 'work_location',
  workMode: 'work_mode',
  shift: 'shift',
  employmentType: 'employment_type',
};

@Component({
  selector: 'app-hr-employee-form',
  imports: [DatePipe, NgTemplateOutlet, RouterLink],
  template: `
    <header class="head">
      <h1>{{ id ? 'Update Employee' : 'Create Employee' }}</h1>
      <p>
        {{ id ? 'Changes are saved directly. No approval is needed.' : 'Enter the employee ID. It cannot be changed later.' }}
      </p>
    </header>

    <div class="tabs">
      <a [class.active]="!id" routerLink="/hr/employees/new" (click)="reset()">Create Employee</a>
      <a [class.active]="!!id" routerLink="/hr/employees">Update Employee</a>
    </div>

    @if (error()) {
      <p class="alert">{{ error() }}</p>
    }

    @if (created(); as result) {
      <section class="panel">
        <h2 class="done">Employee created</h2>
        <p><strong>{{ result.fullName }} / {{ result.employeeCode }}</strong></p>
        <dl>
          <dt>Sign-in email</dt><dd>{{ result.officialEmail }}</dd>
          <dt>Temporary password</dt><dd><code>{{ result.temporaryPassword }}</code></dd>
          <dt>Documents added</dt><dd>{{ result.documents }}</dd>
        </dl>
        <p class="warning">Copy the password now. It is stored only as a hash and cannot be shown again.</p>
        <div class="bar end">
          <a class="btn btn-ghost" [routerLink]="['/hr/employees', result.id]">View profile</a>
          <button type="button" class="btn btn-primary" (click)="reset()">Create another</button>
        </div>
      </section>
    } @else if (saved(); as result) {
      <section class="panel">
        <h2 class="done">Employee record saved successfully</h2>
        <p><strong>{{ result.fullName }} / {{ result.employeeCode }}</strong></p>
        <table>
          <thead><tr><th>Field</th><th>Previous value</th><th>Saved value</th></tr></thead>
          <tbody>
            @for (change of result.changes; track change.field) {
              <tr><td>{{ change.field }}</td><td>{{ change.previous || '—' }}</td><td>{{ change.saved || '—' }}</td></tr>
            }
            @if (result.documents) {
              <tr><td>Documents</td><td>—</td><td>{{ result.documents }} added</td></tr>
            }
            <tr><td>Effective date</td><td>—</td><td>{{ result.effectiveDate | date: 'd MMM y' }}</td></tr>
          </tbody>
        </table>
        <p class="done">The employee has an in-app notification.</p>
        @if (result.scheduled) {
          <p class="muted">The record changes on {{ result.effectiveDate | date: 'd MMM y' }}.</p>
        }
        <div class="bar end"><a class="btn btn-ghost" routerLink="/hr/employees">Back to employees</a></div>
      </section>
    } @else if (ready()) {
      @if (record(); as current) {
        <section class="panel">
          <h2>{{ current.values['fullName'] }} / {{ current.employeeCode }}</h2>
          @if (current.isSelf) {
            <p class="warning">This is your own record. Another HR user has to edit it.</p>
          }
          @for (item of current.scheduled; track item.id) {
            <p>
              Scheduled: {{ item.field }} → {{ item.value || 'removed' }} on {{ item.effectiveDate | date: 'd MMM y' }}
              <button type="button" class="link danger" (click)="cancel(item.id)">Cancel</button>
            </p>
          }
        </section>
      }

      @for (section of sections; track section.title) {
        <section class="panel">
          <h2>{{ section.title }}</h2>
          <div class="fields">
            @for (field of section.fields; track field.key) {
              @if (showField(field.key)) {
              <label>
                {{ field.label }}{{ field.required && !id ? ' *' : '' }}
                @if (field.type === 'select') {
                  <select (change)="set(field.key, $event)">
                    <option value="" [selected]="!values()[field.key]">
                      {{ managerFallback(field.key) }}
                    </option>
                    @for (option of choices()[field.key]; track option.value) {
                      <option [value]="option.value" [selected]="values()[field.key] === option.value">
                        {{ option.label }}
                      </option>
                    }
                  </select>
                } @else {
                  <input
                    [type]="field.type"
                    [value]="values()[field.key] || ''"
                    [placeholder]="field.key === 'employeeCode' ? 'ELS-0040' : ''"
                    (input)="set(field.key, $event)"
                  />
                }
                <ng-container *ngTemplateOutlet="problem; context: { key: field.key }" />
              </label>
              }
            }
          </div>
        </section>
      }
      @if (id) {
        <section class="panel">
          <h2>About this change</h2>
          <div class="fields">
            <label>
              Effective date *
              <input type="date" [value]="values()['effectiveDate'] || ''" (input)="set('effectiveDate', $event)" />
              <ng-container *ngTemplateOutlet="problem; context: { key: 'effectiveDate' }" />
            </label>
            <label class="wide">
              Reason for change *
              <input type="text" maxlength="500" [value]="values()['reason'] || ''" (input)="set('reason', $event)" />
              <ng-container *ngTemplateOutlet="problem; context: { key: 'reason' }" />
            </label>
          </div>
        </section>
      }

      <section class="panel">
        <h2>Documents</h2>
        <p class="muted">PDF only, up to 10 MB each. The employee can view them under Documents.</p>
        <div class="bar">
          <select #category>
            @for (item of options()?.categories ?? []; track item.key) {
              <option [value]="item.key">{{ item.label }}</option>
            }
          </select>
          <input type="file" accept="application/pdf" (change)="addDocument($event, category.value)" />
        </div>
        @for (item of documents(); track $index) {
          <p>
            {{ categoryLabel(item.category) }}: {{ item.file.name }}
            <button type="button" class="link danger" (click)="removeDocument($index)">Remove</button>
          </p>
        }
        <ng-container *ngTemplateOutlet="problem; context: { key: 'documents' }" />
      </section>

      <div class="bar end">
        <button type="button" class="btn btn-primary" [disabled]="saving() || record()?.isSelf" (click)="save()">
          {{ saving() ? 'Saving…' : 'Save' }}
        </button>
      </div>
    }

    <ng-template #problem let-key="key">
      @if (errors()[key]) {
        <span class="warning">{{ errors()[key] }}</span>
      }
    </ng-template>
  `,
  styleUrl: './hr.scss',
})
export class HrEmployeeFormPage {
  private readonly api = inject(HrEmployeesService);
  private readonly router = inject(Router);
  readonly id = Number(inject(ActivatedRoute).snapshot.paramMap.get('id')) || null;

  readonly sections = SECTIONS;
  readonly options = signal<FormOptions | null>(null);
  readonly record = signal<EditableRecord | null>(null);
  readonly values = signal<Record<string, string>>({});
  readonly documents = signal<NewDocument[]>([]);
  readonly errors = signal<Record<string, string>>({});
  readonly error = signal('');
  readonly saving = signal(false);
  readonly created = signal<CreatedEmployee | null>(null);
  readonly saved = signal<UpdateResult | null>(null);
  readonly ready = computed(() => !!this.options() && (!this.id || !!this.record()));

  readonly choices = computed(() => {
    const options = this.options();
    const result: Record<string, { value: string; label: string }[]> = {};
    if (!options) {
      return result;
    }
    const person = (item: FormOptions['people'][number]) => ({ value: String(item.id), label: `${item.name} (${item.code})` });
    result['departmentId'] = options.departments.map((item) => ({ value: String(item.id), label: item.name }));
    const managers = options.people.filter((item) => item.id !== this.id).map(person);
    result['managerId'] = managers.filter((item) => item.value !== this.values()['managerId2']);
    result['managerId2'] = managers.filter((item) => item.value !== this.values()['managerId']);
    result['hrContactId'] = options.people
      .filter((item) => item.status === 'Active' && (item.role === 'hr' || item.department === 'HR'))
      .map(person);
    const career = options.career ?? [];
    const level = this.values()['level'];
    const grade = this.values()['grade'];
    const grades = career.filter((item) => item.level === level).map((item) => item.grade);
    const currentGrade = this.record()?.values['grade'];
    if (currentGrade && level === this.record()?.values['level'] && !grades.includes(currentGrade)) {
      grades.push(currentGrade);
    }
    result['grade'] = grades.map((name) => ({ value: name, label: name }));
    const designations = [...(career.find((item) => item.grade === grade)?.designations ?? [])];
    const currentDesignation = this.record()?.values['designation'];
    if (currentDesignation && grade === this.record()?.values['grade'] && !designations.includes(currentDesignation)) {
      designations.push(currentDesignation);
    }
    result['designation'] = designations.map((name) => ({ value: name, label: name }));
    for (const [key, list] of Object.entries(OPTION_LISTS)) {
      const names = [...(options.lists[list] ?? [])];
      // Keep a value saved earlier even if it is no longer in the list.
      const current = this.record()?.values[key];
      if (current && !names.includes(current)) {
        names.push(current);
      }
      result[key] = names.map((name) => ({ value: name, label: name }));
    }
    return result;
  });

  constructor() {
    this.api.options().subscribe({
      next: (data) => this.options.set(data),
      error: () => this.error.set('Unable to load the form.'),
    });
    if (this.id) {
      this.load();
    }
  }

  managerFallback(key: string) {
    const record = this.record();
    if (key === 'managerId' && record?.managerName && !record.values?.['managerId']) {
      return `${record.managerName} (not in employee list)`;
    }
    if (key === 'managerId2' && record?.managerName2 && !record.values?.['managerId2']) {
      return `${record.managerName2} (not in employee list)`;
    }
    return 'Select';
  }

  showField(key: string) {
    if (key === 'employeeCode') {
      return !this.id;
    }
    if (key === 'probationMonths') {
      return this.values()['status'] === 'Probation';
    }
    if (key === 'grade') {
      return !!this.values()['level'];
    }
    if (key === 'designation') {
      return !!this.values()['grade'];
    }
    return true;
  }

  set(key: string, event: Event) {
    const value = (event.target as HTMLInputElement).value;
    this.values.update((values) => {
      const next = { ...values, [key]: value };
      if (key === 'level') {
        next['grade'] = '';
        next['designation'] = '';
      }
      if (key === 'grade') {
        next['designation'] = '';
      }
      return next;
    });
  }

  addDocument(event: Event, category: string) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) {
      this.documents.update((items) => [...items, { category, file }]);
      input.value = '';
    }
  }

  removeDocument(index: number) {
    this.documents.update((items) => items.filter((_, position) => position !== index));
  }

  categoryLabel(key: string) {
    return this.options()?.categories.find((item) => item.key === key)?.label ?? key;
  }

  save() {
    this.saving.set(true);
    this.error.set('');
    this.errors.set({});
    const failed = (err: { error?: { error?: string; fields?: Record<string, string> } }) => {
      // Entered values stay on screen; only the messages are added.
      this.saving.set(false);
      this.errors.set(err?.error?.fields ?? {});
      this.error.set(err?.error?.error || 'Unable to save.');
      window.scrollTo({ top: 0 });
    };
    if (this.id) {
      const data = { ...this.values(), version: this.record()?.version };
      this.api.update(this.id, data, this.documents()).subscribe({
        next: (result) => {
          this.saving.set(false);
          this.saved.set(result);
        },
        error: failed,
      });
    } else {
      this.api.create(this.values(), this.documents()).subscribe({
        next: (result) => {
          this.saving.set(false);
          this.created.set(result);
        },
        error: failed,
      });
    }
  }

  cancel(changeId: number) {
    this.api.cancelScheduled(changeId).subscribe({
      next: () => this.load(),
      error: (err) => this.error.set(err?.error?.error || 'Unable to cancel.'),
    });
  }

  reset() {
    if (this.id) {
      void this.router.navigateByUrl('/hr/employees/new');
      return;
    }
    this.values.set({});
    this.documents.set([]);
    this.errors.set({});
    this.error.set('');
    this.created.set(null);
  }

  private load() {
    this.api.record(this.id!).subscribe({
      next: (record) => {
        this.record.set(record);
        this.values.set({ ...record.values, effectiveDate: new Date().toLocaleDateString('en-CA'), reason: '' });
      },
      error: (err) => this.error.set(err?.error?.error || 'Unable to load this employee.'),
    });
  }
}
