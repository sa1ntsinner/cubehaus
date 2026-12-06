/**
 * Cutting a chosen picture to the square a profile photo is: drag to move it, pinch,
 * scroll or the slider to zoom, the arrow keys and + − from a keyboard. The picture
 * always covers the circle. What leaves here is 256 px square and about 60 KB at most,
 * made on the device: the original never goes anywhere.
 */
import {
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { SocialError } from "./client";
import type { SocialWords } from "./words";

export const PHOTO_SIDE = 256;
export const PHOTO_BYTES = 60_000;
const MOST = 5;

type Frame = { scale: number; x: number; y: number };

/** The frame kept inside its limits: the picture never leaves a gap in the square. */
export function clampFrame(
  frame: Frame,
  picture: { width: number; height: number },
  stage: number,
): Frame {
  const least = stage / Math.min(picture.width, picture.height);
  const scale = Math.min(Math.max(frame.scale, least), least * MOST);
  const roomX = Math.max(0, (picture.width * scale - stage) / 2);
  const roomY = Math.max(0, (picture.height * scale - stage) / 2);
  return {
    scale,
    x: Math.min(Math.max(frame.x, -roomX), roomX),
    y: Math.min(Math.max(frame.y, -roomY), roomY),
  };
}

/** The square of the picture, in its own pixels, that the frame shows. */
export function cropRect(
  frame: Frame,
  picture: { width: number; height: number },
  stage: number,
) {
  const side = stage / frame.scale;
  return {
    x: picture.width / 2 - frame.x / frame.scale - side / 2,
    y: picture.height / 2 - frame.y / frame.scale - side / 2,
    side,
  };
}

function encoded(canvas: HTMLCanvasElement, type: string, quality: number) {
  return new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, type, quality),
  );
}

/** The cut picture as a small WebP, or a JPEG where the browser cannot write WebP. */
export async function photoFile(
  image: HTMLImageElement,
  rect: { x: number; y: number; side: number },
): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = PHOTO_SIDE;
  canvas.height = PHOTO_SIDE;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("no canvas");
  context.imageSmoothingQuality = "high";
  let drawn = false;
  // The browser's own resampler reduces a large photo far better than one canvas step.
  if (typeof createImageBitmap === "function")
    try {
      const bitmap = await createImageBitmap(
        image,
        Math.round(rect.x),
        Math.round(rect.y),
        Math.max(1, Math.round(rect.side)),
        Math.max(1, Math.round(rect.side)),
        {
          resizeWidth: PHOTO_SIDE,
          resizeHeight: PHOTO_SIDE,
          resizeQuality: "high",
        },
      );
      context.drawImage(bitmap, 0, 0);
      bitmap.close();
      drawn = true;
    } catch {
      /* Drawn the plain way below. */
    }
  if (!drawn)
    context.drawImage(
      image,
      rect.x,
      rect.y,
      rect.side,
      rect.side,
      0,
      0,
      PHOTO_SIDE,
      PHOTO_SIDE,
    );
  let smallest: Blob | null = null;
  for (const type of ["image/webp", "image/jpeg"])
    for (const quality of [0.86, 0.76, 0.66, 0.55, 0.42, 0.3]) {
      const blob = await encoded(canvas, type, quality);
      // A browser that cannot write the type answers with another: try the next type.
      if (!blob || blob.type !== type) break;
      if (blob.size <= PHOTO_BYTES) return blob;
      if (!smallest || blob.size < smallest.size) smallest = blob;
    }
  if (!smallest) throw new Error("no encoder");
  return smallest;
}

/**
 * Why a file picked for a photo will not do, before anything opens: not a picture by what
 * the system calls it, or empty. Null when it may be one; whether it is, `decodes` tells.
 */
export function photoProblem(file: { type: string; size: number }) {
  if (file.size === 0) return "photo_form";
  if (file.type && !file.type.startsWith("image/")) return "photo_type";
  return null;
}

/** Whether this browser can show the picture (a HEIC, say, it may not). */
export async function decodes(file: Blob) {
  const address = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = address;
    await image.decode();
    return image.naturalWidth > 0 && image.naturalHeight > 0;
  } catch {
    return false;
  } finally {
    URL.revokeObjectURL(address);
  }
}

