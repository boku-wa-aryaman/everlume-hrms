import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { ProjectSummary } from '../models';

export type ProjectView = 'all' | 'ongoing' | 'past';

export interface ProjectOptions {
  departments: { id: number; name: string }[];
  employees: { id: number; name: string; code: string; department: string | null }[];
}

export interface ProjectDraft {
  name: string;
  description: string;
  departmentIds: number[];
  employeeIds: number[];
  projectManagerId: number | null;
  startDate: string;
  endDate: string;
}

@Injectable({ providedIn: 'root' })
export class ProjectsService {
  private readonly http = inject(HttpClient);

  list(view: ProjectView, hr = false, departmentId: number | null = null) {
    const path = hr ? '/api/hr/projects' : '/api/projects';
    let params = new HttpParams().set('view', view);
    if (hr && departmentId) {
      params = params.set('departmentId', departmentId);
    }
    return this.http.get<{ projects: ProjectSummary[]; view: ProjectView }>(path, { params });
  }

  options() {
    return this.http.get<ProjectOptions>('/api/hr/projects/options');
  }

  create(draft: ProjectDraft) {
    return this.http.post<{ project: ProjectSummary }>('/api/hr/projects', this.payload(draft));
  }

  update(id: number, draft: ProjectDraft) {
    return this.http.put<{ project: ProjectSummary }>(`/api/hr/projects/${id}`, this.payload(draft));
  }

  private payload(draft: ProjectDraft) {
    return {
      name: draft.name,
      description: draft.description,
      departmentIds: draft.departmentIds,
      employeeIds: draft.employeeIds,
      projectManagerId: draft.projectManagerId,
      startDate: draft.startDate,
      endDate: draft.endDate || null,
    };
  }
}
