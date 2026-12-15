import { DOCUMENT, Injectable, inject, signal } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class Theme {
  private readonly document = inject(DOCUMENT);
  private readonly preference = signal(
    this.document.defaultView?.localStorage.getItem('connect-theme') === 'dark',
  );
  readonly dark = this.preference.asReadonly();

  constructor() {
    this.apply();
  }

  toggle(): void {
    this.preference.update((value) => !value);
    const theme = this.apply();
    this.document.defaultView?.localStorage.setItem('connect-theme', theme);
  }

  private apply(): 'dark' | 'light' {
    const theme = this.dark() ? 'dark' : 'light';
    this.document.documentElement.dataset['theme'] = theme;
    return theme;
  }
}
