import { HttpClient } from '@angular/common/http';
import { Injectable, computed, signal } from '@angular/core';
import { Router } from '@angular/router';
import { tap } from 'rxjs';
import { Employee, LoginResponse } from '../models';

const TOKEN_KEY = 'everlume.token';
const EMPLOYEE_KEY = 'everlume.employee';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly tokenSignal = signal<string | null>(localStorage.getItem(TOKEN_KEY));
  private readonly employeeSignal = signal<Employee | null>(this.readEmployee());

  readonly token = this.tokenSignal.asReadonly();
  readonly employee = this.employeeSignal.asReadonly();
  readonly isAuthenticated = computed(() => !!this.tokenSignal());

  homePath() {
    return this.employeeSignal()?.hrAccess ? '/hr/dashboard' : '/dashboard';
  }

  canApprove() {
    return !!this.employeeSignal()?.canApprove;
  }

  markPasswordChanged() {
    const employee = this.employeeSignal();
    if (employee) {
      this.persist(this.tokenSignal()!, { ...employee, mustChangePassword: false });
    }
  }

  changePassword(currentPassword: string, newPassword: string) {
    return this.http.post<{ ok: boolean }>('/api/auth/change-password', { currentPassword, newPassword });
  }

  constructor(
    private readonly http: HttpClient,
    private readonly router: Router,
  ) {}

  login(email: string, password: string) {
    return this.http.post<LoginResponse>('/api/auth/login', { email, password }).pipe(
      tap((response) => this.persist(response.token, response.employee)),
    );
  }

  logout() {
    const token = this.tokenSignal();
    const finish = () => {
      this.clear();
      void this.router.navigateByUrl('/login');
    };
    if (!token) {
      finish();
      return;
    }
    this.http.post('/api/auth/logout', {}).subscribe({
      next: finish,
      error: finish,
    });
  }

  refreshProfile() {
    return this.http.get<{ employee: Employee }>('/api/auth/me').pipe(
      tap((response) => {
        this.employeeSignal.set(response.employee);
        localStorage.setItem(EMPLOYEE_KEY, JSON.stringify(response.employee));
      }),
    );
  }

  forgotPassword(email: string) {
    return this.http.post<{ message: string }>('/api/auth/forgot-password', { email });
  }

  clear() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(EMPLOYEE_KEY);
    this.tokenSignal.set(null);
    this.employeeSignal.set(null);
  }

  private persist(token: string, employee: Employee) {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(EMPLOYEE_KEY, JSON.stringify(employee));
    this.tokenSignal.set(token);
    this.employeeSignal.set(employee);
  }

  private readEmployee(): Employee | null {
    const raw = localStorage.getItem(EMPLOYEE_KEY);
    if (!raw) {
      return null;
    }
    try {
      return JSON.parse(raw) as Employee;
    } catch {
      return null;
    }
  }
}
