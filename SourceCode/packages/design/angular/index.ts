/**
 * Design-system components (engineering-standard §5a). Screens use these instead of hand-rolling
 * grids, messages, dialogs, chips or forms. Compiled by the consuming Angular app through the
 * `@ccwis/design/angular` path alias; they use theme tokens only.
 */
export * from './alert.component';
export * from './toast.component';
export * from './date-picker.service';
export * from './form-assist.service';
export * from './section-expander.service';
export * from './avatar.component';
export * from './due';
export * from './icon.component';
export * from './queue-list.component';
export * from './record-header.component';
export * from './record-parts.component';
export * from './stage-path.component';
export * from './stat-tile.component';
export * from './timeline.component';
export * from './confirm-dialog.component';
export * from './confirm-host.component';
export * from './data-grid.component';
export * from './inline-case';
export * from './kpi-grid.component';
export * from './kpi-tiles.component';
export { highlight, queryRows, statusCounts, toCsv } from './grid-model';
export * from './loader.component';
export * from './form-renderer.component';
export * from './page-header.component';
export * from './status-chip.component';
export * from './signature-pad.component';
export * from './form-grid.component';
// Increment 192 (docs/design/ux-redesign-2026-11.md): record and dashboard layout, rail widgets.
export * from './action-bar.component';
export * from './alerts-widget.component';
export * from './dashboard-grid.component';
export * from './due-strip.component';
export * from './due-list.component';
export * from './kpi-strip.component';
export * from './people-widget.component';
export * from './record-layout.component';
// Increment 199: shared layout state (left navigation, right rail) and the collapsible rail.
export * from './layout-state';
export * from './rail-panel.component';
export * from './section-card.component';
export * from './sparkline.component';
// Increment 203: form stepper mode, rating scale, documents checklist, per-person sections, form rail.
export * from './form-checklist.component';
export * from './form-control.component';
export * from './form-rail.component';
export * from './form-rating.component';
export * from './form-repeat.component';
export * from './form-stepper';
export * from './form-focus';
// Increment 200: the one record section menu (icons required, groups, status marks).
export * from './section-menu';
export * from './section-menu.component';
// Increment 224 (intake redesign): the donut summary with its legend as the text alternative.
export * from './donut.component';
export * from './field-info.component';
// Increment 251 (look kit, docs/design/look-kit.md): the intake redesign's pieces for every module.
export * from './look';
export * from './breadcrumb.component';
export * from './illustration.component';
export * from './empty-state.component';
export * from './greeting-header.component';
export * from './kpi-row.component';
export * from './status-tiles.component';
export * from './work-queue';
export * from './work-queue.component';
export * from './week-glance.component';
export * from './donut-card.component';
export * from './priority-alerts.component';
export * from './recent-activity.component';
export * from './useful-links.component';
