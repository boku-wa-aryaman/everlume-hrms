import { HttpClient } from '@angular/common/http';
import { Injectable, effect, inject, signal } from '@angular/core';
import { tap } from 'rxjs';
import { AuthService } from './auth.service';

@Injectable({ providedIn: 'root' })
export class PhotoService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private objectUrl: string | null = null;

  readonly src = signal<string | null>(null);
  readonly error = signal('');
  readonly cropSrc = signal<string | null>(null);
  private cropUrl: string | null = null;

  constructor() {
    effect(() => {
      const employee = this.auth.employee();
      if (!employee?.hasPhoto) {
        this.clear();
        return;
      }
      this.reload();
    });
  }

  beginCrop(file: File) {
    this.error.set('');
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
      this.error.set('Use a JPG, PNG, or WebP photo.');
      return;
    }
    this.cancelCrop();
    this.cropUrl = URL.createObjectURL(file);
    this.cropSrc.set(this.cropUrl);
  }

  cancelCrop() {
    if (this.cropUrl) {
      URL.revokeObjectURL(this.cropUrl);
      this.cropUrl = null;
    }
    this.cropSrc.set(null);
  }

  upload(file: File) {
    const form = new FormData();
    form.append('photo', file);
    this.error.set('');
    return this.http.post<{ ok: boolean; employee: import('../models').Employee }>('/api/employees/me/photo', form).pipe(
      tap({
        next: () => this.auth.refreshProfile().subscribe({ error: () => undefined }),
        error: (err) => this.error.set(err?.error?.error || 'Unable to save the photo.'),
      }),
    );
  }

  reload() {
    this.http.get('/api/employees/me/photo', { responseType: 'blob' }).subscribe({
      next: (blob) => {
        this.clearUrl();
        this.objectUrl = URL.createObjectURL(blob);
        this.src.set(this.objectUrl);
      },
      error: () => this.clear(),
    });
  }

  private clear() {
    this.clearUrl();
    this.src.set(null);
  }

  private clearUrl() {
    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = null;
    }
  }
}
