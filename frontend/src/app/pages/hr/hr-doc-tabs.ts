import { Component } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';

@Component({
  selector: 'app-hr-doc-tabs',
  imports: [RouterLink, RouterLinkActive],
  template: `
    <nav>
      <a routerLink="/hr/documents" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: true }">
        Pending Verification
      </a>
      <a routerLink="/hr/documents/policies" routerLinkActive="active">Policy Documents</a>
      <a routerLink="/hr/documents/mine" routerLinkActive="active">My Documents</a>
    </nav>
  `,
  styles: `
    nav { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 14px; }
    a { border-radius: 999px; padding: 8px 14px; background: var(--card); color: inherit; font-weight: 600; text-decoration: none; }
    a.active { background: var(--teal); color: #fff; }
  `,
})
export class HrDocTabs {}
