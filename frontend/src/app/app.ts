import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { ChangePasswordDialog } from './layout/change-password/change-password';
import { AuthService } from './services/auth.service';
import { ThemeService } from './services/theme.service';

@Component({
  imports: [RouterOutlet, ChangePasswordDialog],
  selector: 'app-root',
  styleUrl: './app.scss',
  templateUrl: './app.html',
})
export class App {
  private readonly auth = inject(AuthService);
  private readonly theme = inject(ThemeService);

  constructor() {
    this.theme.dark();
    if (this.auth.token()) {
      this.auth.refreshProfile().subscribe({ error: () => undefined });
    }
  }
}
