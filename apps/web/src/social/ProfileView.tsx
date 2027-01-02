import { CAL_CELL, type ProfileModel, viewWords } from "@cubehaus/social";
import { type ReactNode, useRef } from "react";
import { wcaPersonUrl } from "../account/wca-records";
import { Flame } from "./parts";
import type { SocialWords } from "./words";

/**
 * A profile, drawn from its model: the same parts, in the same order, as the public page
 * the server writes (server/profile-page.ts), under the same rules
 * (public/profile-view.css).
 */
export function ProfileView({
  model,
  photo,
  language,
  words,
  note,
  actions,
  own = false,
  pending = false,
}: {
  /** The viewer's own profile: the streak's waiting state says what keeps it. */
  own?: boolean;
  /** Reserve the picture and one identity line until the account answers. */
  pending?: boolean;
  /** What can be done with this profile, under its name. */
  actions?: ReactNode;
  model: ProfileModel;
  photo: ReactNode;
  language: "en" | "ru";
  words: SocialWords;
  /** A quiet word after the handle (the owner's own: who sees this). */
  note?: string | null;
}) {
  const view = viewWords(language);
  const bests = useRef<HTMLElement>(null);
  const barriers = useRef<HTMLDivElement>(null);
  const align = (from: HTMLElement, to: HTMLElement | null) => {
    if (to && to.scrollLeft !== from.scrollLeft)
      to.scrollLeft = from.scrollLeft;
  };
  return (
    <div data-part="profile-view">
      <header data-part="profile-head">
        {pending ? (
          <span
            data-part="profile-photo"
            aria-hidden="true"
            style={{ visibility: "hidden" }}
          />
        ) : (
          photo
        )}
        <h1>{model.title || words.title}</h1>
        {(pending || model.handle || model.wcaId || note) && (
          <p
            data-part="profile-identity"
            style={pending ? { height: "1lh" } : undefined}
          >
            {model.handle && <span>@{model.handle}</span>}
            {model.wcaId && (
              <a
                href={wcaPersonUrl(model.wcaId)}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`${view.wca}: ${model.wcaId}`}
              >
                {model.wcaId}
              </a>
            )}
            {note && <span data-private="">{note}</span>}
          </p>
        )}
      </header>
      {actions}
      <dl
        data-part="profile-slots"
        title={
          model.streak.days > 0
            ? model.streak.today
              ? view.today
              : own
                ? view.keep
                : view.pending
            : undefined
        }
      >
        {model.slots.map(({ key, value, label }) => (
          <div
            key={key}
            data-key={key}
            data-today={key === "run" ? model.streak.today : undefined}
            data-live={key === "run" ? model.streak.days > 0 : undefined}
          >
            <dd>
              {key === "run" && <Flame />}
              {value}
            </dd>
            <dt>{label}</dt>
          </div>
        ))}
      </dl>
      {model.bests.length > 0 && (
        <section
          data-part="profile-bests"
          ref={bests}
          onScroll={(event) => align(event.currentTarget, barriers.current)}
        >
          <h2>{view.bests}</h2>
          <Figures columns={model.columns} rows={model.bests} />
        </section>
      )}
      {(model.earned.length > 0 || model.barriers.rows.length > 0) && (
        <section data-part="profile-achievements">
          <h2>{view.achievements}</h2>
          {model.earned.length > 0 && (
            <ul>
              {model.earned.map(({ id, name, date }) => (
                <li key={id} data-achievement={id}>
                  <span>{name}</span>
                  {date && <time>{date}</time>}
                </li>
              ))}
            </ul>
          )}
          {model.barriers.rows.length > 0 && (
            <div
              data-part="profile-barriers"
              ref={barriers}
              onScroll={(event) => align(event.currentTarget, bests.current)}
            >
              <Figures
                columns={model.barriers.columns}
                rows={model.barriers.rows}
              />
            </div>
          )}
        </section>
      )}
      {model.calendar && (
        <section data-part="profile-days">
          <h2>{view.days}</h2>
          <div>
            <svg
              data-part="profile-calendar"
              role="img"
              aria-label={view.calendar(model.calendar.active)}
              viewBox={`0 0 ${model.calendar.width} ${model.calendar.height}`}
            >
              {model.calendar.months.map(({ x, name }) => (
                <text key={x} x={x} y={9}>
                  {name}
                </text>
              ))}
              {model.calendar.cells.map(({ x, y, level, day }) => (
                <rect
                  key={day}
                  data-level={level}
                  x={x}
                  y={y}
                  width={CAL_CELL}
                  height={CAL_CELL}
                />
              ))}
            </svg>
          </div>
        </section>
      )}
    </div>
  );
}

/** A line a puzzle, a column a stat: the bests, and the barriers that fell. */
function Figures({
  columns,
  rows,
}: {
  columns: readonly { key: string; label: string }[];
  rows: readonly {
    event: string;
    label: string;
    cells: readonly (string | null)[];
  }[];
}) {
  return (
    <table>
      <thead>
        <tr>
          <td />
          {columns.map(({ key, label }) => (
            <th key={key} scope="col">
              {label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map(({ event, label, cells }) => (
          <tr key={event}>
            <th scope="row">{label}</th>
            {cells.map((cell, index) => (
              <td key={columns[index]?.key}>{cell}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
