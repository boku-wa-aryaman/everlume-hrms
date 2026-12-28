import { Injectable, signal } from '@angular/core';

const THEME_KEY = 'everlume.theme';

@Injectable({ providedIn: 'root' })
export class ThemeService {
  readonly dark = signal(localStorage.getItem(THEME_KEY) === 'dark');

  constructor() {
    this.apply();
  }

  toggle() {
    this.dark.update((value) => !value);
    localStorage.setItem(THEME_KEY, this.dark() ? 'dark' : 'light');
    this.apply();
  }

  private apply() {
    document.documentElement.dataset['theme'] = this.dark() ? 'dark' : 'light';
  }
}
