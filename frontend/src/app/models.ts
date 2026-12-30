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
  skipLineManager: string | null;
  directReports?: { id: number; fullName: string; designation: string; initials: string }[];
  workLocation: string;
  workMode: string | null;
  initials: string;
  hasPhoto: boolean;
  employeeIdLevelLabel: string;
  joiningStatusLabel: string;
}

export interface Profile360 {
  hasPastExperience?: boolean | null;
  previousEmployment?: {
    companyName: string;
    employeeCode?: string | null;
    designation: string;
    department?: string | null;
    employmentType?: string | null;
    joiningDate: string;
    lastWorkingDate: string;
    totalExperience: string;
    lastDrawnCtc: number;
    reasonForLeaving: string;
    employerAddress?: string | null;
  } | null;
  education?: {
    twelfthBoard?: string | null;
    twelfthPercentage?: string | null;
    graduationDegree?: string | null;
    graduationCollege?: string | null;
    graduationScore?: string | null;
    pgDegree?: string | null;
    pgCollege?: string | null;
    pgScore?: string | null;
  } | null;
  bankDetails?: {
    accountHolder?: string | null;
    bankName?: string | null;
    accountNumber?: string | null;
    ifscCode?: string | null;
    branchName?: string | null;
    accountType?: string | null;
  } | null;
  employee: {
    id: number;
    employeeCode: string;
    fullName: string;
    firstName?: string | null;
    middleName?: string | null;
    lastName?: string | null;
    initials: string;
    fatherName: string | null;
    motherName?: string | null;
    language?: string | null;
    gender?: string | null;
    address: string | null;
    officialEmail: string;
    personalEmail: string | null;
    phone: string | null;
    emergencyContact: string | null;
    emergencyContactName?: string | null;
    emergencyContactRelation?: string | null;
    dateOfBirth: string | null;
    birthCountry?: string | null;
    birthState?: string | null;
    birthCity?: string | null;
    bloodGroup?: string | null;
    reservationCategory?: string | null;
    maritalStatus?: string | null;
    religion?: string | null;
    nationality?: string | null;
    jobRole?: string | null;
    nextAnnualAppraisal?: string | null;
    nextFeedbackAppraisal?: string | null;
    totalExpYears?: string | number | null;
    relevantExpYears?: string | number | null;
    publicUrlAccess?: string | null;
    pfAccount?: string | null;
    panNumber?: string | null;
    uanNumber?: string | null;
    level: string | null;
    grade: string | null;
    designation: string | null;
    department: string | null;
    manager: string | null;
    managerName: string | null;
    managerName2: string | null;
    skipLineManager: string | null;
    hrContact: string | null;
    location: string | null;
    workMode: string | null;
    shift: string | null;
    employmentType: string | null;
    probationMonths: number | null;
    joiningDate: string | null;
    status: string;
  };
  projects: ProjectSummary[];
}

export interface ProjectSummary {
  id: number;
  name: string;
  description: string | null;
  startDate: string;
  endDate: string | null;
  status: 'ongoing' | 'past';
  departments: { id: number; name: string }[];
  employees: { id: number; fullName: string; employeeCode: string; department: string | null }[];
  projectManager: { id: number; fullName: string; employeeCode: string } | null;
  projectRole?: string | null;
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
  changes?: { label: string; before: string; after: string }[];
  previous?: { title: string; body: string; createdAt: string };
  details?: { label: string; value: string }[];
  reviewLink?: { path: string; queryParams: Record<string, string | number> };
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

export const HR_STEPS = [
  { path: '/hr/dashboard', label: 'B1 · HR Dashboard' },
  { path: '/hr/profile-requests', label: 'B5.2 · Profile requests' },
  { path: '/hr/employees/new', label: 'B7 · Create Employee' },
  { path: '/hr/employees', label: 'Employees' },
  { path: '/hr/attendance', label: 'Employee Attendance' },
  { path: '/hr/attendance/corrections', label: 'Attendance Corrections' },
  { path: '/hr/attendance/shortfall', label: 'B10 · Attendance Shortfall' },
  { path: '/hr/projects', label: 'Projects' },
  { path: '/hr/documents', label: 'B11 · Pending Verification' },
  { path: '/hr/documents/policies', label: 'B11.3 · Policy Documents' },
  { path: '/hr/notifications', label: 'Notifications' },
] as const;

export const EMPLOYEE_STEPS = [
  { path: '/dashboard', label: 'A2.1 · Dashboard' },
  { path: '/profile', label: 'Employee 360° Profile' },
  { path: '/dashboard/request-update', label: 'A2.2 · Request profile update' },
  { path: '/attendance', label: 'Attendance' },
  { path: '/attendance/work-from-home', label: 'Work From Home' },
  { path: '/attendance/correction', label: 'Attendance Correction' },
  { path: '/attendance/queries', label: 'Attendance Queries' },
  { path: '/leave', label: 'Leave' },
  { path: '/leave?tab=approve', label: 'Approve leaves' },
  { path: '/documents', label: 'A8.1 · All Documents' },
  { path: '/documents/upload', label: 'A8.2 · Upload Document' },
  { path: '/documents/policies', label: 'A8.4 · Company Policies' },
  { path: '/notifications', label: 'Notifications' },
  { path: '/projects', label: 'Projects' },
  { path: '/career-graphs', label: 'Career Graphs' },
] as const;
