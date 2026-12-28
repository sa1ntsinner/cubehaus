export const FEELS = ["loose", "medium", "tight"] as const;
export const PULLS = ["weak", "medium", "strong"] as const;
export const DRIVES = ["springs", "maglev"] as const;
export type Feel = (typeof FEELS)[number];
export type Pull = (typeof PULLS)[number];
export type Drive = (typeof DRIVES)[number];

/**
 * The person's main cube and how it is set up now. Every field may be missing: nobody has
 * to know the steps of their screws to be told what to do next.
 */
export interface OwnCube {
  /** Id of a cube of `CUBES`. */
  cube?: string;
  /** What to call it: kept beside the id, for a build that does not know the cube. */
  name?: string;
  drive?: Drive;
  /** Steps of the screw, on a cube that counts them. */
  travel?: number;
  /** Steps of the spring or of the repelling magnets, on a cube that counts them. */
  force?: number;
  /** In words, on a cube that does not. */
  feel?: Feel;
  magnets?: Pull;
  /** Ids of lubes. */
  core?: string;
  pieces?: string;
}

/** The longest name of a cube the person types. */
export const NAME_LIMIT = 60;

const id = (v: unknown): v is string =>
  typeof v === "string" && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(v) && v.length <= 60;
const step = (v: unknown): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 20;
const among =
  <T extends string>(values: readonly T[]) =>
  (v: unknown): v is T =>
    (values as readonly unknown[]).includes(v);

const checks: { [K in keyof OwnCube]-?: (v: unknown) => boolean } = {
  cube: id,
  name: (v) => typeof v === "string" && v.trim() !== "",
  drive: among(DRIVES),
  travel: step,
  force: step,
  feel: among(FEELS),
  magnets: among(PULLS),
  core: id,
  pieces: id,
};

/** What was kept, without anything that cannot be a value; never throws. */
export function parseOwn(text: string | null): OwnCube {
  let kept: unknown;
  try {
    kept = JSON.parse(text ?? "null");
  } catch {
    return {};
  }
  if (!kept || typeof kept !== "object" || Array.isArray(kept)) return {};
  const own: Record<string, unknown> = {};
  for (const [key, check] of Object.entries(checks)) {
    const value = (kept as Record<string, unknown>)[key];
    if (check(value))
      own[key] =
        key === "name" ? (value as string).slice(0, NAME_LIMIT) : value;
  }
  return own;
}
