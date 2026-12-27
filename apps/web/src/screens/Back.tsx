import type { HTMLAttributes, MouseEventHandler, ReactNode, Ref } from "react";

type BackProps = {
  /**
   * The parent's address, where it has one: a link, gone back to in the history
   * (feel/screens.ts). Left out, the way back is a button and `onClick` acts.
   */
  href?: string | undefined;
  children: ReactNode;
  /** How far along the parent is, after its name (a goal of Today). */
  count?: ReactNode;
  onClick?: MouseEventHandler<HTMLElement> | undefined;
  title?: string | undefined;
  ref?: Ref<HTMLElement> | undefined;
} & Omit<HTMLAttributes<HTMLElement>, "children" | "onClick" | "title"> &
  Record<`data-${string}`, string | boolean | undefined>;

/**
 * The way back to the level above (DESIGN.md section 17c, *The way back*): a chevron and
 * the parent's name in the secondary ink, no line and no fill at rest, at the leading top
 * edge with the chevron's drawn edge on the content's line. One control for every screen,
 * window and level that has a parent. On a screen it is `WayBack` (screens/WayBack.tsx),
 * which knows where the person came from; in a window, a button that closes it.
 */
export function Back({ href, children, count, ref, ...rest }: BackProps) {
  const word = (
    <>
      <span data-part="back-word">{children}</span>
      {count}
    </>
  );
  if (href !== undefined)
    return (
      <a
        data-back=""
        {...rest}
        ref={ref as Ref<HTMLAnchorElement>}
        href={href}
        data-look="back"
      >
        {word}
      </a>
    );
  return (
    <button
      type="button"
      {...rest}
      ref={ref as Ref<HTMLButtonElement>}
      data-look="back"
    >
      {word}
    </button>
  );
}
