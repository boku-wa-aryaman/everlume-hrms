import { DatePipe } from '@angular/common';
import { Component, OnInit, computed, effect, inject, signal, untracked } from '@angular/core';
import { ProjectSummary } from '../../models';
import { HrService } from '../../services/hr.service';
import { ProjectDraft, ProjectOptions, ProjectView, ProjectsService } from '../../services/projects.service';
import { ProjectDescription } from '../projects/project-description';

@Component({
  selector: 'app-hr-projects',
  imports: [DatePipe, ProjectDescription],
  templateUrl: './hr-projects.page.html',
  styleUrl: './hr.scss',
  styles: `
    .head.bar { justify-content: space-between; }
    .picker, .people { display: grid; gap: 8px; margin-top: 16px; }
    .picker { position: relative; }
    .menu, .people-list {
      border: 1px solid var(--line);
      border-radius: 10px;
      background: var(--card);
      padding: 8px;
      max-height: 220px;
      overflow: auto;
    }
    .menu label, .people-list label { display: flex; gap: 8px; align-items: center; padding: 4px 0; }
    .chosen { display: flex; flex-wrap: wrap; gap: 6px; }
    .chip { background: var(--ghost); border-radius: 999px; padding: 4px 10px; font-size: 13px; }
    th.description, td.description { width: 320px; min-width: 320px; max-width: 320px; }
  `,
})
export class HrProjectsPage implements OnInit {
  private readonly api = inject(ProjectsService);
  private readonly hr = inject(HrService);
  readonly views: { key: ProjectView; label: string }[] = [
    { key: 'all', label: 'All projects' },
    { key: 'ongoing', label: 'Ongoing projects' },
    { key: 'past', label: 'Past projects' },
  ];
  readonly view = signal<ProjectView>('all');
  readonly projects = signal<ProjectSummary[]>([]);
  readonly options = signal<ProjectOptions | null>(null);
  readonly error = signal('');
  readonly fields = signal<Record<string, string>>({});
  readonly loading = signal(false);
  readonly saving = signal(false);
  readonly editingId = signal<number | null>(null);
  readonly formOpen = signal(false);
  readonly departmentOpen = signal(false);
  readonly employeeQuery = signal('');
  readonly managerQuery = signal('');
  readonly draft = signal<ProjectDraft>(this.emptyDraft());

  readonly filteredEmployees = computed(() => {
    const text = this.employeeQuery().trim().toLowerCase();
    const people = this.options()?.employees ?? [];
    if (!text) {
      return people;
    }
    return people.filter(
      (person) =>
        person.name.toLowerCase().includes(text) ||
        (person.department || '').toLowerCase().includes(text) ||
        person.code.toLowerCase().includes(text),
    );
  });

  readonly filteredManagers = computed(() => {
    const text = this.managerQuery().trim().toLowerCase();
    const people = this.options()?.employees ?? [];
    if (!text) {
      return people;
    }
    return people.filter(
      (person) =>
        person.name.toLowerCase().includes(text) ||
        (person.department || '').toLowerCase().includes(text) ||
        person.code.toLowerCase().includes(text),
    );
  });

  constructor() {
    effect(() => {
      this.hr.departmentId();
      untracked(() => this.load());
    });
  }

  ngOnInit() {
    this.api.options().subscribe({
      next: (options) => this.options.set(options),
      error: () => this.error.set('Unable to load departments and employees.'),
    });
  }

  show(view: ProjectView) {
    this.view.set(view);
    this.load();
  }

  departmentNames(project: ProjectSummary) {
    return project.departments.map((item) => item.name).join(', ') || '—';
  }

  employeeNames(project: ProjectSummary) {
    return project.employees.map((item) => item.fullName).join(', ') || '—';
  }

  selectedDepartmentLabel() {
    const ids = this.draft().departmentIds;
    const names = (this.options()?.departments ?? []).filter((item) => ids.includes(item.id)).map((item) => item.name);
    return names.length ? names.join(', ') : 'Select departments';
  }

  startCreate() {
    this.editingId.set(null);
    this.draft.set(this.emptyDraft());
    this.fields.set({});
    this.error.set('');
    this.formOpen.set(true);
    this.departmentOpen.set(false);
    this.employeeQuery.set('');
    this.managerQuery.set('');
  }

  startEdit(project: ProjectSummary) {
    this.editingId.set(project.id);
    this.draft.set({
      name: project.name,
      description: project.description || '',
      departmentIds: project.departments.map((item) => item.id),
      employeeIds: project.employees.map((item) => item.id),
      projectManagerId: project.projectManager?.id ?? null,
      startDate: project.startDate,
      endDate: project.endDate || '',
    });
    this.fields.set({});
    this.error.set('');
    this.formOpen.set(true);
    this.departmentOpen.set(false);
    this.employeeQuery.set('');
    this.managerQuery.set('');
  }

  cancel() {
    this.formOpen.set(false);
    this.editingId.set(null);
  }

  setField(key: keyof ProjectDraft, event: Event) {
    const value = (event.target as HTMLInputElement | HTMLTextAreaElement).value;
    this.draft.update((draft) => ({ ...draft, [key]: value }));
  }

  toggleDepartment(id: number) {
    this.draft.update((draft) => ({
      ...draft,
      departmentIds: draft.departmentIds.includes(id)
        ? draft.departmentIds.filter((item) => item !== id)
        : [...draft.departmentIds, id],
    }));
  }

  toggleEmployee(id: number) {
    this.draft.update((draft) => ({
      ...draft,
      employeeIds: draft.employeeIds.includes(id)
        ? draft.employeeIds.filter((item) => item !== id)
        : [...draft.employeeIds, id],
      projectManagerId:
        draft.employeeIds.includes(id) && draft.projectManagerId === id ? null : draft.projectManagerId,
    }));
  }

  chooseManager(id: number | null) {
    this.draft.update((draft) => ({
      ...draft,
      projectManagerId: id,
      employeeIds: id && !draft.employeeIds.includes(id) ? [...draft.employeeIds, id] : draft.employeeIds,
    }));
  }

  selectedManager() {
    const id = this.draft().projectManagerId;
    return (this.options()?.employees ?? []).find((person) => person.id === id) ?? null;
  }

  selectedEmployees() {
    const ids = this.draft().employeeIds;
    return (this.options()?.employees ?? []).filter((person) => ids.includes(person.id));
  }

  save() {
    this.saving.set(true);
    this.error.set('');
    this.fields.set({});
    const request = this.editingId()
      ? this.api.update(this.editingId()!, this.draft())
      : this.api.create(this.draft());
    request.subscribe({
      next: () => {
        this.saving.set(false);
        this.formOpen.set(false);
        this.load();
      },
      error: (err) => {
        this.saving.set(false);
        this.fields.set(err?.error?.fields ?? {});
        this.error.set(err?.error?.error || 'Unable to save the project.');
      },
    });
  }

  private load() {
    this.loading.set(true);
    this.api.list(this.view(), true, this.hr.departmentId()).subscribe({
      next: (response) => {
        this.projects.set(response.projects);
        this.loading.set(false);
      },
      error: (err) => {
        this.loading.set(false);
        this.error.set(err?.error?.error || 'Unable to load projects.');
      },
    });
  }

  private emptyDraft(): ProjectDraft {
    return {
      name: '',
      description: '',
      departmentIds: [],
      employeeIds: [],
      projectManagerId: null,
      startDate: '',
      endDate: '',
    };
  }
}
