import { ChangeDetectionStrategy, Component, inject, type OnInit } from '@angular/core';
import { UsefulLinksCardComponent } from '@ccwis/design/angular';
import { UiSettings } from '../core/ui-settings.service';

/**
 * Increment 224 (intake redesign, right rail): the agency's Useful Links, from configuration
 * (`ui.useful-links`: label, url, icon; edited through a change package like the Help menu). The
 * product ships none, and the card is hidden while there are none.
 *
 * Increment 251 (look kit): the card is the kit's `ds-useful-links`; this component only reads the
 * agency's links, so every module drops `<ccwis-useful-links />` into its rail.
 */
@Component({
  selector: 'ccwis-useful-links',
  imports: [UsefulLinksCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[style.display]': "ui.usefulLinks().length ? 'block' : 'none'" },
  template: `<ds-useful-links [links]="ui.usefulLinks()" />`,
})
export class UsefulLinksComponent implements OnInit {
  protected readonly ui = inject(UiSettings);
  ngOnInit(): void {
    void this.ui.load();
  }
}
