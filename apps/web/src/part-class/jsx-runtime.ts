import { type ElementType, Fragment, type Key } from "react";
import * as react from "react/jsx-runtime";
import { withHooks } from ".";

type Props = Record<string, unknown>;

/** React's own, with the classes of an element's hooks (index.ts). */
export const jsx = (type: ElementType, props: Props, key?: Key) =>
  react.jsx(type, withHooks(type, props), key);
export const jsxs = (type: ElementType, props: Props, key?: Key) =>
  react.jsxs(type, withHooks(type, props), key);
export { Fragment };
