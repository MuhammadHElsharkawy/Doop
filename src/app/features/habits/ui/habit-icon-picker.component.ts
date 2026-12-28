import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import {
  habitIconGroups,
  habitIcons,
  type HabitIcon,
} from '../../../core/domain/habit-icons';
import { LocalizationService } from '../../../core/localization/localization.service';
import { habitMessages } from '../../../core/localization/habit-messages';
import { DialogMotionDirective } from '../../../shared/ui/overlay-motion.directive';
import { IconComponent } from '../../../shared/ui/icon.component';

type PickerIcon = Exclude<HabitIcon, 'circle'>;
const originals: PickerIcon[] = [
  'leaf',
  'book',
  'stretch',
  'speech',
  'walk',
  'water',
];
const allIcons = [
  ...new Set([...originals, ...habitIcons.filter((id) => id !== 'circle')]),
];
const searchTerms: Record<PickerIcon, string> = {
  walk: 'walk steps مشي خطوات',
  stretch: 'stretch yoga تمدد يوغا',
  run: 'run jog ركض جري',
  bike: 'bike cycle دراجة',
  weights: 'dumbbell gym exercise lifting أوزان رياضة تمرين حديد',
  swim: 'swim pool مسبح',
  pulse: 'cardio exercise workout نبض رياضة',
  sleep: 'bed rest sleeping nap نوم راحة',
  book: 'book read reading books study كتاب قراءة مطالعة',
  study: 'learn study school graduation مذاكرة دراسة تعلم',
  writing: 'pen pencil write كتابة قلم',
  computer: 'coding laptop programming برمجة كمبيوتر',
  language: 'translate english vocabulary لغة انجليزي',
  checklist: 'plan to do tasks تنظيم مهام',
  'deep-work': 'focus timer time productivity مؤقت وقت تركيز',
  ideas: 'idea light bulb brainstorm فكرة مصباح',
  water: 'drink hydrate water ماء مياه ترطيب',
  fruit: 'apple eat healthy تفاح فاكهة',
  vegetables: 'carrot greens خضار جزر',
  meal: 'food lunch eat dinner طعام غداء أكل',
  cooking: 'cook kitchen food طهي مطبخ',
  breakfast: 'eggs فطور بيض',
  coffee: 'caffeine espresso قهوة كافيين',
  milk: 'dairy protein حليب لبن',
  meditation: 'meditate yoga mindfulness calm تأمل يوغا استرخاء',
  prayer: 'pray praying worship دعاء صلاة عبادة',
  mosque: 'islam praying salah صلاة مسجد جماعة',
  faith: 'quran scripture faith قرآن ورد تلاوة مصحف',
  journal: 'journal diary gratitude writing يوميات مذكرات امتنان',
  breath: 'breathe breath air تنفس هواء',
  peace: 'peace calm silence هدوء سلام',
  moon: 'moon evening remembrance ذكر القمر مساء',
  teeth: 'brush floss teeth غسل اسنان فرشاة',
  shower: 'bath wash حمام اغتسال',
  hands: 'wash hygiene نظافة يدين',
  medicine: 'medicine pill vitamins دواء أدوية فيتامينات',
  skin: 'lotion skin sunscreen مرطب بشرة',
  hair: 'haircut comb شعر حلاقة',
  eyes: 'vision eyes screen break بصر عيون',
  'health-check': 'doctor checkup طبيب فحص',
  leaf: 'nature plant green plant نبات طبيعة ورقة',
  music: 'song music instrument عزف موسيقى',
  art: 'art palette paint draw فن رسم تلوين',
  camera: 'camera photo picture كاميرا صور',
  garden: 'plant garden نبات زراعة حديقة',
  cleaning: 'clean tidy home chores منزل ترتيب نظافة',
  games: 'gaming recreation لعب ترفيه',
  craft: 'sewing craft needle خياطة حرفة',
  speech: 'chat talk speak حديث حوار',
  phone: 'call parents telephone اتصال هاتف',
  family: 'parents relatives أسرة أهل والدين',
  friends: 'friend meet أصحاب صديق',
  gift: 'present giving هدايا عطاء',
  kindness: 'charity donate volunteer إحسان صدقة تطوع',
  love: 'heart partner حب قلب',
  letter: 'email mail text بريد رسالة',
  star: 'favorite reward مفضل',
  goal: 'target aim تحقيق',
  flag: 'flag finish علم إنجاز',
  calendar: 'plan date schedule موعد تخطيط',
  clock: 'clock punctual ساعة وقت',
  home: 'house chores بيت منزل',
  savings: 'budget finance money توفير مال',
  travel: 'trip plane رحلة سفر',
};

function normalize(value: string) {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\p{M}ـ]/gu, '')
    .replace(/[ى]/g, 'ي')
    .trim();
}

@Component({
  selector: 'app-habit-icon-picker',
  imports: [DialogMotionDirective, IconComponent],
  templateUrl: './habit-icon-picker.component.html',
  styleUrl: './habit-icon-picker.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HabitIconPickerComponent {
  readonly selected = input.required<HabitIcon>();
  readonly picked = output<PickerIcon>();
  protected readonly locale = inject(LocalizationService);
  protected readonly text = this.locale.habits;
  protected readonly query = signal('');
  protected readonly category = signal('all');
  protected readonly groups = habitIconGroups;
  protected readonly tabStop = computed(
    () =>
      this.results().find((id) => id === this.selected()) ?? this.results()[0],
  );
  protected readonly results = computed(() => {
    const words = normalize(this.query()).split(/\s+/);
    const category = this.category();
    const group = this.groups.find((item) => item.id === category);
    const icons = group?.icons ?? allIcons;
    return icons.filter((id) => {
      const haystack = normalize(
        [habitMessages.en[id], habitMessages.ar[id], id, searchTerms[id]].join(
          ' ',
        ),
      );
      return words.every((word) => haystack.includes(word));
    });
  });
  private readonly injector = inject(Injector);
  private readonly motion = viewChild.required(DialogMotionDirective);
  private readonly grid = viewChild.required<ElementRef<HTMLElement>>('grid');
  private readonly search =
    viewChild.required<ElementRef<HTMLInputElement>>('search');

  open(trigger: HTMLButtonElement): void {
    trigger.focus({ preventScroll: true });
    this.reset();
    this.motion().open();
    this.revealSelection();
  }

  private reset(): void {
    this.query.set('');
    this.category.set('all');
  }

  protected clear(): void {
    this.reset();
    this.search().nativeElement.focus();
    this.revealSelection();
  }

  private revealSelection(): void {
    afterNextRender(
      () => {
        const grid = this.grid().nativeElement;
        grid.scrollTop = 0;
        grid
          .querySelector('button[aria-pressed="true"]')
          ?.scrollIntoView({ block: 'nearest' });
      },
      { injector: this.injector },
    );
  }

  protected navigate(event: KeyboardEvent, index: number): void {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const grid = this.grid().nativeElement;
    const columns =
      getComputedStyle(grid).gridTemplateColumns.split(' ').length;
    const forward = this.locale.language() === 'ar' ? -1 : 1;
    const buttons = grid.querySelectorAll('button');
    let next = index;
    switch (event.key) {
      case 'ArrowLeft':
        next -= forward;
        break;
      case 'ArrowRight':
        next += forward;
        break;
      case 'ArrowUp':
        next -= columns;
        break;
      case 'ArrowDown':
        next += columns;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = buttons.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    buttons[next]?.focus();
  }
}
