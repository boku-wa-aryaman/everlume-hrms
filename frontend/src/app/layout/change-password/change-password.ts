import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../../services/auth.service';

@Component({
  selector: 'app-change-password',
  imports: [FormsModule],
  template: `
    @if (auth.employee()?.mustChangePassword) {
      <div class="backdrop">
        <section class="dialog" role="dialog" aria-modal="true" aria-labelledby="passwordTitle">
          <h2 id="passwordTitle">Change your password</h2>
          <p>You signed in with a temporary password. Choose a new one to continue.</p>
          @if (error()) {
            <p class="alert">{{ error() }}</p>
          }
          <label>
            Current password
            <input type="password" name="current" [(ngModel)]="current" autocomplete="current-password" />
          </label>
          <label>
            New password
            <input type="password" name="next" [(ngModel)]="next" autocomplete="new-password" />
          </label>
          <label>
            Confirm new password
            <input type="password" name="confirm" [(ngModel)]="confirm" autocomplete="new-password" />
          </label>
          <button type="button" class="btn btn-primary" [disabled]="saving()" (click)="save()">
            {{ saving() ? 'Saving…' : 'Save password' }}
          </button>
        </section>
      </div>
    }
  `,
  styles: `
    .backdrop {
      position: fixed;
      inset: 0;
      z-index: 40;
      display: grid;
      place-items: center;
      background: rgb(15 32 51 / 55%);
      padding: 24px;
    }
    .dialog {
      width: min(420px, 100%);
      background: var(--card);
      border-radius: 14px;
      padding: 22px;
      display: grid;
      gap: 12px;
      box-shadow: var(--shadow);
    }
    h2, p { margin: 0; }
    p { color: var(--muted); }
    label {
      display: grid;
      gap: 6px;
      font-size: 13px;
      color: var(--muted);
    }
    input {
      border: 1px solid var(--line);
      border-radius: 8px;
      padding: 10px 12px;
      color: var(--text);
    }
    .alert { color: #b42318; }
  `,
})
export class ChangePasswordDialog {
  readonly auth = inject(AuthService);
  readonly error = signal('');
  readonly saving = signal(false);
  current = '';
  next = '';
  confirm = '';

  save() {
    this.error.set('');
    if (this.next.length < 8) {
      this.error.set('The new password must be at least 8 characters.');
      return;
    }
    if (this.next !== this.confirm) {
      this.error.set('The new password and confirmation do not match.');
      return;
    }
    this.saving.set(true);
    this.auth.changePassword(this.current, this.next).subscribe({
      next: () => {
        this.saving.set(false);
        this.auth.markPasswordChanged();
      },
      error: (err) => {
        this.saving.set(false);
        this.error.set(err?.error?.error || 'Unable to change the password.');
      },
    });
  }
}
