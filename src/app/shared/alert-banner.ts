import {
  Component,
  TemplateRef,
  effect,
  inject,
  input,
  linkedSignal,
  viewChild,
} from '@angular/core';
import { AlertQueue } from './alert-stack';

export type AlertTone = 'error' | 'success' | 'warning' | 'info' | 'neutral';

export interface AlertMessage {
  text: string;
  tone: AlertTone;
}

@Component({
  selector: 'app-alert-banner',
  template: `
    <ng-template #notification>
      <div class="banner" [attr.data-tone]="tone()">
        <span class="message" [attr.role]="tone() === 'error' ? 'alert' : 'status'">
          <i class="bi" [class]="icons[tone()]" aria-hidden="true"></i>
          <span>{{ message() }}</span>
        </span>
        <button type="button" aria-label="Fechar notificação" (click)="dismissed.set(true)">
          <i class="bi bi-x-lg" aria-hidden="true"></i>
        </button>
      </div>
    </ng-template>
  `,
  styleUrl: './alert-banner.scss',
})
export class AlertBanner {
  private readonly queue = inject(AlertQueue);
  private readonly notification = viewChild<TemplateRef<unknown>>('notification');

  constructor() {
    effect((onCleanup) => {
      const notification = this.notification();
      if (notification && !this.dismissed()) onCleanup(this.queue.add(notification));
    });
  }

  readonly tone = input<AlertTone>('error');
  readonly message = input.required<string>();
  readonly dismissed = linkedSignal({
    source: () => ({ message: this.message(), tone: this.tone() }),
    computation: () => false,
  });
  readonly icons: Record<AlertTone, string> = {
    error: 'bi-exclamation-circle-fill',
    warning: 'bi-exclamation-triangle-fill',
    success: 'bi-check-circle-fill',
    info: 'bi-info-circle-fill',
    neutral: 'bi-star-fill',
  };
}
