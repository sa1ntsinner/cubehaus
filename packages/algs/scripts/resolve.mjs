// The workspace packages use bundler-style extensionless TypeScript imports.
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.endsWith(".json"))
      return {
        ...next(specifier, context),
        importAttributes: { type: "json" },
      };
    try {
      return next(specifier, context);
    } catch (error) {
      if (error.code !== "ERR_MODULE_NOT_FOUND" || !specifier.startsWith("."))
        throw error;
      return next(`${specifier}.ts`, context);
    }
  },
});
