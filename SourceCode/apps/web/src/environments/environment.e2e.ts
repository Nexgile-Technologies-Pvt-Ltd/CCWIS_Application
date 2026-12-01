/**
 * Accessibility and smoke tests only (`ng build --configuration e2e`): no identity provider; the
 * API is mocked by Playwright. Never used for a deployable build.
 */
export const environment = {
  auth: 'stub' as 'oidc' | 'stub',
  authority: '',
  clientId: '',
  apiBase: '/api/v1',
};
