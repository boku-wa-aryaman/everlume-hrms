import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';

export interface FormOptions {
  lists: Record<string, string[]>;
  departments: { id: number; name: string }[];
  categories: { key: string; label: string }[];
  career: { level: string; grade: string; designations: string[] }[];
  people: { id: number; name: string; code: string; role: string; status: string; department: string | null }[];
  projects: { id: number; name: string; projectManager: string | null }[];
}

export interface DirectoryEmployee {
  id: number;
  employeeCode: string;
  fullName: string;
  officialEmail: string;
  department: string | null;
  joiningDate: string | null;
  status: string;
}

export interface EditableRecord {
  id: number;
  employeeCode: string;
  version: number;
  isSelf: boolean;
  managerName: string | null;
  managerName2: string | null;
  skipLineManager: string | null;
  values: Record<string, string>;
  scheduled: { id: number; field: string; value: string | null; effectiveDate: string }[];
}

export interface CreatedEmployee {
  id: number;
  employeeCode: string;
  fullName: string;
  officialEmail: string;
  temporaryPassword: string;
  documents: number;
}

export interface UpdateResult {
  employeeCode: string;
  fullName: string;
  effectiveDate: string;
  scheduled: boolean;
  changes: { field: string; previous: string | null; saved: string | null }[];
  documents: number;
}

export interface NewDocument {
  category: string;
  file: File;
}

@Injectable({ providedIn: 'root' })
export class HrEmployeesService {
  private readonly http = inject(HttpClient);

  options() {
    return this.http.get<FormOptions>('/api/hr/form-options');
  }

  search(search: string, departmentId: number | null, status: string) {
    let params = new HttpParams().set('search', search).set('status', status);
    if (departmentId) {
      params = params.set('departmentId', departmentId);
    }
    return this.http.get<{ employees: DirectoryEmployee[] }>('/api/hr/directory', { params });
  }

  record(id: number) {
    return this.http.get<EditableRecord>(`/api/hr/directory/${id}`);
  }

  create(data: Record<string, unknown>, documents: NewDocument[]) {
    return this.http.post<CreatedEmployee>('/api/hr/directory', this.form(data, documents));
  }

  update(id: number, data: Record<string, unknown>, documents: NewDocument[]) {
    return this.http.put<UpdateResult>(`/api/hr/directory/${id}`, this.form(data, documents));
  }

  cancelScheduled(changeId: number) {
    return this.http.delete(`/api/hr/scheduled-changes/${changeId}`);
  }

  private form(data: Record<string, unknown>, documents: NewDocument[]) {
    const form = new FormData();
    form.set('data', JSON.stringify(data));
    for (const item of documents) {
      form.append('categories', item.category);
      form.append('files', item.file);
    }
    return form;
  }
}
