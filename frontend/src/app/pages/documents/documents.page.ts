import { ChangeDetectorRef, Component, OnDestroy, OnInit, inject, signal } from '@angular/core';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  DocumentCategory,
  EmployeeDocument,
  Handbook,
  HandbookChapter,
} from '../../models';
import { EmployeeService } from '../../services/employee.service';
import { HrDocumentsService, Policy } from '../../services/hr-documents.service';

@Component({
  selector: 'app-documents-page',
  imports: [FormsModule, RouterLink],
  templateUrl: './documents.page.html',
  styleUrl: './documents.page.scss',
})
export class DocumentsPage implements OnInit, OnDestroy {
  private readonly employees = inject(EmployeeService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly changes = inject(ChangeDetectorRef);
  private readonly sanitizer = inject(DomSanitizer);
  private handbookObjectUrl: string | null = null;
  private readonly policyApi = inject(HrDocumentsService);
  readonly base = '/documents';
  readonly otherPolicies = signal<Policy[]>([]);
  readonly olderOpen = signal<string | null>(null);
  readonly needsUpload = (status: string) => status === 'Rejected' || status === 'Resubmission requested';

  readonly view = signal<'list' | 'upload' | 'policies' | 'sent'>('list');
  readonly documents = signal<EmployeeDocument[]>([]);
  readonly categories = signal<DocumentCategory[]>([]);
  readonly selected = signal<EmployeeDocument | null>(null);
  readonly statusDocument = signal<EmployeeDocument | null>(null);
  readonly handbook = signal<Handbook | null>(null);
  readonly selectedChapter = signal<HandbookChapter | null>(null);
  readonly submitted = signal<EmployeeDocument | null>(null);
  readonly nextStep = signal('');
  readonly error = signal('');
  readonly loading = signal(false);
  readonly handbookUrl = signal<SafeResourceUrl | null>(null);

  categoryKey = '';
  documentName = '';
  description = '';
  selectedFile: File | null = null;
  resubmitDocumentId: number | null = null;

  ngOnInit() {
    this.employees.listDocumentCategories().subscribe({
      next: (response) => this.categories.set(response.categories),
    });
    this.route.url.subscribe(() => this.openCurrentView());
    this.route.queryParamMap.subscribe((params) => {
      const resubmit = Number(params.get('resubmit') || '');
      this.resubmitDocumentId = Number.isFinite(resubmit) && resubmit > 0 ? resubmit : null;
      if (this.view() === 'upload' && this.resubmitDocumentId) {
        this.prefillResubmit(this.resubmitDocumentId);
      }
    });
  }

  openCurrentView() {
    const path = this.router.url.split('?')[0];
    this.error.set('');
    this.statusDocument.set(null);
    if (path.endsWith('/upload')) {
      this.view.set('upload');
      this.submitted.set(null);
      const resubmit = Number(this.route.snapshot.queryParamMap.get('resubmit') || '');
      this.resubmitDocumentId = Number.isFinite(resubmit) && resubmit > 0 ? resubmit : null;
      if (this.resubmitDocumentId) {
        this.prefillResubmit(this.resubmitDocumentId);
      } else {
        this.resetForm();
      }
      return;
    }
    if (path.endsWith('/policies')) {
      this.view.set('policies');
      this.loadHandbook();
      this.loadPolicies();
      return;
    }
    this.view.set('list');
    this.loadDocuments();
  }

  loadDocuments() {
    this.loading.set(true);
    this.employees.listDocuments().subscribe({
      next: (response) => {
        this.documents.set(response.documents);
        this.loading.set(false);
      },
      error: (err) => {
        this.loading.set(false);
        this.error.set(err?.error?.error || 'Unable to load documents.');
      },
    });
  }

  selectDocument(item: EmployeeDocument) {
    this.selected.set(item);
  }

  onAction(item: EmployeeDocument, event: Event) {
    event.stopPropagation();
    this.selected.set(item);
    if (this.needsUpload(item.status)) {
      this.startResubmit(item);
      return;
    }
    if (item.status === 'Pending verification') {
      this.openStatus(item);
      return;
    }
    this.openFile(item);
  }

  openStatus(item: EmployeeDocument) {
    this.employees.getDocument(item.id).subscribe({
      next: (document) => this.statusDocument.set(document),
      error: (err) => this.error.set(err?.error?.error || 'Unable to open document status.'),
    });
  }

  closeStatus() {
    this.statusDocument.set(null);
  }

  startResubmit(item: EmployeeDocument) {
    void this.router.navigate([`${this.base}/upload`], { queryParams: { resubmit: item.id } });
  }

  openFile(item: EmployeeDocument) {
    this.employees.downloadDocument(item.id).subscribe({
      next: (blob) => this.openBlob(blob, item.documentName, false),
      error: () => this.error.set('Unable to open this document.'),
    });
  }

  downloadFile(item: EmployeeDocument) {
    this.employees.downloadDocument(item.id).subscribe({
      next: (blob) => this.openBlob(blob, item.documentName, true),
      error: () => this.error.set('Unable to download this document.'),
    });
  }

  onFileSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    this.selectedFile = input.files?.[0] ?? null;
  }

