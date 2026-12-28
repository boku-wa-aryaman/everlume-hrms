import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../services/auth.service';

@Component({
  selector: 'app-login-page',
  imports: [FormsModule, RouterLink],
  templateUrl: './login.page.html',
  styleUrl: './login.page.scss',
})
export class LoginPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  email = 'aditi.sharma@everlume.example';
  password = '';
  readonly showPassword = signal(false);
  readonly error = signal('');
  readonly loading = signal(false);
  readonly supportOpen = signal(false);

  submit() {
    this.error.set('');
    this.loading.set(true);
    this.auth.login(this.email.trim(), this.password).subscribe({
      next: () => {
        this.loading.set(false);
        void this.router.navigateByUrl(this.auth.homePath());
      },
      error: (err) => {
        this.loading.set(false);
        this.error.set(err?.error?.error || 'Unable to sign in. Check that the backend and MySQL are running.');
      },
    });
  }

  togglePassword() {
    this.showPassword.update((value) => !value);
  }
}
