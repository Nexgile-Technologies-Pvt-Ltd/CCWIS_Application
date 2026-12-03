import type { Database } from '@/core/db/driver';
import type { FeatureModule } from '../types';
import { pruneAssessments } from './assessments/service';
import { registerFormsHandlers } from './handlers';
import { FORMS_MIGRATIONS } from './migrations';
import { settleAfterPull } from './signatures/service';
import { FORMS_MENU, formsCaseActions, formsTasks } from './tasks';

/** After each pull: forms work CCWIS holds leaves with its case (MOB-BRF-05); unsent work stays. */
async function onFormsPulled(db: Database): Promise<void> {
  await pruneAssessments({ db });
  await settleAfterPull(db, new Date().toISOString());
}

/** Feature module: forms (MOB-FORM, MOB-APPR, MOB-SIG). Migration ids use the prefix "forms-". */
export const formsFeature: FeatureModule = {
  id: 'forms',
  migrations: FORMS_MIGRATIONS,
  registerHandlers: registerFormsHandlers,
  caseActions: formsCaseActions,
  menuLinks: FORMS_MENU,
  myDayTasks: formsTasks,
  onPulled: onFormsPulled,
};
