import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { AttendanceDay } from '../models';

export interface Week {
  weekStart: string;
  weekEnd: string;
  worked: number;
  required: number;
  waiting: number;
  short: boolean;
  issues: { date: string; label: string; text: string }[];
}

export interface Person {
  employeeId: number;
  employeeCode: string;
  fullName: string;
  department: string | null;
  isSelf: boolean;
}

export type ShortfallRow = Person &
  Week & { queryId: number | null; awaitingHr: boolean; remindedToday: boolean };

export interface EmployeeMonth {
  employee: Person;
  today: string;
  days: AttendanceDay[];
  weeks: Week[];
  leaveTypes: { key: string; label: string }[];
  balances: { casual: number; earned: number };
  futureYearLeave?: boolean;
}

export interface Query {
  id: number;
  employeeId: number;
  employeeName: string;
  weekStart: string;
  status: 'Open' | 'Resolved';
  awaitingHr: boolean;
  messages: { kind: string; body: string; sender: string; fromEmployee: boolean; createdAt: string }[];
}

@Injectable({ providedIn: 'root' })
export class AttendanceService {
  private readonly http = inject(HttpClient);

  shortfall(month: string, departmentId: number | null) {
    return this.http.get<{ rows: ShortfallRow[] }>('/api/hr/attendance/shortfall', {
      params: this.scope(month, departmentId),
    });
  }

  remind(items: { employeeId: number; weekStart: string }[]) {
    return this.http.post<{ queued: number; skipped: string[] }>('/api/hr/attendance/remind', { items });
  }

  summary(month: string, departmentId: number | null) {
    return this.http.get<{ weekStarts: string[]; employees: (Person & { weeks: Week[] })[] }>(
      '/api/hr/attendance/summary',
      { params: this.scope(month, departmentId) },
    );
  }

  employeeMonth(employeeId: number, month: string) {
    return this.http.get<EmployeeMonth>(`/api/hr/attendance/employees/${employeeId}`, { params: { month } });
  }

  addPunches(employeeId: number, body: { date: string; punchIn: string; punchOut: string; reason: string }) {
    return this.http.post(`/api/hr/attendance/employees/${employeeId}/punches`, body);
  }

  addLeave(
    employeeId: number,
    body: { date: string; leaveTypeKey: string; duration: string; session: string; reason: string },
  ) {
    return this.http.post(`/api/hr/attendance/employees/${employeeId}/leave`, body);
  }

  allQueries(departmentId: number | null) {
    const params: Record<string, number> = departmentId ? { departmentId } : {};
    return this.http.get<{ queries: Query[] }>('/api/hr/attendance/queries', { params });
  }

  startQuery(employeeId: number, weekStart: string, body: string) {
    return this.http.post<Query>('/api/hr/attendance/queries', { employeeId, weekStart, body });
  }

  resolve(queryId: number) {
    return this.http.post<Query>(`/api/hr/attendance/queries/${queryId}/resolve`, {});
  }

  myQueries() {
    return this.http.get<{ queries: Query[] }>('/api/attendance-queries');
  }

  reply(queryId: number, body: string) {
    return this.http.post<Query>(`/api/attendance-queries/${queryId}/messages`, { body });
  }

  private scope(month: string, departmentId: number | null) {
    const params = new HttpParams().set('month', month);
    return departmentId ? params.set('departmentId', departmentId) : params;
  }
}

export const thisMonth = () => new Date().toLocaleDateString('en-CA').slice(0, 7);
