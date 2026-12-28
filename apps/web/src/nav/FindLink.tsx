import { Glyph } from "../learn/Glyph";
import "./find-link.css";

/** The way into Find at the end of a first screen's title row (DESIGN.md section 17h). */
export function FindLink({ name }: { name: string }) {
  return (
    <a
      href="#/commands"
      data-look="icon"
      data-action="find"
      aria-label={name}
      title={name}
    >
      <Glyph name="find" />
    </a>
  );
}
