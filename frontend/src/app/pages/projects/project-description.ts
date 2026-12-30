import { Component, ElementRef, effect, input, signal, untracked, viewChild } from '@angular/core';

@Component({
  selector: 'app-project-description',
  template: `
    @if (!text()) {
      —
    } @else if (expanded()) {
      <span class="full">{{ text() }}</span>
      <button type="button" class="more" (click)="expanded.set(false)">View less</button>
    } @else {
      <span class="row">
        <span #clip class="clip">{{ text() }}</span>
        @if (overflows()) {
          <button type="button" class="more" (click)="expanded.set(true)">View more</button>
        }
      </span>
    }
  `,
  styles: `
    :host {
      display: block;
      width: 100%;
      max-width: 320px;
    }
    .row {
      display: flex;
      align-items: baseline;
      gap: 6px;
      width: 100%;
      min-width: 0;
    }
    .clip {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .full {
      display: block;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
    .more {
      flex: none;
      border: 0;
      background: none;
      padding: 0;
      color: var(--teal);
      font: inherit;
      font-weight: 600;
      cursor: pointer;
      white-space: nowrap;
    }
  `,
})
export class ProjectDescription {
  readonly text = input<string | null>(null);
  readonly expanded = signal(false);
  readonly overflows = signal(false);
  private readonly clip = viewChild<ElementRef<HTMLElement>>('clip');

  constructor() {
    effect(() => {
      this.text();
      untracked(() => this.expanded.set(false));
    });
    effect(() => {
      this.text();
      this.expanded();
      this.clip();
      queueMicrotask(() => this.measure());
    });
  }

  private measure() {
    if (this.expanded()) {
      return;
    }
    const el = this.clip()?.nativeElement;
    this.overflows.set(!!el && el.scrollWidth > el.clientWidth + 1);
  }
}