export function PhotoCrop({
  file,
  words,
  onDone,
  onCancel,
}: {
  file: Blob;
  words: SocialWords;
  onDone(photo: Blob): Promise<void>;
  onCancel(): void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const [address] = useState(() => URL.createObjectURL(file));
  useEffect(() => () => URL.revokeObjectURL(address), [address]);
  const [picture, setPicture] = useState<{
    width: number;
    height: number;
  } | null>(null);
  const [stage, setStage] = useState(0);
  const [frame, setFrame] = useState<Frame>({ scale: 0, x: 0, y: 0 });
  const [busy, setBusy] = useState(false);
  // What went wrong, as an error code: the picture, or sending it.
  const [failed, setFailed] = useState<string | null>(null);

  useLayoutEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    const measure = () => setStage(stageRef.current?.clientWidth ?? 0);
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);
  // A new stage size or picture: the frame is kept inside its limits.
  useLayoutEffect(() => {
    if (picture && stage) setFrame((was) => clampFrame(was, picture, stage));
  }, [picture, stage]);

  const least =
    picture && stage ? stage / Math.min(picture.width, picture.height) : 0;
  const move = (change: (was: Frame) => Frame) => {
    if (picture && stage)
      setFrame((was) => clampFrame(change(was), picture, stage));
  };
  /** Zooms by `factor`, keeping the point at (px, py) from the stage's centre in place. */
  const zoom = (factor: number, px = 0, py = 0) =>
    move((was) => {
      const scale = Math.min(Math.max(was.scale * factor, least), least * MOST);
      const real = scale / was.scale;
      return {
        scale,
        x: px - (px - was.x) * real,
        y: py - (py - was.y) * real,
      };
    });

  // Fingers on the stage: one moves the picture with it, two pinch.
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const centre = (event: { clientX: number; clientY: number }) => {
    const box = stageRef.current?.getBoundingClientRect();
    return box
      ? {
          x: event.clientX - box.left - box.width / 2,
          y: event.clientY - box.top - box.height / 2,
        }
      : { x: 0, y: 0 };
  };
  const down = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, centre(event));
  };
  const drag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const before = pointers.current.get(event.pointerId);
    if (!before) return;
    const now = centre(event);
    const others = [...pointers.current].filter(
      ([id]) => id !== event.pointerId,
    );
    pointers.current.set(event.pointerId, now);
    const other = others[0]?.[1];
    if (!other) {
      move((was) => ({
        ...was,
        x: was.x + now.x - before.x,
        y: was.y + now.y - before.y,
      }));
      return;
    }
    const span = (a: { x: number; y: number }) =>
      Math.hypot(a.x - other.x, a.y - other.y);
    const middle = { x: (now.x + other.x) / 2, y: (now.y + other.y) / 2 };
    const was = { x: (before.x + other.x) / 2, y: (before.y + other.y) / 2 };
    if (span(before) > 0) zoom(span(now) / span(before), middle.x, middle.y);
    move((frame) => ({
      ...frame,
      x: frame.x + middle.x - was.x,
      y: frame.y + middle.y - was.y,
    }));
  };
  const up = (event: ReactPointerEvent<HTMLDivElement>) => {
    pointers.current.delete(event.pointerId);
  };
  // The wheel zooms on the point under the pointer; it must not scroll the page.
  useEffect(() => {
    const element = stageRef.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const at = centre(event);
      zoom(
        Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.0022)),
        at.x,
        at.y,
      );
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  });

  async function done() {
    const element = image.current;
    if (!element || !picture || !stage || busy) return;
    setBusy(true);
    setFailed(null);
    try {
      await onDone(await photoFile(element, cropRect(frame, picture, stage)));
    } catch (failure) {
      setFailed(failure instanceof SocialError ? failure.code : "photo_form");
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      data-part="photo-crop"
      aria-label={words.crop}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onCancel();
      }}
      onKeyDown={(event) => {
        // Escape is the crop's alone: a screen under it (Settings) must not close too.
        if (event.key === "Escape") {
          event.preventDefault();
          if (!busy) onCancel();
          return;
        }
        const step = event.shiftKey ? 40 : 10;
        const pan: Record<string, readonly [number, number]> = {
          ArrowLeft: [step, 0],
          ArrowRight: [-step, 0],
          ArrowUp: [0, step],
          ArrowDown: [0, -step],
        };
        const factor = { "+": 1.1, "=": 1.1, "-": 1 / 1.1 }[event.key];
        const shift = pan[event.key];
        const act = shift
          ? () =>
              move((was) => ({
                ...was,
                x: was.x + shift[0],
                y: was.y + shift[1],
              }))
          : factor
            ? () => zoom(factor)
            : null;
        // The slider keeps its own arrows.
        if (!act || (event.target as Element).tagName === "INPUT") return;
        event.preventDefault();
        act();
      }}
    >
      <div data-part="photo-crop-column">
        <div
          ref={stageRef}
          data-part="photo-crop-stage"
          data-ready={picture ? "" : undefined}
          onPointerDown={down}
          onPointerMove={drag}
          onPointerUp={up}
          onPointerCancel={up}
        >
          <img
            ref={image}
            src={address}
            alt=""
            draggable={false}
            onLoad={(event) => {
              const { naturalWidth: width, naturalHeight: height } =
                event.currentTarget;
              if (width && height) setPicture({ width, height });
              else setFailed("photo_form");
            }}
            onError={() => setFailed("photo_form")}
            // The picture's own size, placed by the frame: moved, never laid out again.
            style={
              picture
                ? {
                    width: picture.width,
                    height: picture.height,
                    transform: `translate(-50%, -50%) translate(${frame.x}px, ${frame.y}px) scale(${frame.scale})`,
                  }
                : undefined
            }
          />
          <span data-part="photo-crop-ring" aria-hidden="true" />
        </div>
        <input
          type="range"
          data-part="photo-crop-zoom"
          aria-label={words.zoom}
          min={0}
          max={1000}
          step={1}
          disabled={!picture || busy}
          value={
            least && frame.scale
              ? Math.round(
                  (Math.log(frame.scale / least) / Math.log(MOST)) * 1000,
                )
              : 0
          }
          onChange={(event) => {
            const wanted =
              least * MOST ** (Number(event.currentTarget.value) / 1000);
            if (frame.scale) zoom(wanted / frame.scale);
          }}
        />
        <p data-part="photo-crop-message" role="status">
          {failed ? words.error(failed) : ""}
        </p>
        <p data-part="photo-crop-actions">
          <button
            type="button"
            data-action="photo-use"
            disabled={!picture || busy}
            aria-busy={busy || undefined}
            onClick={() => void done()}
          >
            {words.usePhoto}
          </button>
          <button
            type="button"
            data-action="photo-cancel"
            disabled={busy}
            onClick={onCancel}
          >
            {words.cancel}
          </button>
        </p>
      </div>
    </dialog>
  );
}
