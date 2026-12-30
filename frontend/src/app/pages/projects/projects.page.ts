import { DatePipe } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { ProjectSummary } from '../../models';
import { ProjectView, ProjectsService } from '../../services/projects.service';
import { ProjectDescription } from './project-description';

@Component({
  selector: 'app-projects-page',
  imports: [DatePipe, ProjectDescription],
  templateUrl: './projects.page.html',
  styleUrl: './projects.page.scss',
})
export class ProjectsPage implements OnInit {
  private readonly api = inject(ProjectsService);
  readonly views: { key: ProjectView; label: string }[] = [
    { key: 'all', label: 'All projects' },
    { key: 'ongoing', label: 'My ongoing projects' },
    { key: 'past', label: 'My past projects' },
  ];
  readonly view = signal<ProjectView>('all');
  readonly projects = signal<ProjectSummary[]>([]);
  readonly error = signal('');
  readonly loading = signal(false);

  ngOnInit() {
    this.load();
  }

  show(view: ProjectView) {
    this.view.set(view);
    this.load();
  }

  departmentNames(project: ProjectSummary) {
    return project.departments.map((item) => item.name).join(', ') || '—';
  }

  private load() {
    this.loading.set(true);
    this.error.set('');
    this.api.list(this.view()).subscribe({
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
}
