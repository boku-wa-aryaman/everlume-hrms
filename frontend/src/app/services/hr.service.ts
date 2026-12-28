import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';

export interface Department {
  id: number;
  name: string;
  headcount: number;
}

export interface HrOverview {
  headcount: number;
  probation: number;
  pendingProfileRequests: number;
  pendingCorrections: number;
  queriesAwaitingReply: number;
}

export interface RosterEmployee {
  id: number;
  employeeCode: string;
  fullName: string;
  designation: string | null;
  department: string | null;
  manager: string | null;
  status: string;
}

export interface HrRequestHistory {
  kind: string;
  id: number;
  reference: string;
  type: string;
  relevantDate: string;
  status: string;
  active: boolean;
  canDecide: boolean;
  needsManager: boolean;
  version: string | null;
  fileName: string | null;
  warning: string | null;
  comment: string | null;
  details: { label: string; value: string }[];
  createdAt: string;
}

export interface HrEmployeeProfile {
  employee: RosterEmployee & {
    initials: string;
    fatherName: string | null;
    address: string | null;
    officialEmail: string;
    phone: string | null;
    emergencyContact: string | null;
    level: string | null;
    grade: string | null;
    location: string | null;
    joiningDate: string | null;
  };
  requests: HrRequestHistory[];
  documents: { id: number; documentName: string; category: string; status: string }[];
  projects: {
    id: number;
    name: string;
    role: string;
    lead: string | null;
    startDate: string;
    endDate: string | null;
    status: string;
  }[];
}

export interface HrProfileRequest {
  id: number;
  referenceCode: string;
  employeeId: number;
  employeeName: string;
  employeeCode: string;
  fieldLabel: string;
  currentValue: string | null;
  requestedValue: string;
  reason: string;
  hasEvidence: boolean;
  status: string;
  recordChanged: boolean;
  recordValue: string | null;
  version: string;
  createdAt: string;
}

export interface DecisionResult {
  decided: number[];
  skipped: { id: number; reason: string }[];
}

const today = () => new Date().toLocaleDateString('en-CA');

@Injectable({ providedIn: 'root' })
export class HrService {
  private readonly http = inject(HttpClient);

  // The date and department picked in the header. Every HR page reads these.
  readonly date = signal(today());
  readonly departmentId = signal<number | null>(null);

  departments() {
    return this.http.get<{ departments: Department[]; total: number }>('/api/hr/departments', {
      params: { date: this.date() },
    });
  }

  overview() {
    return this.http.get<HrOverview>('/api/hr/overview', { params: this.scope() });
  }

  roster(search: string) {
    const params = this.scope().set('search', search);
    return this.http.get<{ employees: RosterEmployee[] }>('/api/hr/employees', { params });
  }

  employee(id: number) {
    return this.http.get<HrEmployeeProfile>(`/api/hr/employees/${id}`);
  }

  documentFile(employeeId: number, documentId: number) {
    return this.http.get(`/api/hr/employees/${employeeId}/documents/${documentId}/file`, { responseType: 'blob' });
  }

  profileRequests() {
    return this.http.get<{ requests: HrProfileRequest[] }>('/api/hr/profile-requests', { params: this.scope() });
  }

  evidence(requestId: number) {
    return this.http.get(`/api/hr/profile-requests/${requestId}/evidence`, { responseType: 'blob' });
  }

  decide(ids: number[], decision: 'Approved' | 'Rejected', comment: string, versions: Record<number, string>) {
    return this.http.post<DecisionResult>('/api/hr/profile-requests/decide', { ids, decision, comment, versions });
  }

  decideRequests(items: HrRequestHistory[], decision: 'Approved' | 'Rejected', comment: string) {
    return this.http.post<{ decided: { id: number }[]; skipped: { kind: string; id: number; reason: string }[] }>(
      '/api/hr/requests/decide',
      { items: items.map(({ kind, id, version }) => ({ kind, id, version })), decision, comment },
    );
  }

  private scope() {
    const params = new HttpParams().set('date', this.date());
    const department = this.departmentId();
    return department ? params.set('departmentId', department) : params;
  }
}

export function openPdf(blob: Blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
