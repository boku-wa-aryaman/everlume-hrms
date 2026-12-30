import {
  Component,
  ElementRef,
  Injector,
  OnDestroy,
  OnInit,
  ViewChild,
  afterNextRender,
  computed,
  inject,
  signal,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { CareerGraph } from '../../models';
import { EmployeeService } from '../../services/employee.service';
import { PhotoService } from '../../services/photo.service';
import { CareerWalker, WalkerSettings, createWalkerSettings } from './career-walker';

interface CareerLevel {
  id: string;
  label: string;
  title: string;
  range: string;
}

const LEVELS: CareerLevel[] = [
  { id: 'I', label: 'Level I', title: 'Foundation & Professionals', range: 'E-1 – E-4' },
  { id: 'II', label: 'Level II', title: 'Senior Professionals', range: 'E-5 – E-6' },
  { id: 'III', label: 'Level III', title: 'Managers & Architects', range: 'E-7 – E-8' },
  { id: 'IV', label: 'Level IV', title: 'Leadership', range: 'E-9 – E-11' },
];

const GRADE_TITLES: Record<string, string> = {
  'E-1': 'Office Assistant',
  'E-2': 'Engineer Trainee',
  'E-3': 'Associate Engineer',
  'E-4': 'Engineer',
  'E-5': 'Sr. Engineer',
  'E-6': 'Technical Lead',
  'E-7': 'Manager / Architect',
  'E-8': 'Sr. Manager / Principal Architect',
  'E-9': 'General Manager',
  'E-10': 'Vice President',
  'E-11': 'CTO & EVP and above',
};

@Component({
  selector: 'app-career-graphs-page',
  imports: [CareerWalker, NgTemplateOutlet],
  host: {
    '(window:scroll)': 'closeDetails()',
    '(window:resize)': 'onResize()',
    '(document:keydown.escape)': 'closeDetails()',
    '(document:click)': 'onOutsideClick($event)',
  },
  templateUrl: './career-graphs.page.html',
  styleUrl: './career-graphs.page.scss',
})
export class CareerGraphsPage implements OnInit, OnDestroy {
  private readonly employees = inject(EmployeeService);
  private readonly injector = inject(Injector);
  readonly graph = signal<CareerGraph | null>(null);
  readonly error = signal('');
  readonly selectedLevel = signal('I');
  readonly pathReady = signal(false);
  readonly levels = LEVELS;
  readonly photos = inject(PhotoService);
  readonly walker = createWalkerSettings();
  readonly walkerOpen = signal(false);
  readonly walkerColors = ['#f4f4f2', '#ff7a3d', '#3b74ff', '#2fb67c', '#e0457b', '#2b3445'];
  readonly hovered = signal<{ grade: string; level: string; top: number; left: number; width: number } | null>(null);
  readonly walkerGrade = computed(() => {
    const grades = this.graph()?.grades ?? [];
    const current = this.graph()?.current.grade;
    return grades.some((row) => row.grade === current) ? current : grades[0]?.grade;
  });
  readonly walkerRoom = computed(() => Math.round(72 * this.walker.settings().size));
  private readonly chartSpace = signal(0);
  readonly barStep = computed(() => {
    const count = Math.max(1, (this.graph()?.grades.length ?? 11) - 1);
    const room = this.chartSpace() - this.barBase();
    const index = Math.max(0, this.gradeIndex(this.walkerGrade() ?? ''));
    const walkerNeed = this.walkerRoom() + 48;
    const step = Math.min((room - 36) / (count + 0.6), index > 0 ? (room - walkerNeed) / index : Infinity);
    return Math.max(18, Math.floor(index > 0 ? step : (room - Math.max(42, walkerNeed)) / count));
  });
  readonly barBase = computed(() => Math.max(150, Math.min(200, Math.round(this.chartSpace() * 0.28))));
  readonly boardHeadroom = computed(() => {
    const grades = this.graph()?.grades ?? [];
    const index = grades.findIndex((row) => row.grade === this.walkerGrade());
    const below = Math.max(0, grades.length - 1 - index) * this.barStep();
    return Math.max(42, Math.ceil(this.barStep() * 0.6 + 36), this.walkerRoom() + 48 - below);
  });
  readonly facePreview = computed(() => {
    const { zoom, x, y } = this.walker.settings();
    return `translate(${x}%, ${y}%) scale(${zoom})`;
  });
  readonly hoveredLevel = computed(
    () => this.levels.find((level) => level.id === this.hovered()?.level) ?? this.levels[0],
  );
  readonly hoveredGrades = computed(
    () => this.graph()?.grades.filter((row) => row.level === this.hovered()?.level) ?? [],
  );

  @ViewChild('hoverPanel') hoverPanel?: ElementRef<HTMLElement>;
  @ViewChild('pathBoard') pathBoard?: ElementRef<HTMLElement>;
  @ViewChild('pathLine') pathLine?: ElementRef<SVGPolylineElement>;
  @ViewChild('pathDots') pathDots?: ElementRef<SVGGElement>;
  @ViewChild('pathArrow') pathArrow?: ElementRef<SVGPolygonElement>;

  private resizeObserver?: ResizeObserver;

  readonly currentGrade = computed(() => this.graph()?.current.grade ?? null);
  readonly currentLevel = computed(() => this.graph()?.current.level ?? this.levelForGrade(this.currentGrade()) ?? 'I');
  readonly nextGrade = computed(() => {
    const grades = this.graph()?.grades ?? [];
    const index = grades.findIndex((row) => row.grade === this.currentGrade());
    return index >= 0 ? (grades[index + 1] ?? null) : null;
  });
  readonly currentTitle = computed(() => {
    const graph = this.graph();
    return graph?.current.designation || this.gradeTitle(graph?.current.grade) || 'Career path';
  });

  ngOnInit() {
    this.employees.getCareerGraph().subscribe({
      next: (graph) => {
        this.graph.set(graph);
        this.selectedLevel.set(graph.current.level || this.levelForGrade(graph.current.grade) || 'I');
        this.drawAttempts = 0;
        this.scheduleDraw();
      },
      error: (err) => this.error.set(err?.error?.error || 'Unable to load the career chart.'),
    });
  }

  ngOnDestroy() {
    this.resizeObserver?.disconnect();
  }

  readonly pinned = signal(false);

  showHover(row: { grade: string; level: string }, event: Event) {
    const target = event.currentTarget as HTMLElement;
    if (this.pinned()) {
      return;
    }
    if (event.type === 'focus' && !target.matches(':focus-visible')) {
      return;
    }
    if (event instanceof PointerEvent && event.pointerType === 'touch') {
      return;
    }
    this.placeDetails(row, target, event);
  }

  pinDetails(row: { grade: string; level: string }, event: Event) {
    const current = this.hovered();
    if (this.pinned() && current?.grade === row.grade && current.level === row.level) {
      this.closeDetails();
      return;
    }
    this.selectedLevel.set(row.level);
    this.pinned.set(true);
    this.placeDetails(row, event.currentTarget as HTMLElement, event);
  }

  closeDetails() {
    this.pinned.set(false);
    this.hovered.set(null);
  }

  onOutsideClick(event: MouseEvent) {
    const target = event.target as Element | null;
    if (this.pinned() && !target?.closest?.('.step, .level-pills, .hover-details')) {
      this.closeDetails();
    }
  }

  private placeDetails(row: { grade: string; level: string }, target: HTMLElement, event: Event) {
    const bar = target.getBoundingClientRect();
    const card = target.closest('.journey-card')?.getBoundingClientRect() ?? bar;
    const anchor = event instanceof MouseEvent && event.clientY ? event.clientY : bar.top + bar.height / 2;
    const fit = (height: number) => {
      const below = anchor + 24;
      const above = anchor - 24 - height;
      const preferred = below + height <= window.innerHeight - 8 || above < 8 ? below : above;
      return Math.max(8, Math.min(preferred, window.innerHeight - height - 8));
    };
    const top = fit(330);
    const next = { grade: row.grade, level: row.level, top, left: card.left, width: card.width };
    this.hovered.set(next);
    afterNextRender(
      () => {
        const panel = this.hoverPanel?.nativeElement;
        if (!panel || this.hovered() !== next) {
          return;
        }
        const fitted = fit(panel.offsetHeight);
        if (fitted !== next.top) {
          this.hovered.set({ ...next, top: fitted });
        }
      },
      { injector: this.injector },
    );
  }

  hideHover() {
    if (!this.pinned()) {
      this.hovered.set(null);
    }
  }

  setWalker(key: keyof WalkerSettings, event: Event) {
    const value = (event.target as HTMLInputElement).value;
    this.walker.update(key === 'color' ? { color: value } : { [key]: Number(value) });
  }

  onPhoto(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (file) {
      this.photos.beginCrop(file);
    }
  }

  selectLevel(level: string, grade = '') {
    this.selectedLevel.set(level);
    const current = this.hovered();
    if (current) {
      this.hovered.set({ ...current, level, grade });
    }
  }

  goToNextGrade() {
    const next = this.nextGrade();
    if (next) {
      this.selectLevel(next.level, next.grade);
    }
  }

  gradeTitle(grade: string | null | undefined) {
    if (!grade) {
      return '';
    }
    return GRADE_TITLES[grade] || this.graph()?.grades.find((row) => row.grade === grade)?.designations[0] || grade;
  }

  stepTitle(row: { grade: string; designations: string[] }) {
    const current = this.graph()?.current;
    if (current?.grade === row.grade && current.designation) {
      return current.designation;
    }
    return this.gradeTitle(row.grade) || row.designations[0];
  }

  nextGradeLabel() {
    const next = this.nextGrade();
    if (!next) {
      return this.currentGrade() === 'E-11' ? 'Top of the chart' : '—';
    }
    return `${next.grade} (${this.gradeTitle(next.grade)})`;
  }

  levelLabel(level: string | null | undefined) {
    return this.levels.find((item) => item.id === level)?.label ?? (level ? `Level ${level}` : '—');
  }

  levelTitle(level: string | null | undefined) {
    const meta = this.levels.find((item) => item.id === level);
    return meta ? `${meta.label} – ${meta.title}` : this.levelLabel(level);
  }

  careerTrack() {
    const designation = (this.graph()?.current.designation || '').toLowerCase();
    if (/(manager|director|president|cto|head|leader|vp)/.test(designation)) {
      return 'Leadership';
    }
    if (/(engineer|technical|architect|coder|designer|qc|support|analyst|developer|writer)/.test(designation)) {
      return 'Technical';
    }
    return 'Professional';
  }

  iconFor(grade: string) {
    const icons: Record<string, string> = {
      'E-1': 'briefcase',
      'E-2': 'graduate',
      'E-3': 'person',
      'E-4': 'briefcase',
      'E-5': 'gear',
      'E-6': 'cubes',
      'E-7': 'people',
      'E-8': 'building',
      'E-9': 'people',
      'E-10': 'trophy',
      'E-11': 'crown',
    };
    return icons[grade] || 'briefcase';
  }

  levelIcon(level: string) {
    const icons: Record<string, string> = { I: 'people', II: 'gear', III: 'trophy', IV: 'crown' };
    return icons[level] || 'people';
  }

  gradeIndex(grade: string) {
    return this.graph()?.grades.findIndex((row) => row.grade === grade) ?? 0;
  }

  private levelForGrade(grade: string | null | undefined) {
    return this.graph()?.grades.find((row) => row.grade === grade)?.level ?? null;
  }

  onResize() {
    this.closeDetails();
    this.measureChart();
  }

  private measureChart() {
    const board = this.pathBoard?.nativeElement;
    const card = board?.closest<HTMLElement>('.journey-card');
    const panel = board?.parentElement;
    if (!board || !card || !panel) {
      return;
    }
    if (window.innerWidth <= 1080) {
      this.chartSpace.set(0);
      return;
    }
    const top = board.getBoundingClientRect().top + window.scrollY;
    const below = panel.getBoundingClientRect().bottom - board.getBoundingClientRect().bottom;
    const padding = parseFloat(getComputedStyle(card).paddingBottom) || 0;
    const main = card.closest('main');
    const pagePadding = main ? parseFloat(getComputedStyle(main).paddingBottom) || 0 : 0;
    const space = Math.max(0, Math.floor(window.innerHeight - top - below - padding - 10 - pagePadding));
    if (space !== this.chartSpace()) {
      this.chartSpace.set(space);
    }
  }

  private drawAttempts = 0;

  private scheduleDraw() {
    if (this.drawAttempts > 12) {
      return;
    }
    this.drawAttempts += 1;
    afterNextRender(
      () => {
        this.ensureObserver();
        this.measureChart();
        requestAnimationFrame(() => this.drawPath());
      },
      { injector: this.injector },
    );
  }

  private ensureObserver() {
    const board = this.pathBoard?.nativeElement;
    if (!board || this.resizeObserver) {
      return;
    }
    this.resizeObserver = new ResizeObserver(() => this.drawPath());
    this.resizeObserver.observe(board);
  }

  private drawPath() {
    const board = this.pathBoard?.nativeElement;
    const line = this.pathLine?.nativeElement;
    const dots = this.pathDots?.nativeElement;
    const arrow = this.pathArrow?.nativeElement;
    if (!board || !line || !dots || !arrow) {
      this.scheduleDraw();
      return;
    }

    const markers = [...board.querySelectorAll<HTMLElement>('.path-dot')];
    if (markers.length < 2) {
      this.scheduleDraw();
      return;
    }

    const box = board.getBoundingClientRect();
    const points = markers.map((marker) => {
      const rect = marker.getBoundingClientRect();
      return {
        x: rect.left - box.left + rect.width / 2,
        y: rect.top - box.top + rect.height / 2,
      };
    });

    line.setAttribute('points', points.map((point) => `${point.x},${point.y}`).join(' '));
    dots.replaceChildren(
      ...points.map((point, index) => {
        const here = markers[index].classList.contains('here');
        const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        circle.setAttribute('cx', String(point.x));
        circle.setAttribute('cy', String(point.y));
        circle.setAttribute('r', here ? '6' : '5');
        circle.setAttribute('fill', here ? '#ff7a3d' : '#ffffff');
        circle.setAttribute('stroke', here ? '#ffffff' : '#ff7a3d');
        circle.setAttribute('stroke-width', here ? '3' : '2.4');
        return circle;
      }),
    );

    const last = points[points.length - 1];
    const prev = points[points.length - 2];
    const angle = Math.atan2(last.y - prev.y, last.x - prev.x);
    const size = 9;
    const tip = { x: last.x + Math.cos(angle) * 14, y: last.y + Math.sin(angle) * 14 };
    const left = {
      x: tip.x - Math.cos(angle - 0.45) * size,
      y: tip.y - Math.sin(angle - 0.45) * size,
    };
    const right = {
      x: tip.x - Math.cos(angle + 0.45) * size,
      y: tip.y - Math.sin(angle + 0.45) * size,
    };
    arrow.setAttribute('points', `${tip.x},${tip.y} ${left.x},${left.y} ${right.x},${right.y}`);
    this.drawAttempts = 0;
    if (!this.pathReady()) {
      this.pathReady.set(true);
    }
  }
}
