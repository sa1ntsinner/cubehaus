import type { ReactNode } from "react";

/** A group of Settings rows (DESIGN.md section 17d): its heading, the rows on one ground, a note. */
export function Group({
  id,
  title,
  action,
  note,
  part,
  children,
}: {
  id: string;
  title?: ReactNode;
  /** A word at the heading's right end (Sizes' Reset). */
  action?: ReactNode;
  note?: ReactNode;
  /** The list's own hook, where specs or styles name it. */
  part?: string;
  children: ReactNode;
}) {
  const heading = `settings-group-${id}`;
  return (
    <section
      data-part="settings-group"
      data-group={id}
      aria-labelledby={title ? heading : undefined}
    >
      {(title || action) && (
        <header data-part="group-head">
          {title && <h2 id={heading}>{title}</h2>}
          {action}
        </header>
      )}
      <ul data-look="group" data-part={part}>
        {children}
      </ul>
      {note && <p data-part="group-note">{note}</p>}
    </section>
  );
}
