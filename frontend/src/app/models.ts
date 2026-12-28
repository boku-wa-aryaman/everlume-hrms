export interface Employee {
  id: number;
  employeeCode: string;
  fullName: string;
  fatherName: string;
  residentialAddress: string;
  officialEmail: string;
  contactNumber: string;
  emergencyContact: string;
  designation: string;
  employeeLevel: string;
  employeeGrade: string | null;
  department: string;
  role: 'employee' | 'hr' | 'manager' | 'ceo';
  hrAccess: boolean;
  canApprove: boolean;
  mustChangePassword: boolean;
  joiningDate: string | null;
  joiningDateLabel: string;
  employmentStatus: string;
  reportingManager: string;
  reportingManagers: string[];
  directReports?: { id: number; fullName: string; designation: string; initials: string }[];
  workLocation: string;
  workMode: string | null;
  initials: string;
  hasPhoto: boolean;
  employeeIdLevelLabel: string;
  joiningStatusLabel: string;
}

export interface CareerGraph {
  grades: { level: string; grade: string; designations: string[] }[];
  current: {
    level: string | null;
    grade: string | null;
    designation: string | null;
    department?: string | null;
  };
}

export interface ProfileFieldMap {
  [key: string]: string;
}

export interface LoginResponse {
  token: string;
  expiresAt: string;
  employee: Employee;
}

export interface ProfileUpdateRequest {
  id: number;
  fieldKey: string;
  referenceCode: string;
  fieldLabel: string;
  currentValue: string;
  requestedValue: string;
  reason: string;
  supportingDocument: string | null;
  status: string;
  hrComment: string | null;
  createdAt: string;
}

export interface AppNotification {
  id: string;
  requestType: string;
  title: string;
  body: string;
  createdAt: string;
  relatedRequestId: number | null;
  relatedRecord: string;
  actionLabel: string;
  read: boolean;
}

export interface NotificationRequestDetail {
  id: number;
  requestType: string;
  title: string;
  body: string;
  relatedRecord: string;
  status: string;
  createdAt: string;
}

export interface LeaveRequest {
  id: number;
  employeeId: number;
  leaveTypeKey: string;
  leaveTypeLabel: string;
  startDate: string;
  endDate: string;
  durationType: string;
  dayCount: number;
  halfDaySession: string | null;
  description: string | null;
  status: string;
  reviewComment: string | null;
  createdAt: string;
}

export interface LeaveType {
  key: string;
  label: string;
}

export interface LeaveBalance {
  label: string;
  accrued: number;
  used: number;
  balance: number;
  monthlyIncrease: number;
  carriedForward: number;
}

export interface LeaveBalances {
  casual: LeaveBalance;
  earned: LeaveBalance;
  year?: number;
}

export interface FloatingHoliday {
  date: string;
  name: string;
  claimed?: boolean;
}

export interface LeaveDraft {
  leaveTypeKey: string;
  leaveTypeLabel: string;
  startDate: string;
  endDate: string;
  durationType: string;
  halfDaySession: string;
  description: string;
  unitsLabel: string;
}

export interface Holiday {
  date: string;
  name: string;
}

export interface AttendanceDay {
  date: string;
  day: number;
  weekday: number;
  status: string;
  punchIn: string | null;
  punchOut: string | null;
  holidayName: string | null;
  leaveName: string | null;
  leaveStatus: string | null;
  wfhStatus: string | null;
  shiftStart: string;
  shiftEnd: string;
  canEditPunches: boolean;
  canPunchIn: boolean;
  canPunchOut: boolean;
  hidePunches: boolean;
}

export interface AttendanceMonth {
  year: number;
  month: number;
  today: string;
  days: AttendanceDay[];
}

export interface DocumentCategory {
  key: string;
  label: string;
}

export interface EmployeeDocument {
  id: number;
  referenceCode: string | null;
  source: string;
  categoryKey: string;
  categoryLabel: string;
  documentName: string;
  description: string | null;
  status: string;
  currentVersion: number;
  hrComment: string | null;
  createdAt: string;
  updatedAt: string;
  actionLabel: string;
  versions?: DocumentVersion[];
}

export interface DocumentVersion {
  versionNumber: number;
  originalFilename: string;
  fileSize: number | null;
  description: string | null;
  createdAt: string;
}

export interface HandbookChapter {
  id: number;
  title: string;
  body: string;
}

export interface Handbook {
  title: string;
  versionLabel: string;
  effectiveDate: string;
  effectiveDateLabel: string;
  chapters: HandbookChapter[];
}

export interface DocumentSubmitResponse {
  ok: boolean;
  message: string;
  nextStep: string;
  document: EmployeeDocument;
}

export const LOGIN_STEP = { path: '/login', label: 'A1 · Employee Login' } as const;

export const HR_STEPS = [
  { path: '/hr/dashboard', label: 'B1 · HR Dashboard' },
  { path: '/hr/profile-requests', label: 'B5.2 · Profile requests' },
  { path: '/hr/employees/new', label: 'B7 · Create Employee' },
  { path: '/hr/employees', label: 'B8 · Update Employee' },
  { path: '/hr/my-attendance', label: 'My Attendance' },
  { path: '/hr/my-attendance/work-from-home', label: 'Work From Home' },
  { path: '/hr/my-attendance/correction', label: 'Attendance Correction' },
  { path: '/hr/my-attendance/queries', label: 'Attendance Queries' },
  { path: '/hr/attendance', label: 'Team Attendance' },
  { path: '/hr/corrections', label: 'Attendance Corrections' },
  { path: '/hr/attendance-shortfall', label: 'B10 · Attendance Shortfall' },
  { path: '/hr/documents', label: 'B11 · Pending Verification' },
  { path: '/hr/documents/policies', label: 'B11.3 · Policy Documents' },
  { path: '/hr/documents/mine', label: 'My Documents' },
  { path: '/hr/documents/mine/upload', label: 'Upload Document' },
  { path: '/hr/documents/mine/policies', label: 'Company Policies' },
] as const;

export const EMPLOYEE_STEPS = [
  { path: '/dashboard', label: 'A2.1 · Dashboard' },
  { path: '/dashboard/request-update', label: 'A2.2 · Request profile update' },
  { path: '/attendance', label: 'Attendance' },
  { path: '/attendance/work-from-home', label: 'Work From Home' },
  { path: '/attendance/correction', label: 'Attendance Correction' },
  { path: '/attendance/queries', label: 'Attendance Queries' },
  { path: '/leave', label: 'Leave' },
  { path: '/approvals', label: 'M2 · Approve requests' },
  { path: '/documents', label: 'A8.1 · All Documents' },
  { path: '/documents/upload', label: 'A8.2 · Upload Document' },
  { path: '/documents/policies', label: 'A8.4 · Company Policies' },
  { path: '/notifications', label: 'Notifications' },
  { path: '/career-graphs', label: 'Career Graphs' },
] as const;
