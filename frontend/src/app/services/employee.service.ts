import { HttpClient } from '@angular/common/http';
import { Injectable, signal } from '@angular/core';
import { tap } from 'rxjs';
import {
  AppNotification,
  AttendanceDay,
  AttendanceMonth,
  DocumentCategory,
  DocumentSubmitResponse,
  CareerGraph,
  Employee,
  EmployeeDocument,
  Profile360,
  FloatingHoliday,
  Handbook,
  Holiday,
  LeaveBalances,
  LeaveDraft,
  LeaveRequest,
  NotificationRequestDetail,
  LeaveType,
  ProfileFieldMap,
  ProfileUpdateRequest,
} from '../models';

@Injectable({ providedIn: 'root' })
export class EmployeeService {
  readonly unread = signal(0);

  constructor(private readonly http: HttpClient) {}

  getProfile() {
    return this.http.get<{ employee: Employee; fields: ProfileFieldMap }>('/api/employees/me');
  }

  getProfile360() {
    return this.http.get<Profile360>('/api/employees/me/profile');
  }

  getCareerGraph() {
    return this.http.get<CareerGraph>('/api/career-graph');
  }

  submitUpdateRequest(form: FormData) {
    return this.http.post<{ ok: boolean; referenceCode: string; status: string; message: string }>(
      '/api/profile-update-requests',
      form,
    );
  }

  editUpdateRequest(requestId: number, form: FormData) {
    return this.http.put<{ ok: boolean; referenceCode: string; status: string; message: string }>(
      `/api/profile-update-requests/${requestId}`,
      form,
    );
  }

  listLeaveTypes() {
    return this.http.get<{ leaveTypes: LeaveType[] }>('/api/leave-types');
  }

  listUpdateRequests() {
    return this.http.get<{ requests: ProfileUpdateRequest[] }>('/api/profile-update-requests');
  }

  listNotifications(portal: 'employee' | 'hr' = 'employee') {
    return this.http
      .get<{ notifications: AppNotification[]; unread: number }>('/api/notifications', {
        params: portal === 'hr' ? { portal: 'hr' } : {},
      })
      .pipe(tap((response) => this.unread.set(response.unread)));
  }

  getUpdateRequest(requestId: number) {
    return this.http.get<NotificationRequestDetail>(`/api/profile-update-requests/${requestId}`);
  }

  getNotificationRequest(requestType: string, requestId: number) {
    return this.http.get<NotificationRequestDetail>(`/api/notifications/${requestType}/${requestId}`);
  }

  listLeaves() {
    return this.http.get<{ leaves: LeaveRequest[] }>('/api/leaves-data');
  }

  submitLeave(form: FormData) {
    return this.http.post<{ ok: boolean; status: string; message: string; balances: LeaveBalances }>(
      '/api/leaves-data',
      form,
    );
  }

  submitLeaves(requests: LeaveDraft[]) {
    return this.http.post<{ ok: boolean; status: string; message: string; balances: LeaveBalances }>(
      '/api/leaves-data',
      {
        requests: requests.map((item) => ({
          leaveTypeKey: item.leaveTypeKey,
          startDate: item.startDate,
          endDate: item.endDate,
          durationType: item.durationType,
          halfDaySession: item.halfDaySession,
          description: item.description,
        })),
      },
    );
  }

  getLeaveBalances() {
    return this.http.get<{ balances: LeaveBalances }>('/api/leave-balances');
  }

  getNearestFloatingLeave() {
    return this.http.get<{ holiday: FloatingHoliday | null }>('/api/floating-leave/nearest');
  }

  listFloatingHolidays() {
    return this.http.get<{ holidays: FloatingHoliday[] }>('/api/floating-holidays');
  }

  listHolidays() {
    return this.http.get<{ holidays: Holiday[] }>('/api/holidays');
  }

  getAttendanceMonth(year: number, month: number) {
    return this.http.get<AttendanceMonth>('/api/attendance', { params: { year, month } });
  }

  getAttendanceDay(date: string) {
    return this.http.get<AttendanceDay>('/api/attendance/day', { params: { date } });
  }

  punchIn() {
    return this.http.post<{ ok: boolean }>('/api/attendance/punch-in', {});
  }

  punchOut() {
    return this.http.post<{ ok: boolean }>('/api/attendance/punch-out', {});
  }

  markNotification(id: string, read: boolean) {
    return this.http.post<{ ok: boolean }>(`/api/notifications/${id}/read`, { read }).pipe(
      tap(() => this.unread.update((count) => (read ? Math.max(count - 1, 0) : count + 1))),
    );
  }

  markNotifications(ids: string[], read: boolean) {
    return this.http.post<{ ok: boolean }>('/api/notifications/read', { ids, read });
  }

  savePunches(date: string, punchIn: string, punchOut: string) {
    return this.http.post<AttendanceDay>('/api/attendance/punches', { date, punchIn, punchOut });
  }

  submitWfh(form: FormData) {
    return this.http.post<{ ok: boolean; status: string; message: string }>('/api/wfh-requests', form);
  }

  submitCorrection(form: FormData) {
    return this.http.post<{ ok: boolean; status: string; message: string }>('/api/attendance-corrections', form);
  }

  listDocuments() {
    return this.http.get<{ documents: EmployeeDocument[] }>('/api/documents');
  }

  getDocument(documentId: number) {
    return this.http.get<EmployeeDocument>(`/api/documents/${documentId}`);
  }

  listDocumentCategories() {
    return this.http.get<{ categories: DocumentCategory[] }>('/api/document-categories');
  }

  submitDocument(form: FormData) {
    return this.http.post<DocumentSubmitResponse>('/api/documents', form);
  }

  downloadDocument(documentId: number) {
    return this.http.get(`/api/documents/${documentId}/file`, { responseType: 'blob' });
  }

  getHandbook() {
    return this.http.get<{ handbook: Handbook }>('/api/handbook');
  }

  downloadHandbook() {
    return this.http.get('/api/handbook/file', { responseType: 'blob' });
  }
}
