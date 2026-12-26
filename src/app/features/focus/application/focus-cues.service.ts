import { DestroyRef, inject, Injectable, signal } from '@angular/core';
import { LocalizationService } from '../../../core/localization/localization.service';
import type { FocusCuePreferences } from '../../../core/persistence/workspace.repository';

export const defaultFocusCues: FocusCuePreferences = {
  focusEnabled: false,
  breakEnabled: false,
  focusSound: null,
  breakSound: null,
  volume: 50,
};

@Injectable({ providedIn: 'root' })
export class FocusCuesService {
  private readonly locale = inject(LocalizationService);
  private audio?: AudioContext;
  readonly audioAvailable = typeof AudioContext === 'function';
  readonly audioFailed = signal(false);
  readonly notificationStatus = signal(this.permission());

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      void this.audio?.close().catch(() => undefined);
    });
  }

  refreshPermission() {
    this.notificationStatus.set(this.permission());
  }

  async requestPermission() {
    if (this.permission() === 'default') {
      try {
        this.notificationStatus.set(await Notification.requestPermission());
      } catch {
        this.notificationStatus.set('unavailable');
      }
    } else this.refreshPermission();
  }

  async unlockAudio() {
    if (!this.audioAvailable) return;
    try {
      this.audio ??= new AudioContext();
      await this.audio.resume();
      this.audioFailed.set(false);
    } catch {
      this.audioFailed.set(true);
    }
  }

  private playSound(
    sound: NonNullable<FocusCuePreferences['focusSound']>,
    volume: number,
  ) {
    const audio = this.audio;
    if (!volume) return;
    if (!audio || audio.state !== 'running') {
      if (this.audioAvailable) this.audioFailed.set(true);
      return;
    }
    try {
      const start = audio.currentTime;
      const tone = audio.createOscillator();
      const gain = audio.createGain();
      tone.frequency.value =
        sound === 'bell' ? 660 : sound === 'chime' ? 880 : 392;
      if (sound === 'chime') tone.frequency.setValueAtTime(1174, start + 0.16);
      if (sound === 'soft-tone') tone.type = 'sine';
      gain.gain.setValueAtTime(volume / 500, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.45);
      tone.connect(gain).connect(audio.destination);
      tone.start(start);
      tone.stop(start + 0.45);
    } catch {
      this.audioFailed.set(true);
    }
  }

  deliver(
    kind: 'focus' | 'break',
    preferences: FocusCuePreferences,
    sessionId: string,
  ) {
    const sound = preferences[kind === 'focus' ? 'focusSound' : 'breakSound'];
    if (sound) this.playSound(sound, preferences.volume);
    if (
      !preferences[kind === 'focus' ? 'focusEnabled' : 'breakEnabled'] ||
      this.permission() !== 'granted'
    )
      return;
    const arabic = this.locale.language() === 'ar';
    const title =
      kind === 'focus'
        ? arabic
          ? 'اكتملت جلسة التركيز'
          : 'Focus session complete'
        : arabic
          ? 'انتهت الاستراحة'
          : 'Break complete';
    try {
      new Notification(title, {
        tag: 'doop-' + sessionId,
        silent: true,
        lang: arabic ? 'ar' : 'en',
      });
    } catch {
      this.notificationStatus.set('unavailable');
    }
  }

  private permission(): NotificationPermission | 'unavailable' {
    return typeof Notification === 'function' &&
      typeof Notification.requestPermission === 'function'
      ? Notification.permission
      : 'unavailable';
  }
}
