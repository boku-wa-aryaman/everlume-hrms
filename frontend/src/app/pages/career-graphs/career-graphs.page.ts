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
import { CareerGraph } from '../../models';
import { EmployeeService } from '../../services/employee.service';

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

  @ViewChild('pathBoard') pathBoard?: ElementRef<HTMLElement>;
  @ViewChild('pathLine') pathLine?: ElementRef<SVGPolylineElement>;
  @ViewChild('pathDots') pathDots?: ElementRef<SVGGElement>;
  @ViewChild('pathArrow') pathArrow?: ElementRef<SVGPolygonElement>;

  private resizeObserver?: ResizeObserver;

  readonly currentGrade = computed(() => this.graph()?.current.grade ?? null);
  readonly currentLevel = computed(() => this.graph()?.current.level ?? this.levelForGrade(this.currentGrade()) ?? 'I');
  readonly selectedLevelMeta = computed(
    () => this.levels.find((level) => level.id === this.selectedLevel()) ?? this.levels[0],
  );
  readonly selectedGrades = computed(
    () => this.graph()?.grades.filter((row) => row.level === this.selectedLevel()) ?? [],
  );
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

  selectLevel(level: string) {
    this.selectedLevel.set(level);
  }

  selectGrade(grade: string) {
    const level = this.levelForGrade(grade);
    if (level) {
      this.selectedLevel.set(level);
    }
  }

  goToNextGrade() {
    const next = this.nextGrade();
    if (next) {
      this.selectGrade(next.grade);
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

  private drawAttempts = 0;

  private scheduleDraw() {
    if (this.drawAttempts > 12) {
      return;
    }
    this.drawAttempts += 1;
    afterNextRender(
      () => {
        this.ensureObserver();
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
