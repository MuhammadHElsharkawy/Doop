import { injectTaskText } from '../ui/task-messages';
import { Location } from '@angular/common';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  DOCUMENT,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { isLocalDate, type LocalDate } from '../../../core/clock/local-date';
import type { Task } from '../../../core/domain/workspace-records';
import { LocalizationService } from '../../../core/localization/localization.service';
import { IconComponent } from '../../../shared/ui/icon.component';
import type { TaskDraft } from '../../../core/persistence/task-title-drafts';
import {
  TasksService,
  type TaskDetailField,
} from '../application/tasks.service';
import { priorities } from '../domain/task-rules';
import { TaskDetailsEdits } from './task-details-edits';

import {
  sameTaskValue,
  taskValueInput,
} from '../../../core/domain/task-fields';

type TaskAction = 'edit' | 'delete';

type DetailsEditor =
  'title' | 'date' | 'priority' | 'estimate' | 'description' | 'tags';

const detailsMessages = {
  en: {
    feedback: {
      title: {
        saving: 'Saving title…',
        queued: 'Newer title queued.',
        saved: 'Title saved.',
        failed: 'Couldn’t save the title. Your edit is still here.',
        conflict:
          'The title changed elsewhere. Review the current title before editing again.',
        missing: 'This task was removed. Your title can’t be saved.',
        workspace:
          'The workspace changed. This title belongs to the earlier workspace.',
        retry: 'Retry title',
        discard: 'Discard title change',
      },
      date: {
        saving: 'Saving due date…',
        queued: 'Newer due date queued.',
        saved: 'Due date saved.',
        failed: 'Couldn’t save the due date. Your selection is still here.',
        conflict:
          'The due date changed elsewhere. Review the current date before editing again.',
        missing: 'This task was removed. Your selection can’t be saved.',
        workspace:
          'The workspace changed. This selection belongs to the earlier workspace.',
        retry: 'Retry due date',
        discard: 'Discard date change',
      },
      priority: {
        saving: 'Saving priority…',
        queued: 'Newer priority queued.',
        saved: 'Priority saved.',
        failed: 'Couldn’t save the priority. Your selection is still here.',
        conflict:
          'The priority changed elsewhere. Review the current priority before editing again.',
        missing:
          'This task was removed. Your priority selection can’t be saved.',
        workspace:
          'The workspace changed. This priority selection belongs to the earlier workspace.',
        retry: 'Retry priority',
        discard: 'Discard priority change',
      },
      estimate: {
        saving: 'Saving expected focus sessions…',
        queued: 'Newer estimate queued.',
        saved: 'Expected focus sessions saved.',
        failed: 'Couldn’t save the estimate. Your change is still here.',
        conflict:
          'The estimate changed elsewhere. Review the current value before editing again.',
        missing: 'This task was removed. Your estimate can’t be saved.',
        workspace:
          'The workspace changed. This estimate belongs to the earlier workspace.',
        retry: 'Retry estimate',
        discard: 'Discard estimate change',
      },
    },
    detailsHeading: 'Task details',
    backToTasks: 'Back to Tasks',
    backToOverview: 'Back to Overview',
    missingTask: 'This task is unavailable. It may have been deleted.',
    statusLabel: 'Status',
    notSet: 'Not set',
    unavailableValue: 'Unavailable',
    linkedSessions: 'Linked focus sessions',
    focusOnTask: 'Focus on this task',
    editDate: 'Edit due date',
    editTitle: 'Edit task title',
    titlePending: 'Title change pending.',
    propertyDraftHeading: 'Recover draft',
    savedPropertyValue: 'Saved value',
    draftPropertyValue: 'Uncommitted value',
    propertyDraftConflict:
      'The saved value changed since this draft was written. Review both values before applying the draft.',
    propertyDraftKept: 'Draft kept on this device.',
    propertyDraftNotKept:
      'The latest value could not be kept on this device. Keep this page open before retrying.',
    propertyDraftOutcomeUnknown:
      'The save could not be confirmed. Check its status before retrying.',
    checkPropertySave: 'Check save status',
    applyDraft: 'Apply draft',
    draftKept: 'Title draft kept on this device.',
    draftNotKept:
      'The latest title could not be kept on this device. Keep this page open or copy the text before leaving.',
    retryDraft: 'Retry keeping draft',
    draftHeading: 'Recover title draft',
    savedTitle: 'Saved title',
    draftTitle: 'Uncommitted title',
    restoreDraft: 'Restore draft',
    reviewDraft: 'Restore for review',
    discardDraft: 'Discard draft',
    draftConflict:
      'The saved title changed since this draft was written. Review both titles before choosing whether to apply the draft.',
    draftReview:
      'Draft restored for review. Press Enter or choose Apply title to save it.',
    applyTitle: 'Apply title',
    draftUnavailable: 'A stored draft could not be read.',
    draftError:
      'Couldn’t complete title draft recovery. Check the draft and try again.',
    propertyDraftError:
      'Couldn’t complete draft recovery. Check the draft and try again.',
    reloadDrafts: 'Check drafts',
    draftDiscarded: 'Title draft discarded.',
    propertyDraftDiscarded: 'Draft discarded.',
    draftOutcomeUnknown:
      'The title save could not be confirmed. Check its status before retrying.',
    checkTitleSave: 'Check title save status',
    editPriority: 'Edit priority',
    priorityInvalid: 'Choose a valid priority.',
    editEstimate: 'Edit expected focus sessions',
    estimateHint: 'Enter a positive whole number, or leave blank to clear.',
    estimateUnconfirmed: 'Apply or discard this change before leaving.',
    applyEstimate: 'Apply estimate',
    estimateInvalid:
      'Enter a positive whole number up to 9,007,199,254,740,991, or leave blank.',
    clearDate: 'Clear due date',
    selection: 'Your selection',
    waitForDate:
      'A save already in progress may still finish. Unsaved changes may be lost. A kept draft may still be available when you reopen this task.',
    leaveWhileSaving: 'Leave without waiting',
  },
  ar: {
    feedback: {
      title: {
        saving: 'جارٍ حفظ العنوان…',
        queued: 'عنوان أحدث بانتظار الحفظ.',
        saved: 'حُفظ العنوان.',
        failed: 'تعذّر حفظ العنوان. لا يزال تعديلك هنا.',
        conflict:
          'تغيّر العنوان في مكان آخر. راجع العنوان الحالي قبل التعديل مرة أخرى.',
        missing: 'حُذفت هذه المهمة. لا يمكن حفظ عنوانك.',
        workspace:
          'تغيّرت مساحة العمل. ينتمي هذا العنوان إلى مساحة العمل السابقة.',
        retry: 'إعادة محاولة حفظ العنوان',
        discard: 'تجاهل تغيير العنوان',
      },
      date: {
        saving: 'جارٍ حفظ تاريخ الاستحقاق…',
        queued: 'تاريخ استحقاق أحدث بانتظار الحفظ.',
        saved: 'حُفظ تاريخ الاستحقاق.',
        failed: 'تعذّر حفظ تاريخ الاستحقاق. لا يزال اختيارك هنا.',
        conflict:
          'تغيّر تاريخ الاستحقاق في مكان آخر. راجع التاريخ الحالي قبل التعديل مرة أخرى.',
        missing: 'حُذفت هذه المهمة. لا يمكن حفظ اختيارك.',
        workspace: 'تغيّرت مساحة العمل. ينتمي اختيارك إلى مساحة العمل السابقة.',
        retry: 'إعادة محاولة حفظ التاريخ',
        discard: 'تجاهل تغيير التاريخ',
      },
      priority: {
        saving: 'جارٍ حفظ الأولوية…',
        queued: 'أولوية أحدث بانتظار الحفظ.',
        saved: 'حُفظت الأولوية.',
        failed: 'تعذّر حفظ الأولوية. لا يزال اختيارك هنا.',
        conflict:
          'تغيّرت الأولوية في مكان آخر. راجع الأولوية الحالية قبل التعديل مرة أخرى.',
        missing: 'حُذفت هذه المهمة. لا يمكن حفظ الأولوية التي اخترتها.',
        workspace:
          'تغيّرت مساحة العمل. تنتمي الأولوية التي اخترتها إلى مساحة العمل السابقة.',
        retry: 'إعادة محاولة حفظ الأولوية',
        discard: 'تجاهل تغيير الأولوية',
      },
      estimate: {
        saving: 'جارٍ حفظ جلسات التركيز المتوقعة…',
        queued: 'تقدير أحدث بانتظار الحفظ.',
        saved: 'حُفظت جلسات التركيز المتوقعة.',
        failed: 'تعذّر حفظ التقدير. لا يزال تغييرك هنا.',
        conflict:
          'تغيّر التقدير في مكان آخر. راجع القيمة الحالية قبل التعديل مرة أخرى.',
        missing: 'حُذفت هذه المهمة. لا يمكن حفظ تقديرك.',
        workspace:
          'تغيّرت مساحة العمل. ينتمي هذا التقدير إلى مساحة العمل السابقة.',
        retry: 'إعادة محاولة حفظ التقدير',
        discard: 'تجاهل تغيير التقدير',
      },
    },
    editPriority: 'تعديل الأولوية',
    editTitle: 'تعديل عنوان المهمة',
    titlePending: 'تغيير العنوان بانتظار الحفظ.',
    propertyDraftHeading: 'استعادة مسودة',
    savedPropertyValue: 'القيمة المحفوظة',
    draftPropertyValue: 'القيمة غير المحفوظة',
    propertyDraftConflict:
      'تغيّرت القيمة المحفوظة بعد كتابة المسودة. راجع القيمتين قبل تطبيق المسودة.',
    propertyDraftKept: 'حُفظت المسودة على هذا الجهاز.',
    propertyDraftNotKept:
      'تعذّر حفظ المسودة على هذا الجهاز. أبقِ الصفحة مفتوحة لحماية تغييراتك.',
    propertyDraftOutcomeUnknown:
      'تعذّر تأكيد الحفظ. تحقّق من حالته قبل إعادة المحاولة.',
    checkPropertySave: 'التحقّق من حالة الحفظ',
    applyDraft: 'تطبيق المسودة',
    draftKept: 'حُفظت مسودة العنوان على هذا الجهاز.',
    draftNotKept:
      'تعذّر حفظ أحدث عنوان على هذا الجهاز. أبقِ الصفحة مفتوحة أو انسخ النص قبل المغادرة.',
    retryDraft: 'إعادة محاولة حفظ المسودة',
    draftHeading: 'استعادة مسودة العنوان',
    savedTitle: 'العنوان المحفوظ',
    draftTitle: 'العنوان غير المحفوظ',
    restoreDraft: 'استعادة المسودة',
    reviewDraft: 'استعادة للمراجعة',
    discardDraft: 'تجاهل المسودة',
    draftConflict:
      'تغيّر العنوان المحفوظ بعد كتابة هذه المسودة. راجع العنوانين قبل اختيار تطبيق المسودة.',
    draftReview:
      'استُعيدت المسودة للمراجعة. اضغط Enter أو اختر تطبيق العنوان لحفظها.',
    applyTitle: 'تطبيق العنوان',
    draftUnavailable: 'تعذّرت قراءة مسودة مخزّنة.',
    draftError:
      'تعذّرت استعادة مسودة العنوان أو تجاهلها. تحقّق من المسودة وحاول مرة أخرى.',
    propertyDraftError:
      'تعذّر إكمال استعادة المسودة. تحقّق من المسودة وحاول مرة أخرى.',
    reloadDrafts: 'التحقق من المسودات',
    draftDiscarded: 'تم تجاهل مسودة العنوان.',
    propertyDraftDiscarded: 'تم تجاهل المسودة.',
    draftOutcomeUnknown:
      'تعذّر تأكيد حفظ العنوان. تحقّق من حالة الحفظ قبل إعادة المحاولة.',
    checkTitleSave: 'التحقق من حالة حفظ العنوان',
    priorityInvalid: 'اختر أولوية صالحة.',
    editEstimate: 'تعديل جلسات التركيز المتوقعة',
    estimateHint: 'أدخل عددًا صحيحًا موجبًا، أو اترك الحقل فارغًا لإزالة التقدير.',
    estimateUnconfirmed: 'طبّق هذا التغيير أو تجاهله قبل المغادرة.',
    applyEstimate: 'تطبيق التقدير',
    estimateInvalid:
      'أدخل عددًا صحيحًا موجبًا لا يتجاوز ٩٬٠٠٧٬١٩٩٬٢٥٤٬٧٤٠٬٩٩١، أو اترك الحقل فارغًا.',
    detailsHeading: 'تفاصيل المهمة',
    backToTasks: 'العودة إلى المهام',
    backToOverview: 'العودة إلى النظرة العامة',
    missingTask: 'هذه المهمة غير متاحة. ربما حُذفت.',
    statusLabel: 'الحالة',
    notSet: 'غير محدّد',
    unavailableValue: 'غير متاح',
    linkedSessions: 'جلسات التركيز المرتبطة',
    focusOnTask: 'التركيز على هذه المهمة',
    editDate: 'تعديل تاريخ الاستحقاق',
    clearDate: 'إزالة تاريخ الاستحقاق',
    selection: 'اختيارك',
    waitForDate:
      'قد يكتمل الحفظ الجاري. قد تفقد التغييرات غير المحفوظة. قد تظل مسودة العنوان المحفوظة متاحة عند إعادة فتح المهمة.',
    leaveWhileSaving: 'المغادرة دون انتظار',
  },
};

