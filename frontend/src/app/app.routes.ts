import { Routes } from '@angular/router';
import { authGuard, guestGuard, hrGuard, managerGuard } from './guards/auth.guard';
import { LoginPage } from './pages/login/login.page';
import { ForgotPasswordPage } from './pages/forgot-password/forgot-password.page';
import { EmployeeShell } from './layout/employee-shell/employee-shell';
import { DashboardPage } from './pages/dashboard/dashboard.page';
import { ProfilePage } from './pages/profile/profile.page';
import { ProfileUpdatePage } from './pages/profile-update/profile-update.page';
import { LeavePage } from './pages/leave/leave.page';
import { NotificationsPage } from './pages/notifications/notifications.page';
import { CareerGraphsPage } from './pages/career-graphs/career-graphs.page';
import { AttendancePage } from './pages/attendance/attendance.page';
import { WfhPage } from './pages/wfh/wfh.page';
import { AttendanceCorrectionPage } from './pages/attendance-correction/attendance-correction.page';
import { DocumentsPage } from './pages/documents/documents.page';
import { ApprovalsPage } from './pages/approvals/approvals.page';
import { HrCorrectionsPage } from './pages/hr/hr-corrections.page';
import { AttendanceQueriesPage } from './pages/attendance-queries/attendance-queries.page';
import { HrAttendancePage } from './pages/hr/hr-attendance.page';
import { HrShortfallPage } from './pages/hr/hr-shortfall.page';
import { HrDocumentsPage } from './pages/hr/hr-documents.page';
import { HrPoliciesPage } from './pages/hr/hr-policies.page';
import { HrShell } from './layout/hr-shell/hr-shell';
import { HrDashboardPage } from './pages/hr/hr-dashboard.page';
import { HrEmployeePage } from './pages/hr/hr-employee.page';
import { HrDirectoryPage } from './pages/hr/hr-directory.page';
import { HrEmployeeFormPage } from './pages/hr/hr-employee-form.page';
import { HrRequestsPage } from './pages/hr/hr-requests.page';
import { HrProjectsPage } from './pages/hr/hr-projects.page';
import { ProjectsPage } from './pages/projects/projects.page';

export const routes: Routes = [
  {
    path: 'hr',
    component: HrShell,
    canActivate: [hrGuard],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
      { path: 'dashboard', component: HrDashboardPage },
      { path: 'profile-requests', component: HrRequestsPage },
      { path: 'projects', component: HrProjectsPage },
      { path: 'employees', component: HrDirectoryPage },
      { path: 'employees/new', component: HrEmployeeFormPage },
      { path: 'employees/:id', component: HrEmployeePage },
      { path: 'employees/:id/edit', component: HrEmployeeFormPage },
      { path: 'my-attendance', redirectTo: '/attendance' },
      { path: 'my-attendance/work-from-home', redirectTo: '/attendance/work-from-home' },
      { path: 'my-attendance/correction', redirectTo: '/attendance/correction' },
      { path: 'my-attendance/queries', redirectTo: '/attendance/queries' },
      { path: 'attendance', component: HrAttendancePage },
      { path: 'attendance/corrections', component: HrCorrectionsPage },
      { path: 'attendance/shortfall', component: HrShortfallPage },
      { path: 'attendance/queries', redirectTo: 'attendance/shortfall' },
      { path: 'corrections', redirectTo: 'attendance/corrections' },
      { path: 'attendance-shortfall', redirectTo: 'attendance/shortfall' },
      { path: 'documents', component: HrDocumentsPage },
      { path: 'documents/employees', redirectTo: 'documents' },
      { path: 'documents/policies', component: HrPoliciesPage },
      { path: 'career-graphs', redirectTo: '/career-graphs' },
      { path: 'documents/mine', redirectTo: '/documents' },
      { path: 'documents/mine/upload', redirectTo: '/documents/upload' },
      { path: 'documents/mine/policies', redirectTo: '/documents/policies' },
      { path: 'notifications', component: NotificationsPage, data: { portal: 'hr' } },
    ],
  },
  { path: '', pathMatch: 'full', redirectTo: 'login' },
  { path: 'login', component: LoginPage, canActivate: [guestGuard] },
  { path: 'forgot-password', component: ForgotPasswordPage },
  {
    path: '',
    component: EmployeeShell,
    canActivate: [authGuard],
    children: [
      { path: 'dashboard', component: DashboardPage },
      { path: 'profile', component: ProfilePage },
      { path: 'dashboard/request-update', component: ProfileUpdatePage },
      { path: 'attendance', component: AttendancePage },
      { path: 'attendance/work-from-home', component: WfhPage },
      { path: 'attendance/correction', component: AttendanceCorrectionPage },
      { path: 'attendance/queries', component: AttendanceQueriesPage },
      { path: 'leave', component: LeavePage },
      { path: 'approvals', component: ApprovalsPage, canActivate: [managerGuard] },
      { path: 'documents', component: DocumentsPage },
      { path: 'documents/upload', component: DocumentsPage },
      { path: 'documents/policies', component: DocumentsPage },
      { path: 'notifications', component: NotificationsPage },
      { path: 'career-graphs', component: CareerGraphsPage },
      { path: 'projects', component: ProjectsPage },
    ],
  },
  { path: '**', redirectTo: 'login' },
];
