import { NgTemplateOutlet } from '@angular/common';
import { Component, Directive, Injectable, TemplateRef, inject, signal } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class AlertQueue {
  private readonly entries = signal<TemplateRef<unknown>[]>([]);
  readonly alerts = this.entries.asReadonly();

  add(alert: TemplateRef<unknown>): () => void {
    this.entries.update((entries) => [...entries, alert]);
    return () => this.entries.update((entries) => entries.filter((entry) => entry !== alert));
  }
}

@Directive({ selector: 'dialog[appDialogAlerts]', providers: [AlertQueue] })
export class DialogAlerts {}

@Component({
  selector: 'app-alert-stack',
  imports: [NgTemplateOutlet],
  template: `
    @for (alert of queue.alerts(); track alert) {
      <ng-container [ngTemplateOutlet]="alert" />
    }
  `,
  styles: `
    :host {
      position: fixed;
      left: max(1rem, env(safe-area-inset-left));
      bottom: calc(var(--alert-bottom-offset, 1rem) + env(safe-area-inset-bottom));
      z-index: 10;
      display: grid;
      gap: 0.5rem;
      width: min(
        26rem,
        calc(100vw - 2rem - env(safe-area-inset-left) - env(safe-area-inset-right))
      );
      max-height: min(50dvh, 24rem);
      overflow: auto;
      overscroll-behavior: contain;
    }

    @media print {
      :host {
        display: none;
      }
    }
  `,
})
export class AlertStack {
  readonly queue = inject(AlertQueue);
}
