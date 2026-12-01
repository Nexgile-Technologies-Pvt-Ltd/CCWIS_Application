/** Local development: Keycloak from the dev stack, API proxied by the dev server. */
export const environment = {
  auth: 'oidc' as 'oidc' | 'stub',
  authority: 'http://localhost:8080/realms/ccwis',
  clientId: 'ccwis-web',
  apiBase: '/api/v1',
};
