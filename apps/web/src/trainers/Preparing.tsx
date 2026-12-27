import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

const Wait = createContext<{
  attach(line: HTMLParagraphElement | null): void;
  words: string | null;
  reading: boolean;
}>({ attach: () => {}, words: null, reading: false });

/** One wait from the first missing setting through the playable task. React
 * can replace the loading section in a commit without restarting either clock. */
export function TaskWait({ children }: { children: ReactNode }) {
  const line = useRef<HTMLParagraphElement | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [words, setWords] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const attach = useCallback((node: HTMLParagraphElement | null) => {
    line.current = node;
    setWaiting(!!node);
  }, []);

  useLayoutEffect(() => {
    if (!waiting) {
      setWords(null);
      setReading(false);
      return;
    }
    let frame = 0;
    let since = 0;
    const look = () => {
      const node = line.current;
      if (!node) return;
      const now = performance.now();
      if (
        !since &&
        node.checkVisibility({
          visibilityProperty: true,
          opacityProperty: true,
        })
      ) {
        const text = document.createRange();
        text.selectNodeContents(node);
        const box = text.getBoundingClientRect();
        if (
          box.left < innerWidth &&
          box.right > 0 &&
          box.top < innerHeight &&
          box.bottom > 0
        )
          since = now;
      }
      // Paint the last reading frame before a task can replace the line.
      frame = requestAnimationFrame(
        since && now - since >= 300 ? () => setReading(false) : look,
      );
    };
    const timer = setTimeout(() => {
      if (!line.current) return;
      setWords(line.current.textContent);
      setReading(true);
      frame = requestAnimationFrame(look);
    }, 250);
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
    };
  }, [waiting]);

  return (
    <Wait.Provider value={{ attach, words, reading }}>{children}</Wait.Provider>
  );
}

export function Preparing({ children }: { children: string }) {
  const { attach, words } = useContext(Wait);
  return (
    <p
      ref={attach}
      data-part="tr-note"
      data-late={words === null ? "" : undefined}
      role="status"
    >
      {words ?? children}
    </p>
  );
}

/** A failed draw ends the same wait as a playable task. Display and input
 * use the same result. Time spent reading is not answer time. */
export function useTask<T, E>(drawn: T | null, error: E | null) {
  const { reading } = useContext(Wait);
  const held = useRef(false);
  useLayoutEffect(() => {
    if (reading && drawn !== null) held.current = true;
    if (reading || !held.current) return;
    held.current = false;
    if (drawn && typeof drawn === "object" && "shownAt" in drawn)
      drawn.shownAt = performance.now();
  }, [reading, drawn]);
  return reading ? ([null, null] as const) : ([drawn, error] as const);
}

export function useAfterLine<T>(value: T | null): T | null {
  return useTask(value, null)[0];
}
