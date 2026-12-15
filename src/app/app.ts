import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { AlertStack } from './shared/alert-stack';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, AlertStack],
  template: '<router-outlet /><app-alert-stack />',
})
export class App {}
