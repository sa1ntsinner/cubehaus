import { type ElementType, Fragment, type Key } from "react";
import * as react from "react/jsx-dev-runtime";
import { withHooks } from ".";

type JsxDev = (type: ElementType, props: object, ...rest: unknown[]) => unknown;

export const jsxDEV = (
  type: ElementType,
  props: Record<string, unknown>,
  key?: Key,
  ...rest: unknown[]
) => (react.jsxDEV as JsxDev)(type, withHooks(type, props), key, ...rest);
export { Fragment };
