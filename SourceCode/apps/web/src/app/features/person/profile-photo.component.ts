import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { AvatarComponent, IconComponent } from '@ccwis/design/angular';
import { CcwisApi } from '../../core/api/ccwis-api';
import { toProblem } from '../../core/api/api';
import type { PersonProfile } from '../../core/api/person-types';
import { SessionService } from '../../core/session/session.service';
import { PersonPhotos } from '../../shared/person-photos.service';

/** The documents module's category for person photos (restricted; increment 214, Q10). */
export const PHOTO_CATEGORY = 'person-photo';
const PHOTO_PERMISSION = 'documents.category-person-photo.access';
const PHOTO_TYPES = ['image/jpeg', 'image/png'];
const MAX_PHOTO_MB = 10;

/**
 * Increment 214 (C-2.1 photo, owner decision Q10): the photo on the profile header, with add,
 * replace and remove. The file goes to the documents module (category `person-photo`, subject the
 * person: upload request, the browser's upload, complete), then the person is linked to it. Only
 * viewers with the photo category see it (the API sends the document id only to them).
 */
@Component({
  selector: 'ccwis-profile-photo',
  imports: [AvatarComponent, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let p = person();
    <div class="photo">
      @if (url(); as src) {
        <img [src]="src" [alt]="'Photo of ' + name()" width="96" height="96" />
      } @else {
        <ds-avatar [name]="name()" />
      }
    </div>
    @if (canChange()) {
      <div class="actions">
        <input
          #file
          class="sr-only"
          type="file"
          [id]="'photo-file-' + p.id"
          accept="image/jpeg,image/png"
          (change)="pick($event)"
          tabindex="-1"
          aria-hidden="true"
        />
        <button type="button" class="ds-btn small" [disabled]="busy()" (click)="file.click()">
          <ds-icon name="photo_camera" [size]="16" />
          {{ p.photoDocumentId ? 'Replace photo' : 'Add photo' }}
        </button>
        @if (p.photoDocumentId) {
          <button type="button" class="ds-btn small danger" [disabled]="busy()" (click)="remove()">
            Remove photo
          </button>
        }
      </div>
    }
    <p class="status" aria-live="polite">
      @if (busy()) {
        Saving the photo…
      } @else if (problem()) {
        <span class="error">{{ problem() }}</span>
      }
    </p>
  `,
  styles: `
    /* Phase 2: the photo centred over its buttons, one identity block beside the name. */
    :host {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: var(--space-2);
    }
    .photo img {
      width: 6rem;
      height: 6rem;
      object-fit: cover;
      border-radius: var(--radius-lg);
      border: 1px solid var(--border);
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
    }
    .actions .ds-btn {
      min-height: var(--target-min);
    }
    .status {
      margin: 0;
      min-height: 0;
      font-size: var(--text-sm);
    }
    .error {
      color: var(--error);
    }
  `,
})
export class ProfilePhotoComponent {
  private readonly api = inject(CcwisApi);
  private readonly session = inject(SessionService);
  private readonly photos = inject(PersonPhotos);
  readonly person = input.required<PersonProfile>();
  /** The viewer may change the person (person.person.use; not sealed or merged). */
  readonly canEdit = input(false);
  /** After a change: reload the profile and announce the message. */
  readonly changed = output<string>();

  protected readonly busy = signal(false);
  protected readonly problem = signal('');
  protected readonly name = computed(() => `${this.person().givenName} ${this.person().familyName}`);
  protected readonly url = computed(() => this.photos.url(this.person().photoDocumentId)());
  protected readonly canChange = computed(
    () =>
      this.canEdit() &&
      this.session.can(PHOTO_PERMISSION, 'use') &&
      this.session.can('documents.document.upload', 'use'),
  );

  protected async pick(e: Event): Promise<void> {
    const input = e.target as HTMLInputElement;
    const f = input.files?.[0];
    input.value = '';
    if (!f) return;
    if (!PHOTO_TYPES.includes(f.type)) return this.problem.set('Use a JPEG or PNG image.');
    if (f.size === 0 || f.size > MAX_PHOTO_MB * 1024 * 1024)
      return this.problem.set(`The photo must be smaller than ${MAX_PHOTO_MB} MB.`);
    await this.run(async (p) => {
      const ticket = (await this.api.documentsPost('upload-requests', {
        categoryKey: PHOTO_CATEGORY,
        subjectType: 'person.person',
        subjectId: p.id,
        title: `Photo of ${this.name()}`,
        contentType: f.type,
        sizeBytes: f.size,
      })) as { document: { id: string }; uploadUrl: string };
      const put = await fetch(ticket.uploadUrl, {
        method: 'PUT',
        headers: { 'content-type': f.type },
        body: f,
      });
      if (!put.ok) throw new Error('The photo could not be stored. Try again.');
      await this.api.documentsPost(`${ticket.document.id}/complete`, {});
      await this.api.setPersonPhoto(p.id, p.version, ticket.document.id);
      return p.photoDocumentId ? 'Photo replaced.' : 'Photo added.';
    });
  }

  protected async remove(): Promise<void> {
    await this.run(async (p) => {
      await this.api.removePersonPhoto(p.id, p.version);
      return 'Photo removed.';
    });
  }

  private async run(work: (p: PersonProfile) => Promise<string>): Promise<void> {
    const p = this.person();
    this.problem.set('');
    this.busy.set(true);
    try {
      const message = await work(p);
      this.photos.forget(p.photoDocumentId);
      this.changed.emit(message);
    } catch (err) {
      this.problem.set(toProblem(err).message);
    } finally {
      this.busy.set(false);
    }
  }
}
