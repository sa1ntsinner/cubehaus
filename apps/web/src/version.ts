declare const __CUBEHAUS_VERSION__: string;
declare const __CUBEHAUS_COMMIT__: string;

/**
 * Settings' Version row: the version and the short commit of the build, `1.0.0 · d196a2d`,
 * the same on the website, in the iPhone app and in the desktop app. Each is stamped by
 * the build it comes from (`vite.config.ts`); without a commit, the version alone.
 */
export function versionLine(version: string, commit: string): string {
  return commit ? `${version} · ${commit}` : version;
}

export function appVersion(): string {
  return versionLine(__CUBEHAUS_VERSION__, __CUBEHAUS_COMMIT__);
}
