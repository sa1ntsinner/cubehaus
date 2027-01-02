/**
 * The scrambles of the ordinary timer, kept so ← and → can go back to one and forward
 * again without making new ones. Each context (a puzzle, a Multi-Blind cube count, later
 * a training profile) keeps its own last 32 and its own place among them, so switching
 * puzzles and back finds the scramble that was waiting. Separate from going through
 * past solves, which have their own scrambles.
 */
export interface ScrambleHistory {
  /** Makes `key` the context the steps act on; its history and place are kept. */
  reset(key: string): void;
  /** The scramble on show in the context, or null before its first. */
  current(): string | null;
  /** Whether a step back has a scramble to go to. */
  canStepBack(): boolean;
  /** The same for a context, without making it the one the steps act on. */
  canStepBackIn(key: string): boolean;
  /** Makes `scramble` the one on show in a context, where it stood or as its newest. */
  show(key: string, scramble: string): void;
  /** Whether a step forward finds a scramble already made. */
  hasNext(): boolean;
  /**
   * Back one (null when there is none), or forward one: a scramble already made, else a
   * new one from the source. Resolves to null when the context changed while it waited:
   * the new scramble is then kept in its own context. A failed source rejects and leaves
   * the place as it was.
   */
  step(direction: -1 | 1): Promise<string | null>;
  /** Forward one when that scramble is there already; null (and no step) when it is not. */
  stepReady(): string | null;
  /**
   * One more forward while the scramble of the step before is on its way: that one is for
   * the last place asked for, and those passed over are made later (`fill`).
   */
  further(): void;
  /**
   * Makes one scramble for a place passed over, the nearest on the way back first; whether
   * there are more of them.
   */
  fill(): Promise<boolean>;
}

const size = 32;

interface Context {
  /** Null where a quick hand passed by before a scramble was made. */
  entries: (string | null)[];
  cursor: number;
  revision: number;
  /** How many places past the last one the hand has gone; they come with the scramble. */
  beyond: number;
  /** The one request under way: for the place the hand is at when it is answered. */
  making: Promise<void> | null;
}

export function createScrambleHistory(
  source: (key: string) => Promise<string>,
  /** The next new scramble when it is made already. */
  ready: (key: string) => string | null = () => null,
): ScrambleHistory {
  const contexts = new Map<string, Context>();
  let key = "";
  // Bumped on every switch, so a step that waited across one shows nothing.
  let generation = 0;

  function context(of = key): Context {
    let found = contexts.get(of);
    if (!found) {
      found = {
        entries: [],
        cursor: -1,
        revision: 0,
        beyond: 0,
        making: null,
      };
      contexts.set(of, found);
    }
    return found;
  }

  const standing = (own: Context) => own.entries[own.cursor] ?? null;

  function add(own: Context, scramble: string | null) {
    own.entries.push(scramble);
    if (own.entries.length > size) {
      own.entries.shift();
      own.cursor = Math.max(0, own.cursor - 1);
    }
  }

  function make(own: Context, ownKey: string): Promise<void> {
    own.making ??= source(ownKey).then(
      (value) => {
        own.making = null;
        const { entries } = own;
        if (own.beyond) {
          while (--own.beyond) add(own, null);
          add(own, value);
          own.cursor = entries.length - 1;
          return;
        }
        let at = entries.lastIndexOf(null, own.cursor);
        if (at < 0) at = entries.indexOf(null);
        // Nobody waits for it any more: the next one on.
        if (at < 0) add(own, value);
        else entries[at] = value;
      },
      (error: unknown) => {
        own.making = null;
        own.beyond = 0;
        throw error;
      },
    );
    return own.making;
  }

  return {
    reset(next) {
      if (next === key && contexts.has(next)) return;
      key = next;
      generation++;
    },
    current() {
      return standing(context());
    },
    canStepBack() {
      return context().cursor > 0;
    },
    canStepBackIn(other) {
      return (contexts.get(other)?.cursor ?? -1) > 0;
    },
    show(of, scramble) {
      const own = context(of);
      if (!own.entries.includes(scramble)) add(own, scramble);
      own.revision++;
      own.beyond = 0;
      own.cursor = own.entries.lastIndexOf(scramble);
    },
    hasNext() {
      const own = context();
      return own.entries[own.cursor + 1] != null;
    },
    stepReady() {
      const own = context();
      // One asked for and on its way comes first.
      if (own.beyond) return null;
      if (own.cursor + 1 >= own.entries.length) {
        const value = ready(key);
        if (value === null) return null;
        add(own, value);
      } else if (own.entries[own.cursor + 1] === null) return null;
      own.revision++;
      own.cursor++;
      return standing(own);
    },
    further() {
      const own = context();
      if (!own.beyond && own.cursor + 1 < own.entries.length) own.cursor++;
      else own.beyond++;
    },
    async fill() {
      const own = context();
      if (!own.entries.includes(null)) return false;
      await make(own, key);
      return own.entries.includes(null);
    },
    async step(direction) {
      const own = context();
      const ownKey = key;
      const asked = generation;
      if (direction === -1 && own.cursor <= 0) return null;
      if (direction === -1 || own.cursor + 1 < own.entries.length) {
        own.revision++;
        own.beyond = 0;
        own.cursor += direction;
      } else own.beyond ||= 1;
      const revision = own.revision;
      while (own.beyond || own.entries[own.cursor] === null)
        await make(own, ownKey);
      return asked === generation && revision === own.revision
        ? standing(own)
        : null;
    },
  };
}
