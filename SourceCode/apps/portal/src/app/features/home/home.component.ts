import { ChangeDetectionStrategy, Component } from '@angular/core';

@Component({
  selector: 'ccwis-home',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h1>Child welfare portal</h1>
    <p>
      If a child is in immediate danger, call 911. Online reporting, family and provider services will be
      available here.
    </p>
  `,
})
export class HomeComponent {}
