import { NgTemplateOutlet } from '@angular/common';
import { Component, DestroyRef, Directive, ElementRef, Injectable, TemplateRef, inject, signal } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class AlertQueue {
  private readonly entries = signal<TemplateRef<unknown>[]>([]);
  readonly alerts = this.entries.asReadonly();

  add(alert: TemplateRef<unknown>): () => void {
    this.entries.update((entries) => [...entries, alert]);
    return () => this.entries.update((entries) => entries.filter((entry) => entry !== alert));
  }
}

@Directive({
  selector: 'dialog[appDialogAlerts]',
  providers: [AlertQueue],
})
export class DialogAlerts {
  private readonly dialog = inject<ElementRef<HTMLDialogElement>>(ElementRef).nativeElement;
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    const handler = (event: MouseEvent) => this.closeOnBackdrop(event);
    this.dialog.ownerDocument.addEventListener('click', handler, true);
    this.destroyRef.onDestroy(() => this.dialog.ownerDocument.removeEventListener('click', handler, true));
  }

  closeOnBackdrop(event: MouseEvent): void {
    if (!this.dialog.open) return;
    const openDialogs = Array.from(this.dialog.ownerDocument.querySelectorAll('dialog[open]'));
    if (openDialogs[openDialogs.length - 1] !== this.dialog) return;
    const bounds = this.dialog.getBoundingClientRect();
    const clickedOutside =
      event.clientX < bounds.left ||
      event.clientX > bounds.right ||
      event.clientY < bounds.top ||
      event.clientY > bounds.bottom;
    if (!clickedOutside) return;

    this.dialog.close();
  }
}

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
