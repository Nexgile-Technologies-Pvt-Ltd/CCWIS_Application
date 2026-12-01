import { Module } from '@nestjs/common';
import { WorkflowModule } from '../workflow/workflow.module.js';
import { FORM_RESPONSES } from './forms.api.js';
import { DbFormResponses } from './internal/form-response.store.js';

/**
 * Module `forms`: typed form responses (DM6). The form engine itself is `packages/engine-forms`.
 * Increment 181: reads the bound form version (workflow definitions) to return answers in shape.
 */
@Module({
  imports: [WorkflowModule],
  providers: [{ provide: FORM_RESPONSES, useClass: DbFormResponses }],
  exports: [FORM_RESPONSES],
})
export class FormsModule {}
