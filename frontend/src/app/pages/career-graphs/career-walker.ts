import { Component, computed, inject, input, signal } from '@angular/core';
import { AuthService } from '../../services/auth.service';
import { PhotoService } from '../../services/photo.service';

export interface WalkerSettings {
  color: string;
  size: number;
  zoom: number;
  x: number;
  y: number;
}

const DEFAULTS: WalkerSettings = { color: '#f4f4f2', size: 1, zoom: 1, x: 0, y: 0 };

export function createWalkerSettings() {
  const auth = inject(AuthService);
  const key = `everlume.walker.${auth.employee()?.id ?? 'me'}`;
  let stored: Partial<WalkerSettings> = {};
  try {
    stored = JSON.parse(localStorage.getItem(key) || '{}') ?? {};
  } catch {
    stored = {};
  }
  const settings = signal<WalkerSettings>({ ...DEFAULTS, ...stored });
  const save = (next: WalkerSettings) => {
    settings.set(next);
    localStorage.setItem(key, JSON.stringify(next));
  };
  return {
    settings,
    update: (patch: Partial<WalkerSettings>) => save({ ...settings(), ...patch }),
    reset: () => save({ ...DEFAULTS }),
  };
}

function randomPose(): 'walk' | 'laptop' {
  return Math.random() < 0.5 ? 'walk' : 'laptop';
}

@Component({
  selector: 'app-career-walker',
  host: {
    '(document:click)': 'onDocumentClick($event)',
    '[class.sitting]': "pose() === 'laptop'",
  },
  template: `
    <span class="track" [class.sitting]="pose() === 'laptop'" [style.--walker]="look().color" [style.--scale]="look().size" aria-hidden="true">
      <span class="walker">
        <span class="body">
          <span class="arm back"></span>
          <span class="leg back"></span>
          <span class="leg front"></span>
          <span class="torso"></span>
          @if (pose() === 'laptop') {
            <span class="laptop">
              <span class="screen"></span>
              <span class="base"></span>
            </span>
          }
          <span class="arm front"></span>
        </span>
        <span class="head">
          @if (photos.src(); as photo) {
            <img [src]="photo" alt="" [style.transform]="faceTransform()" />
          } @else {
            <span class="initials">{{ initials() }}</span>
          }
        </span>
      </span>
    </span>
  `,
  styleUrl: './career-walker.scss',
})
export class CareerWalker {
  readonly photos = inject(PhotoService);
  private readonly auth = inject(AuthService);
  readonly look = input.required<WalkerSettings>();
  readonly pose = signal(randomPose());

  onDocumentClick(event: MouseEvent) {
    const link = (event.target as Element | null)?.closest?.('a');
    if (link?.getAttribute('href')?.endsWith('/career-graphs')) {
      this.pose.set(randomPose());
    }
  }
  readonly initials = computed(() => this.auth.employee()?.initials ?? '');
  readonly faceTransform = computed(() => {
    const { zoom, x, y } = this.look();
    return `translate(${x}%, ${y}%) scale(${zoom})`;
  });
}
