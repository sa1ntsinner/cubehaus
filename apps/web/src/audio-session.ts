/**
 * The page's one say over how iOS treats its sound (navigator.audioSession, Safari and the
 * app; nowhere else). Everything that sounds or listens asks here, because the choice is
 * the whole page's: a microphone that is open ends when the type becomes one that only
 * plays (the Audio Session draft, section 6.3), and a Stackmat is heard through one.
 */
type Kind = "ambient" | "playback";
type Session = { type: string };

let wanted: Kind | "auto" = "auto";
let listening = 0;

function apply() {
  try {
    const session = (
      globalThis.navigator as Navigator & { audioSession?: Session }
    ).audioSession;
    const type = listening > 0 ? "play-and-record" : wanted;
    if (session && session.type !== type) session.type = type;
  } catch {
    // No say over it here: the sound plays as the system decides.
  }
}

/** The page plays: over the silent switch (`playback`), or quiet under it (`ambient`). */
export function soundAs(kind: Kind): void {
  wanted = kind;
  apply();
}

/** The inspection calls are quiet under the switch, unless something else plays already. */
export function soundQuietly(): void {
  if (wanted === "auto") soundAs("ambient");
}

/** The page listens until the returned call; what plays meanwhile does not end it. */
export function listenAsWell(): () => void {
  listening++;
  apply();
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    listening--;
    apply();
  };
}
