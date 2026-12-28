import { Component, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';

@Component({
  selector: 'app-placeholder-page',
  template: `
    <header class="page-head">
      <h1>{{ title }}</h1>
      <p>{{ note }}</p>
    </header>
  `,
  styles: `
    .page-head h1,
    .page-head p {
      margin: 0;
    }
    .page-head p {
      color: var(--muted);
      margin-top: 8px;
    }
  `,
})
export class PlaceholderPage {
  private readonly route = inject(ActivatedRoute);
  readonly title = this.route.snapshot.data['title'] as string;
  readonly note = this.route.snapshot.data['note'] as string;
}
