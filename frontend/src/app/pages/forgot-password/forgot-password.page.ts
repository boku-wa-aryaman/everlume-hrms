import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../services/auth.service';

@Component({
  selector: 'app-forgot-password-page',
  imports: [FormsModule, RouterLink],
  templateUrl: './forgot-password.page.html',
  styleUrl: './forgot-password.page.scss',
})
export class ForgotPasswordPage {
  private readonly auth = inject(AuthService);
  email = '';
  readonly message = signal('');
  readonly error = signal('');

  submit() {
    this.error.set('');
    this.message.set('');
    this.auth.forgotPassword(this.email.trim()).subscribe({
      next: (response) => this.message.set(response.message),
      error: (err) => this.error.set(err?.error?.error || 'Unable to start the reset process.'),
    });
  }
}