  fileLabel() {
    if (!this.selectedFile) {
      return 'No file chosen';
    }
    return `${this.selectedFile.name} · ${this.formatSize(this.selectedFile.size)}`;
  }

  submit() {
    this.error.set('');
    if (!this.categoryKey) {
      this.error.set('Choose a document category.');
      return;
    }
    if (!this.documentName.trim()) {
      this.error.set('Enter a document name.');
      return;
    }
    if (!this.description.trim()) {
      this.error.set('Enter a description or reason.');
      return;
    }
    if (!this.selectedFile) {
      this.error.set('Choose a PDF file.');
      return;
    }
    const form = new FormData();
    form.append('categoryKey', this.categoryKey);
    form.append('documentName', this.documentName.trim());
    form.append('description', this.description.trim());
    form.append('file', this.selectedFile);
    if (this.resubmitDocumentId) {
      form.append('resubmitDocumentId', String(this.resubmitDocumentId));
    }
    this.loading.set(true);
    this.employees.submitDocument(form).subscribe({
      next: (response) => {
        this.loading.set(false);
        this.submitted.set(response.document);
        this.nextStep.set(response.nextStep);
        this.view.set('sent');
        this.resetForm();
      },
      error: (err) => {
        this.loading.set(false);
        this.error.set(err?.error?.error || 'Unable to send the document request.');
      },
    });
  }

  cancelUpload() {
    this.resetForm();
    void this.router.navigateByUrl(this.base);
  }

  uploadAnother() {
    this.submitted.set(null);
    this.resetForm();
    void this.router.navigateByUrl(`${this.base}/upload`);
    this.view.set('upload');
  }

  loadPolicies() {
    this.policyApi.myPolicies().subscribe((response) => this.otherPolicies.set(response.policies));
  }

  openPolicy(policy: Policy) {
    this.policyApi.myPolicyFile(policy.id).subscribe({
      next: (blob) => this.openBlob(blob, `${policy.title}.pdf`, false),
      error: () => this.error.set('Unable to open this policy.'),
    });
  }

  toggleOlder(title: string) {
    this.olderOpen.set(this.olderOpen() === title ? null : title);
  }

  loadHandbook() {
    this.employees.getHandbook().subscribe({
      next: (response) => {
        this.handbook.set(response.handbook);
        this.selectedChapter.set(response.handbook.chapters[1] || response.handbook.chapters[0] || null);
      },
      error: (err) => this.error.set(err?.error?.error || 'Unable to load the handbook.'),
    });
  }

  ngOnDestroy() {
    this.clearHandbookUrl();
  }

  openHandbook() {
    this.employees.downloadHandbook().subscribe({
      next: (blob) => {
        this.clearHandbookUrl();
        this.handbookObjectUrl = URL.createObjectURL(blob);
        this.handbookUrl.set(this.sanitizer.bypassSecurityTrustResourceUrl(this.handbookObjectUrl));
      },
      error: () => this.error.set('Unable to open the handbook.'),
    });
  }

  closeHandbook() {
    this.clearHandbookUrl();
  }

  private clearHandbookUrl() {
    if (this.handbookObjectUrl) {
      URL.revokeObjectURL(this.handbookObjectUrl);
      this.handbookObjectUrl = null;
    }
    this.handbookUrl.set(null);
  }

  downloadHandbook() {
    this.employees.downloadHandbook().subscribe({
      next: (blob) => this.openBlob(blob, 'Everlume_Employee_Policy_Handbook.pdf', true),
      error: () => this.error.set('Unable to download the handbook.'),
    });
  }

  selectChapter(chapter: HandbookChapter) {
    this.selectedChapter.set(chapter);
  }

  chapterLines(chapter: HandbookChapter | null) {
    return (chapter?.body || '').split('\n').filter((line) => line.trim());
  }

  private prefillResubmit(documentId: number) {
    this.employees.getDocument(documentId).subscribe({
      next: (document) => {
        this.categoryKey = document.categoryKey;
        this.documentName = document.documentName;
        this.description = document.description || '';
        this.changes.detectChanges();
      },
      error: (err) => this.error.set(err?.error?.error || 'Unable to load the rejected document.'),
    });
  }

  private resetForm() {
    this.categoryKey = '';
    this.documentName = '';
    this.description = '';
    this.selectedFile = null;
    this.resubmitDocumentId = null;
  }

  private openBlob(blob: Blob, filename: string, download: boolean) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    if (download) {
      link.download = filename;
    } else {
      link.target = '_blank';
      link.rel = 'noopener';
    }
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  private formatSize(bytes: number) {
    if (bytes < 1024) {
      return `${bytes} B`;
    }
    if (bytes < 1024 * 1024) {
      return `${(bytes / 1024).toFixed(1)} KB`;
    }
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
}
