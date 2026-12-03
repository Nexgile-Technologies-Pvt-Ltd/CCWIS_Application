import type { FeatureModule } from '../types';
import { registerFormsHandlers } from './handlers';
import { FORMS_MIGRATIONS } from './migrations';
import { FORMS_MENU, formsCaseActions, formsTasks } from './tasks';

/** Feature module: forms (MOB-FORM, MOB-APPR, MOB-SIG). Migration ids use the prefix "forms-". */
export const formsFeature: FeatureModule = {
  id: 'forms',
  migrations: FORMS_MIGRATIONS,
  registerHandlers: registerFormsHandlers,
  caseActions: formsCaseActions,
  menuLinks: FORMS_MENU,
  myDayTasks: formsTasks,
};
