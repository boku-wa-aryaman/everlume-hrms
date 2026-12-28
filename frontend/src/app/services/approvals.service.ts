import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';

export interface ApprovalRequest {
  kind: 'leave' | 'wfh' | 'correction';
  id: number;
  reference: string;
  employeeName: string;
  employeeCode: string;
  type: string;
  dates: string;
  days: number | null;
  description: string | null;
  status: string;
  comment: string | null;
  warning: string | null;
  canDecide?: boolean;
  details: { label: string; value: string }[];
  createdAt: string;
}

@Injectable({ providedIn: 'root' })
export class ApprovalsService {
  private readonly http = inject(HttpClient);

  managerQueue(status: string, search: string, kind: string) {
    let params = new HttpParams().set('status', status).set('search', search);
    if (kind) {
      params = params.set('kind', kind);
    }
    return this.http.get<{ requests: ApprovalRequest[]; pending: number }>('/api/manager/requests', { params });
  }

  decideAsManager(items: ApprovalRequest[], decision: 'Approved' | 'Rejected', comment: string) {
    return this.http.post<{ decided: { id: number }[]; skipped: { kind: string; id: number; reason: string }[] }>(
      '/api/manager/requests/decide',
      { items: items.map(({ kind, id }) => ({ kind, id })), decision, comment },
    );
  }

  corrections(status: string, search: string, departmentId: number | null) {
    let params = new HttpParams().set('status', status).set('search', search);
    if (departmentId) {
      params = params.set('departmentId', departmentId);
    }
    return this.http.get<{ requests: ApprovalRequest[]; pending: number }>('/api/hr/corrections', { params });
  }

  decideCorrections(items: ApprovalRequest[], decision: 'Approved' | 'Rejected', comment: string) {
    return this.http.post<{ decided: { id: number }[]; skipped: { kind: string; id: number; reason: string }[] }>(
      '/api/hr/corrections/decide',
      { items: items.map(({ kind, id }) => ({ kind, id })), decision, comment },
    );
  }
}
