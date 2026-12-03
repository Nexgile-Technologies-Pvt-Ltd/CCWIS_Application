import type { FeatureModule } from '../types';
import { registerFormsHandlers } from './handlers';
import { FORMS_MIGRATIONS } from './migrations';

/** Feature module: forms (MOB-FORM, MOB-APPR, MOB-SIG). Migration ids use the prefix "forms-". */
export const formsFeature: FeatureModule = {
  id: 'forms',
  migrations: FORMS_MIGRATIONS,
  registerHandlers: registerFormsHandlers,
};
