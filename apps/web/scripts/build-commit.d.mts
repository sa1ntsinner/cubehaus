/** The short commit a build is made from: seven hex digits, or "" when unknown. */
export function buildCommit(
  env?: Record<string, string | undefined>,
  cwd?: string,
): string;
