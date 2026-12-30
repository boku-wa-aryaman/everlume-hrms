import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';

export type DocumentDecision = 'Approved' | 'Rejected' | 'Resubmission requested';

export interface HrDocument {
  id: number;
  referenceCode: string;
  employeeName: string;
  employeeCode: string;
  documentName: string;
  category: string;
  description: string | null;
  status: string;
  currentVersion: number;
  hrComment: string | null;
  canDecide: boolean;
  isSelf: boolean;
}

export interface HrDocumentDetail extends HrDocument {
  versions: { versionNumber: number; filename: string; description: string | null; createdAt: string }[];
  earlier: {
    documentId: number;
    referenceCode: string;
    documentName: string;
    status: string;
    versionNumber: number;
    createdAt: string;
  }[];
  reviews: { versionNumber: number; decision: string; comment: string | null; reviewer: string; reviewedAt: string }[];
}

export interface Policy {
  id: number;
  title: string;
  audience: string;
  audienceDepartmentId: number | null;
  version: number;
  effectiveDate: string;
  status: string;
  olderVersions?: Policy[];
}

@Injectable({ providedIn: 'root' })
export class HrDocumentsService {
  private readonly http = inject(HttpClient);

  queue(status: string, departmentId: number | null) {
    let params = new HttpParams().set('status', status);
    if (departmentId) {
      params = params.set('departmentId', departmentId);
    }
    return this.http.get<{ documents: HrDocument[]; pending: number }>('/api/hr/documents', { params });
  }

  detail(id: number) {
    return this.http.get<HrDocumentDetail>(`/api/hr/documents/${id}`);
  }

  versionFile(id: number, version: number) {
    return this.http.get(`/api/hr/documents/${id}/versions/${version}/file`, { responseType: 'blob' });
  }

  decide(documents: HrDocument[], decision: DocumentDecision, comment: string) {
    return this.http.post<{ decided: { id: number }[]; skipped: { id: number; reason: string }[] }>(
      '/api/hr/requests/decide',
      {
        items: documents.map((item) => ({ kind: 'document', id: item.id, version: String(item.currentVersion) })),
        decision,
        comment,
      },
    );
  }

  handbook() {
    return this.http.get<{ handbook: Policy | null }>('/api/hr/handbook');
  }

  publishHandbook(form: FormData) {
    return this.http.post<{ version: number }>('/api/hr/handbook', form);
  }

  policies() {
    return this.http.get<{ policies: Policy[]; departments: { id: number; name: string }[] }>('/api/hr/policies');
  }

  publish(form: FormData) {
    return this.http.post<{ version: number }>('/api/hr/policies', form);
  }

  updatePolicy(id: number, form: FormData) {
    return this.http.put<{ title: string; version: number; versioned: boolean }>(`/api/hr/policies/${id}`, form);
  }

  policyFile(id: number) {
    return this.http.get(`/api/hr/policies/${id}/file`, { responseType: 'blob' });
  }

  myPolicies() {
    return this.http.get<{ policies: Policy[] }>('/api/policies');
  }

  myPolicyFile(id: number) {
    return this.http.get(`/api/policies/${id}/file`, { responseType: 'blob' });
  }
}
