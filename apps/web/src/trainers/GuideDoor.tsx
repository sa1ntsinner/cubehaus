import { Glyph } from "../learn/Glyph";
import { PLL_BOOK } from "./pll-book";
import type { TrainerWords } from "./words";

/** The book at the top right: a drill's guide, a page over it, so Back is the drill again. */
export const GuideDoor = ({ route, t }: { route: string; t: TrainerWords }) =>
  !PLL_BOOK && route === "#/trainers/pll/guide" ? null : (
    <a
      href={route}
      data-look="icon"
      data-action="guide-open"
      aria-label={t.modes.guide}
      title={t.modes.guide}
    >
      <Glyph name="book" />
    </a>
  );
