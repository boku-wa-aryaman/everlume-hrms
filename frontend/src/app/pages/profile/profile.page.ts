import { DatePipe } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { Profile360 } from '../../models';
import { EmployeeService } from '../../services/employee.service';
import { ProfileInformation } from './profile-information';

@Component({
  selector: 'app-profile-page',
  imports: [DatePipe, ProfileInformation],
  templateUrl: './profile.page.html',
  styleUrl: './profile.page.scss',
})
export class ProfilePage implements OnInit {
  private readonly employees = inject(EmployeeService);
  readonly profile = signal<Profile360 | null>(null);
  readonly error = signal('');

  ngOnInit() {
    this.employees.getProfile360().subscribe({
      next: (data) => this.profile.set(data),
      error: (err) => this.error.set(err?.error?.error || 'Unable to load your profile.'),
    });
  }
}