@Component({
  selector: 'app-task-details-content',
  imports: [IconComponent, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './task-details.component.html',
  styleUrl: './task-details.component.css',
})
class TaskDetailsContentComponent {
  readonly taskId = input<string>();
  readonly desktop = input.required<boolean>();
  readonly fromOverview = input(false);
  readonly closed = output<TaskAction | void>();
  readonly detailsEdits = input.required<TaskDetailsEdits>();
  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');
  private readonly titleTrigger =
    viewChild<ElementRef<HTMLButtonElement>>('titleTrigger');
  private readonly titleField =
    viewChild<ElementRef<HTMLInputElement>>('titleField');
  private readonly dateTrigger =
    viewChild<ElementRef<HTMLButtonElement>>('dateTrigger');
  private readonly dateField =
    viewChild<ElementRef<HTMLInputElement>>('dateField');
  private readonly priorityTrigger =
    viewChild<ElementRef<HTMLButtonElement>>('priorityTrigger');
  private readonly priorityField =
    viewChild<ElementRef<HTMLSelectElement>>('priorityField');
  private readonly estimateTrigger =
    viewChild<ElementRef<HTMLButtonElement>>('estimateTrigger');
  private readonly estimateField =
    viewChild<ElementRef<HTMLInputElement>>('estimateField');
  private readonly injector = inject(Injector);
  private readonly locale = inject(LocalizationService);
  protected readonly tasks = inject(TasksService);
  protected get edit(): TaskDetailsEdits {
    return this.detailsEdits();
  }
  protected readonly priorities = priorities;
  protected readonly language = this.locale.language;
  private readonly taskText = injectTaskText();
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly textFields = ['description', 'tags'] as const;
  protected readonly sameTaskValue = sameTaskValue;
  protected readonly taskValueInput = taskValueInput;
  protected readonly text = computed(() => ({
    ...this.taskText(),
    ...detailsMessages[this.locale.language()],
  }));
  protected readonly closeLabel = computed(() => this.locale.text().close);
  protected readonly task = computed(() =>
    this.tasks
      .available()
      .find((task) => task.id === this.taskId() && !task.deletedAt),
  );
  protected readonly actual = computed(() => {
    const task = this.task();
    const counts = this.tasks.sessionCounts();
    return task && counts ? (counts.get(task.id) ?? 0) : null;
  });
  protected readonly numberFormat = computed(
    () => new Intl.NumberFormat(this.locale.language()),
  );
  private readonly dateFormat = computed(
    () =>
      new Intl.DateTimeFormat(this.locale.language(), {
        dateStyle: 'medium',
        timeZone: 'UTC',
        calendar: 'gregory',
      }),
  );

  focusHeading(): void {
    this.heading()?.nativeElement.focus({ preventScroll: true });
  }

  protected toggleField(field: DetailsEditor, task: Task): void {
    if (this.edit[field].opened()) {
      void this.discardField(field);
    } else if (this.edit.openField(this.edit[field].field, task)) {
      this.focusEditor(field);
    }
  }

  protected editorKey(field: TaskDetailField): DetailsEditor {
    if (field === 'dueDate') return 'date';
    return field === 'expectedSessions' ? 'estimate' : field;
  }

  private focusEditor(field: DetailsEditor, trigger = false): void {
    if (field === 'description' || field === 'tags') {
      afterNextRender(
        () =>
          this.host.nativeElement
            .querySelector<HTMLElement>(
              '#task-details-' + field + (trigger ? '-trigger' : '-input'),
            )
            ?.focus(),
        { injector: this.injector },
      );
      return;
    }
    const control = trigger
      ? {
          title: this.titleTrigger,
          date: this.dateTrigger,
          priority: this.priorityTrigger,
          estimate: this.estimateTrigger,
        }[field]
      : {
          title: this.titleField,
          date: this.dateField,
          priority: this.priorityField,
          estimate: this.estimateField,
        }[field];
    afterNextRender(
      () => {
        (control()?.nativeElement ?? this.heading()?.nativeElement)?.focus({
          preventScroll: trigger,
        });
      },
      { injector: this.injector },
    );
  }

  protected async discardField(field: DetailsEditor): Promise<void> {
    if (await this.edit.discardField(this.edit[field].field))
      this.focusEditor(field, true);
  }

  protected stageTitle(event: Event, value: string): void {
    this.edit.stageTitle(
      value,
      event instanceof InputEvent ? event.isComposing : undefined,
    );
  }

  protected handleTitleKey(event: KeyboardEvent): void {
    if (event.isComposing || (event.key !== 'Enter' && event.key !== 'Escape'))
      return;
    event.preventDefault();
    if (event.key === 'Enter') {
      this.edit.confirmTitle(true);
      return;
    }
    event.stopPropagation();
    this.edit.cancelTitleInput();
    if (!this.edit.title.dirty()) this.discardField('title');
  }

  protected async restore(draft: TaskDraft, task: Task): Promise<void> {
    if (await this.edit.restore(draft, task))
      this.focusEditor(this.editorKey(draft.field));
  }

  protected async discardRecovered(draft: TaskDraft): Promise<void> {
    if (await this.edit.discardRecovery(draft))
      this.focusEditor(this.editorKey(draft.field), true);
  }

  protected changeDate(value: string, malformed = false): void {
    if (malformed) this.edit.date.markInvalid();
    else this.edit.date.submit(value);
  }

  protected changePriority(value: string): void {
    this.edit.priority.submit(value);
  }

  protected confirmEstimate(event: Event): void {
    event.preventDefault();
    this.edit.estimate.confirm();
    this.estimateField()?.nativeElement.focus();
  }

  protected fieldFeedback(field: DetailsEditor) {
    const text = this.text();
    return field === 'description' || field === 'tags'
      ? {
          saving: text.detailSaving,
          saved: text.detailSaved,
          queued: text.detailQueued,
          failed: text.detailFailed,
          conflict: text.detailConflict,
          missing: text.detailMissing,
          workspace: text.detailWorkspace,
          retry: text.detailRetry,
          discard: text.detailDiscard,
        }
      : text.feedback[field];
  }

  protected selectionLabel(field: TaskDetailField): string {
    const editor = this.edit.editor(field);
    return this.valueLabel(field, editor.unconfirmed() ?? editor.intended());
  }

  protected valueLabel(
    field: TaskDetailField,
    value: Task[TaskDetailField] | undefined,
  ): string {
    if (value == null || value === '') return this.text().notSet;
    if (Array.isArray(value))
      return (
        value.join(this.language() === 'ar' ? '، ' : ', ') || this.text().notSet
      );
    if (
      field === 'priority' &&
      (value === 'low' || value === 'medium' || value === 'high')
    )
      return this.text()[value as Task['priority']];
    if (field === 'dueDate' && isLocalDate(value)) return this.dateLabel(value);
    if (field === 'expectedSessions' && typeof value === 'number')
      return this.numberFormat().format(value);
    return String(value).trim() || this.text().notSet;
  }

  protected dateLabel(date: LocalDate): string {
    return this.dateFormat().format(new Date(date + 'T00:00:00Z'));
  }
}

@Component({
  selector: 'app-task-details',
  imports: [TaskDetailsContentComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (desktop()) {
      <dialog
        #panel
        aria-labelledby="task-details-heading"
        (cancel)="close($event)"
      >
        <app-task-details-content
          [desktop]="true"
          [taskId]="taskId()"
          [detailsEdits]="edit"
          [fromOverview]="fromOverview()"
          (closed)="close(undefined, $event)"
        />
      </dialog>
    } @else {
      <section aria-labelledby="task-details-heading">
        <app-task-details-content
          [desktop]="false"
          [taskId]="taskId()"
          [detailsEdits]="edit"
          [fromOverview]="fromOverview()"
          (closed)="close(undefined, $event)"
        />
      </section>
    }
  `,
  styles: `
    dialog {
      position: fixed;
      inset: 0;
      margin: 0;
      margin-inline-start: auto;
      inline-size: min(100%, 32rem);
      block-size: 100dvh;
      max-block-size: none;
      overflow: auto;
      overscroll-behavior: contain;
      padding: 1.5rem;
      border: 0;
      border-inline-start: 1px solid var(--border);
      background: var(--raised);
      color: var(--text);
      box-shadow: var(--shadow-overlay);
    }
    dialog::backdrop {
      background: var(--scrim);
    }
  `,
})
export class TaskDetailsComponent {
  readonly taskId = input<string>();
  protected readonly desktop = signal(false);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly injector = inject(Injector);
  private readonly window = inject(DOCUMENT).defaultView;
  private readonly panel = viewChild<ElementRef<HTMLDialogElement>>('panel');
  private readonly content = viewChild(TaskDetailsContentComponent);
  protected readonly edit = new TaskDetailsEdits(
    inject(TasksService),
    this.window,
  );

  constructor() {
    const destroy = inject(DestroyRef);
    const media = this.window?.matchMedia('(min-width: 48rem)');
    if (media) {
      const sync = () => this.desktop.set(media.matches);
      sync();
      media.addEventListener('change', sync);
      destroy.onDestroy(() => media.removeEventListener('change', sync));
    }
    effect(() => {
      const id = this.taskId();
      untracked(() => this.edit.bindTask(id));
      const desktop = this.desktop();
      afterNextRender(
        () => {
          const panel = this.panel()?.nativeElement;
          if (desktop && panel && !panel.open) panel.showModal();
          if (!desktop) this.window?.scrollTo(0, 0);
          this.content()?.focusHeading();
        },
        { injector: this.injector },
      );
    });
  }

  protected fromOverview(): boolean {
    return (
      (this.location.getState() as { fromOverview?: boolean } | null)
        ?.fromOverview === true
    );
  }

  // The list opens its existing editor or confirmation only after the route guard allows dismissal.
  requestedAction?: TaskAction;

  protected close(event?: Event, action?: TaskAction | void): void {
    event?.preventDefault();
    if (this.edit.waiting()) return;
    this.requestedAction = action || undefined;
    const state = this.location.getState() as { fromTaskList?: boolean } | null;
    if (state?.fromTaskList || this.fromOverview()) this.location.back();
    else void this.router.navigate(['/tasks'], { replaceUrl: true });
  }

  mayLeave(): Promise<boolean> {
    return this.edit.mayLeave().then((allowed) => {
      if (!allowed) this.requestedAction = undefined;
      return allowed;
    });
  }
}
