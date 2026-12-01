import type { Routes } from '@angular/router';

/** Public portal routes: reporter, family and provider journeys arrive in wave E (phase 5 §3). */
export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    title: 'Child welfare portal',
    loadComponent: () => import('./features/home/home.component').then((m) => m.HomeComponent),
  },
  { path: '**', redirectTo: '' },
];
