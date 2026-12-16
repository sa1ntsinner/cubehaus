import type { HTMLAttributes, MouseEventHandler, ReactNode } from "react";

type BackProps = {
  /**
   * The parent's address, where it has one: a link, gone back to in the history
   * (feel/screens.ts). Left out, the way back is a button and `onClick` acts.
   */
  href?: string | undefined;
  children: ReactNode;
  onClick?: MouseEventHandler<HTMLElement> | undefined;
  title?: string | undefined;
} & Omit<HTMLAttributes<HTMLElement>, "children" | "onClick" | "title"> &
  Record<`data-${string}`, string | boolean | undefined>;

/**
 * The way back to the level above (DESIGN.md section 17c, *The way back*): a chevron and
 * the parent's name in the secondary ink, no line and no fill at rest, at the leading top
 * edge with the chevron's drawn edge on the content's line. One control for every screen,
 * window and level that has a parent: a link where the parent has an address of its own,
 * a button where it is a level inside one screen (a case over its list). A swipe from the
 * left edge goes where it goes (feel/screens.ts, `wayBack`).
 */
export function Back({ href, children, ...rest }: BackProps) {
  const word = <span data-part="back-word">{children}</span>;
  if (href !== undefined)
    return (
      <a data-back="" {...rest} href={href} data-look="back">
        {word}
      </a>
    );
  return (
    <button type="button" {...rest} data-look="back">
      {word}
    </button>
  );
}
