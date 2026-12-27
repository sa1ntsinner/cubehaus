const HOOK = /\[data-(part|action)="([\w-]+)"\]/g;

/** A selector with its `data-part` and `data-action` hooks as classes (index.ts). */
export const hooksAsClasses = (selector: string): string =>
  selector.replace(HOOK, (_, kind: string, name: string) =>
    kind === "part" ? `.part-${name}` : `.act-${name}`,
  );

/** The PostCSS step: every rule, once the imported sheets are in. */
export const partClasses = {
  postcssPlugin: "cubehaus-part-classes",
  OnceExit(root: {
    walkRules(each: (rule: { selector: string }) => void): void;
  }) {
    root.walkRules((rule) => {
      const next = hooksAsClasses(rule.selector);
      if (next !== rule.selector) rule.selector = next;
    });
  },
};
