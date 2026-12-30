import { Component, ElementRef, HostListener, computed, effect, inject, input, signal, viewChild } from '@angular/core';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { EMPLOYEE_STEPS, HR_STEPS } from '../../models';
import { AuthService } from '../../services/auth.service';
import { EmployeeService } from '../../services/employee.service';
import { PhotoService } from '../../services/photo.service';
import { ThemeService } from '../../services/theme.service';
import { PhotoCrop } from '../photo-crop/photo-crop';

interface CommandItem {
  path: string;
  label: string;
}

@Component({
  selector: 'app-portal-header',
  imports: [RouterLink, RouterLinkActive, PhotoCrop],
  templateUrl: './portal-header.html',
  styleUrl: './portal-header.scss',
})
export class PortalHeader {
  readonly portal = input.required<'employee' | 'hr'>();
  readonly auth = inject(AuthService);
  readonly photos = inject(PhotoService);
  readonly theme = inject(ThemeService);
  private readonly employees = inject(EmployeeService);
  private readonly router = inject(Router);
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly searchBox = viewChild<ElementRef<HTMLInputElement>>('searchBox');
  private readonly photoInput = viewChild<ElementRef<HTMLInputElement>>('photoInput');

  readonly unread = this.employees.unread;
  readonly searchOpen = signal(false);
  readonly query = signal('');
  readonly photoBusy = signal(false);

  constructor() {
    effect(() => {
      this.employees.listNotifications(this.portal()).subscribe({ error: () => undefined });
    });
  }

  readonly home = computed(() => (this.portal() === 'hr' ? '/hr/dashboard' : '/dashboard'));
  readonly notificationsPath = computed(() => (this.portal() === 'hr' ? '/hr/notifications' : '/notifications'));
  readonly profilePath = computed(() => {
    if (this.portal() === 'hr') {
      const id = this.auth.employee()?.id;
      return id ? `/hr/employees/${id}` : '/hr/dashboard';
    }
    return '/profile';
  });
  readonly portalLabel = computed(() => {
    if (this.portal() === 'hr') {
      return 'HRMS / HR ADMIN';
    }
    const role = this.auth.employee()?.role;
    return role === 'ceo' ? 'HRMS / CEO' : role === 'manager' ? 'HRMS / MANAGER' : 'HRMS / EMPLOYEE';
  });

  readonly tabs = computed(() => {
    if (this.portal() === 'hr') {
      return [
        { path: '/hr/dashboard', label: 'Dashboard' },
        { path: '/hr/employees', label: 'Employees' },
        { path: '/hr/attendance', label: 'Employee Attendance' },
        { path: '/hr/profile-requests', label: 'Profile Requests' },
        { path: '/hr/projects', label: 'Projects' },
        { path: '/hr/documents', label: 'Documents' },
      ];
    }
    return [
      { path: '/dashboard', label: 'Dashboard' },
      { path: '/attendance', label: 'Attendance' },
      { path: '/leave', label: 'Leave' },
      { path: '/documents', label: 'Documents' },
      { path: '/projects', label: 'Projects' },
      { path: '/career-graphs', label: 'Career Graphs' },
    ];
  });

  readonly commands = computed(() => {
    const items: CommandItem[] =
      this.portal() === 'hr'
        ? [
            ...HR_STEPS.map((step) => ({ path: step.path, label: step.label })),
            { path: '/hr/notifications', label: 'Notifications' },
            { path: '/dashboard', label: 'My employee portal' },
          ]
        : [
            ...EMPLOYEE_STEPS.filter((step) => step.path !== '/leave?tab=approve' || this.auth.canApprove()).map((step) => ({
              path: step.path,
              label: step.label,
            })),
          ];
    if (this.portal() === 'employee' && this.auth.employee()?.hrAccess) {
      items.push({ path: '/hr/dashboard', label: 'HR portal' });
    }
    const seen = new Set<string>();
    return items.filter((item) => {
      if (seen.has(item.path)) {
        return false;
      }
      seen.add(item.path);
      return true;
    });
  });

  readonly matches = computed(() => {
    const text = this.query().trim().toLowerCase();
    const items = this.commands();
    if (!text) {
      return items;
    }
    return items.filter((item) => item.label.toLowerCase().includes(text) || item.path.toLowerCase().includes(text));
  });

  locationLabel() {
    const person = this.auth.employee();
    return [person?.designation, person?.department].filter(Boolean).join(' · ');
  }

  openSearch() {
    this.searchOpen.set(true);
    queueMicrotask(() => this.searchBox()?.nativeElement.focus());
  }

  closeSearch() {
    this.searchOpen.set(false);
    this.query.set('');
  }

  go(path: string) {
    this.closeSearch();
    void this.router.navigateByUrl(path);
  }

  onQuery(event: Event) {
    this.query.set((event.target as HTMLInputElement).value);
  }

  chooseFirst() {
    const first = this.matches()[0];
    if (first) {
      this.go(first.path);
    }
  }

  pickPhoto(event: Event) {
    event.stopPropagation();
    this.photoInput()?.nativeElement.click();
  }

  onPhoto(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) {
      return;
    }
    this.photos.beginCrop(file);
  }

  @HostListener('document:keydown', ['$event'])
  onKey(event: KeyboardEvent) {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      this.openSearch();
    }
    if (event.key === 'Escape') {
      this.closeSearch();
    }
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent) {
    if (!this.host.nativeElement.contains(event.target as Node)) {
      this.closeSearch();
    }
  }
}
