import { bootstrapApplication } from '@angular/platform-browser';
import { AppComponent } from './app/app.component';
import { appConfig } from './app/app.config';

bootstrapApplication(AppComponent, appConfig).catch((err: unknown) => {
  // why: bootstrap failure happens before the logging service exists.
  // eslint-disable-next-line no-console
  console.error(err);
});
