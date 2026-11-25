export function authenticatedScopeKey(
  url: string | undefined,
  userLogin: string,
  ...qualifiers: string[]
): string | null {
  return url && userLogin ? JSON.stringify([url, userLogin, ...qualifiers]) : null
}
