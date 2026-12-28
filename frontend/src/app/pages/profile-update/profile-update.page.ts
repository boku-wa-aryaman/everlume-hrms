import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Employee, ProfileFieldMap, ProfileUpdateRequest } from '../../models';
import { EmployeeService } from '../../services/employee.service';

@Component({
  selector: 'app-profile-update-page',
  imports: [FormsModule, RouterLink],
  templateUrl: './profile-update.page.html',
  styleUrl: './profile-update.page.scss',
})
export class ProfileUpdatePage implements OnInit {
  private readonly employees = inject(EmployeeService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  readonly employee = signal<Employee | null>(null);
  readonly fields = signal<ProfileFieldMap>({});
  readonly error = signal('');
  readonly success = signal('');
  readonly loading = signal(false);

  readonly fieldKey = signal('residential_address');
  requestedValue = '';
  reason = '';
  documentFile: File | null = null;
  documentName = '';

  readonly requests = signal<ProfileUpdateRequest[]>([]);
  // The pending request for the chosen field, if any. While one exists the form edits it.
  readonly editing = computed(
    () => this.requests().find((item) => item.status === 'Pending' && item.fieldKey === this.fieldKey()) ?? null,
  );
  // One per field: the newest, which is the one the form edits.
  readonly pendingRequests = computed(() =>
    this.requests().filter(
      (item, index, all) =>
        item.status === 'Pending' &&
        all.findIndex((other) => other.status === 'Pending' && other.fieldKey === item.fieldKey) === index,
    ),
  );
  readonly fieldOptions = computed(() => Object.entries(this.fields()));
  readonly currentValue = computed(() => this.valueFor(this.fieldKey()));

  ngOnInit() {
    this.employees.getProfile().subscribe({
      next: (response) => {
        this.employee.set(response.employee);
        this.fields.set(response.fields);
        const field = this.route.snapshot.queryParamMap.get('field');
        if (field && field in response.fields) {
          this.fieldKey.set(field);
          this.fillForm();
        }
      },
      error: (err) => this.error.set(err?.error?.error || 'Unable to load the verified profile.'),
    });
    this.loadRequests();
  }

  edit(item: ProfileUpdateRequest) {
    this.fieldKey.set(item.fieldKey);
    this.success.set('');
    this.error.set('');
    this.fillForm();
  }

  private loadRequests() {
    this.employees.listUpdateRequests().subscribe({
      next: (response) => {
        this.requests.set(response.requests);
        this.fillForm();
      },
      error: (err) => this.error.set(err?.error?.error || 'Unable to load your requests.'),
    });
  }

  private fillForm() {
    this.requestedValue = this.editing()?.requestedValue ?? '';
    this.reason = this.editing()?.reason ?? '';
    this.documentFile = null;
    this.documentName = '';
  }

  onFieldChange(value: string) {
    this.fieldKey.set(value);
    this.fillForm();
    this.success.set('');
  }

  onFileSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    this.documentFile = file;
    this.documentName = file?.name ?? '';
  }

  submit() {
    this.error.set('');
    this.success.set('');
    this.loading.set(true);
    const form = new FormData();
    form.append('fieldKey', this.fieldKey());
    form.append('requestedValue', this.requestedValue.trim());
    form.append('reason', this.reason.trim());
    if (this.documentFile) {
      form.append('document', this.documentFile);
    }
    const current = this.editing();
    const send = current
      ? this.employees.editUpdateRequest(current.id, form)
      : this.employees.submitUpdateRequest(form);
    send.subscribe({
      next: (response) => {
        this.loading.set(false);
        this.success.set(`${response.message} Reference: ${response.referenceCode}.`);
        this.loadRequests();
      },
      error: (err) => {
        this.loading.set(false);
        this.error.set(err?.error?.error || 'Unable to send the request.');
      },
    });
  }

  cancel() {
    void this.router.navigateByUrl('/dashboard');
  }

  private valueFor(fieldKey: string) {
    const person = this.employee();
    if (!person) {
      return '';
    }
    const values: Record<string, string> = {
      full_name: person.fullName,
      father_name: person.fatherName,
      residential_address: person.residentialAddress,
      contact_number: person.contactNumber,
      emergency_contact: person.emergencyContact,
    };
    return values[fieldKey] ?? '';
  }
}
