import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Profile360 } from '../../models';

@Component({
  selector: 'app-profile-information',
  imports: [DatePipe, DecimalPipe, RouterLink],
  templateUrl: './profile-information.html',
  styleUrl: './profile-information.scss',
})
export class ProfileInformation {
  readonly profile = input.required<Profile360>();
  readonly requestUpdate = input(false);
  readonly sections = [
    'Personal information',
    'Employment information',
    'Education',
    'Previous employment information',
    'Bank details',
    'Projects',
  ];
  readonly section = signal('Personal information');

  show(name: string) {
    this.section.set(name);
  }

  value(text: string | number | null | undefined) {
    return text === null || text === undefined || text === '' ? '—' : text;
  }

  departmentNames(departments: { name: string }[]) {
    return departments.length ? departments.map((item) => item.name).join(', ') : '—';
  }
}
