import type { EventId } from "@cubehaus/core";
import { clockDials } from "@cubehaus/cube";
import type { FaceLetter } from "@cubehaus/cube/holding";
import {
  type CSSProperties,
  memo,
  type Ref,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { keepPressOnMovingControl } from "../input/moving-press";
import { setPart } from "../part-class";
import { Clock, type ClockState, clockBox } from "./Clock";
import { polygonPoints } from "./geometry";
import { PictureZoom, reducedMotion, type ZoomState } from "./PictureZoom";
import {
  cubeDrawing,
  cubeSizes,
  netFace,
  type TileDrawing,
  type Turn,
} from "./picture";
import { squareDrawing } from "./square1";

type PictureDrawing =
  | TileDrawing
  | { viewBox: typeof clockBox; clock: ClockState };
type StickerStyle = CSSProperties & { "--d": string };

export function Drawing({
  drawing,
  scramble,
  svgRef,
  sheen = true,
  faces,
}: {
  drawing: PictureDrawing;
  scramble: string;
  svgRef?: Ref<SVGSVGElement>;
  /**
   * The colour each face's letter stands for, when the scramble is written for the cube
   * as it is held while solving (`holdingFaces`): the picture is then the cube in that
   * hold. Cubes only; any other letter keeps its colour.
   */
  faces?: Readonly<Record<FaceLetter, FaceLetter>> | undefined;
  /** False where the sheen is drawn apart, over the picture (`Sheen`). */
  sheen?: boolean;
}) {
  const gradient = `picture-sheen-${useId()}`;
  return (
    <svg
      ref={svgRef}
      data-part="picture-drawing"
      viewBox={drawing.viewBox.join(" ")}
      role="img"
      aria-label={scramble}
    >
      {"clock" in drawing ? (
        <Clock clock={drawing.clock} />
      ) : (
        <>
          <defs>
            <linearGradient id={gradient} x1="0" y1="0" x2="0.35" y2="1">
              <stop offset="0" stopColor="#fff" stopOpacity="0.12" />
              <stop offset="0.45" stopColor="#fff" stopOpacity="0" />
              <stop offset="1" stopColor="#000" stopOpacity="0.08" />
            </linearGradient>
          </defs>
          {typeof drawing.body === "string" ? (
            <path data-part="picture-body" d={drawing.body} />
          ) : (
            <g
              data-part="picture-body"
              style={{ strokeWidth: drawing.body.seam }}
            >
              {drawing.body.outlines.map(({ id, points }) => (
                <polygon key={id} points={polygonPoints(points)} />
              ))}
            </g>
          )}
          {drawing.stickers.map(({ id, colour, path, delay }) => (
            <path
              key={id}
              data-sticker={
                faces && colour in faces ? faces[colour as FaceLetter] : colour
              }
              data-tile={id}
              d={path}
              style={{ "--d": `${delay}ms` } as StickerStyle}
            />
          ))}
          {sheen && (
            <g data-part="picture-sheen" fill={`url(#${gradient})`}>
              {drawing.stickers.map(({ id, path }) => (
                <path key={id} d={path} />
              ))}
            </g>
          )}
        </>
      )}
    </svg>
  );
}

/**
 * The tiles' sheen as a layer of its own over the picture. It is the same from one state
 * to the next, so while a finger walks the scramble it is drawn once and kept: WebKit
 * paints a 7×7's 294 shaded tiles again for every change in the drawing they lie in,
 * which cost a frame or two a move in the iPhone app (2026-11-30).
 */
const Sheen = memo(
  function Sheen({ viewBox, paths }: { viewBox: string; paths: string[] }) {
    const gradient = `picture-sheen-${useId()}`;
    return (
      <svg data-part="picture-sheen-layer" viewBox={viewBox} aria-hidden="true">
        <defs>
          <linearGradient id={gradient} x1="0" y1="0" x2="0.35" y2="1">
            <stop offset="0" stopColor="#fff" stopOpacity="0.12" />
            <stop offset="0.45" stopColor="#fff" stopOpacity="0" />
            <stop offset="1" stopColor="#000" stopOpacity="0.08" />
          </linearGradient>
        </defs>
        <g data-part="picture-sheen" fill={`url(#${gradient})`}>
          {paths.map((path) => (
            <path key={path} d={path} />
          ))}
        </g>
      </svg>
    );
  },
  (before, after) =>
    before.viewBox === after.viewBox &&
    before.paths.length === after.paths.length &&
    before.paths.every((path, index) => path === after.paths[index]),
);

async function otherDrawing(
  event: EventId,
  alg: string,
): Promise<PictureDrawing | null> {
  if (event === "clock")
    return { viewBox: clockBox, clock: await clockDials(alg) };
  if (event === "sq1") return squareDrawing(alg);
  const { flatDrawing } = await import("./flat");
  return flatDrawing(event, alg);
}

export function useDrawing(event: EventId, alg: string) {
  const size = cubeSizes[event];
  const net = useMemo(
    () => (size === undefined ? null : cubeDrawing(size, alg)),
    [size, alg],
  );
  const [loaded, setLoaded] = useState<PictureDrawing | null>(null);
  useEffect(() => {
    if (size !== undefined) return;
    let current = true;
    void otherDrawing(event, alg).then(
      (drawing) => {
        if (current) setLoaded(drawing);
      },
      () => {
        // A failed drawing leaves the timer and the last successful picture usable.
      },
    );
    return () => {
      current = false;
    };
  }, [event, alg, size]);
  return net ?? loaded;
}

const SVG = "http://www.w3.org/2000/svg";
/** A quarter turn, and a half: brisk, most of the way in the first third. */
const TURN_MS = 200;
const HALF_TURN_MS = 260;

/**
 * One move on or back under a finger: the face turns into its new state over the core,
 * above its neighbours, while the strips beside it change colour in place. Drawn as a
 * copy over the picture, which already shows the new state, and gone when it has turned.
 */
function playTurn(svg: SVGSVGElement, size: number, turn: Turn) {
  svg.querySelector('[data-part="picture-turn"]')?.remove();
  const face = netFace(size, turn.face);
  if (!face || typeof svg.animate !== "function") return;
  const path = (name: string) => {
    const one = document.createElementNS(SVG, "path");
    one.setAttribute("d", face.body);
    setPart(one, name);
    return one;
  };
  const group = document.createElementNS(SVG, "g");
  setPart(group, "picture-turn");
  group.setAttribute("aria-hidden", "true");
  const layer = document.createElementNS(SVG, "g");
  setPart(layer, "picture-layer");
  layer.append(path("picture-body"));
  const tiles = [...svg.querySelectorAll<SVGPathElement>("[data-sticker]")];
  const sheens = svg.querySelector('[data-part="picture-sheen"]');
  const sheen = sheens?.cloneNode(false) as SVGGElement | undefined;
  for (const [index, tile] of tiles.entries()) {
    if (!tile.dataset.tile?.startsWith(`${turn.face}-`)) continue;
    layer.append(tile.cloneNode(false));
    const shine = sheens?.children[index];
    if (shine) sheen?.append(shine.cloneNode(false));
  }
  if (sheen) layer.append(sheen);
  layer.style.transformOrigin = `${face.cx}px ${face.cy}px`;
  // The well the layer turns in: the core, over the tiles that have already changed.
  group.append(path("picture-body"), layer);
  svg.append(group);
  const half = Math.abs(turn.quarters) === 2;
  const spin = layer.animate(
    [
      { transform: `rotate(${-90 * turn.quarters}deg)` },
      { transform: "rotate(0deg)" },
    ],
    {
      duration: half ? HALF_TURN_MS : TURN_MS,
      easing: "cubic-bezier(0.23, 1, 0.32, 1)",
    },
  );
  const done = () => group.remove();
  spin.finished.then(done, done);
}

export function Picture({
  event,
  scramble,
  alg,
  stepping,
  preview,
  touch = false,
  turn,
  buttonRef,
  lineRef,
  label,
  closeLabel = "Close",
  closeWord = "Close",
  zoom,
  onOpen,
  onClosed,
  size = 100,
  faces,
}: {
  event: EventId;
  scramble: string;
  alg: string;
  /** The colours held while solving, for a drill written in that hold (`Drawing`). */
  faces?: Readonly<Record<FaceLetter, FaceLetter>> | undefined;
  /** The picture follows a pointer or a finger; `jump`: at once, with no fade at all. */
  stepping: boolean | "jump";
  /** A move is being read, outside the full-size picture. */
  preview: boolean;
  /** A finger is walking the scramble, or its step still stands. */
  touch?: boolean;
  /** Under a finger, one move on or back: its face turns (a new `id` is a new turn). */
  turn?: (Turn & { id: number }) | undefined;
  buttonRef: Ref<HTMLButtonElement>;
  lineRef: RefObject<HTMLParagraphElement | null>;
  label: string;
  closeLabel?: string;
  closeWord?: string;
  zoom: ZoomState;
  onOpen: () => void;
  onClosed: () => void;
  /** The picture's size in percent (view-size.ts). */
  size?: number;
}) {
  const source = useRef<SVGSVGElement>(null);
  const drawing = useDrawing(event, alg);
  const turnId = turn?.id;
  // biome-ignore lint/correctness/useExhaustiveDependencies: one id is one turn.
  useLayoutEffect(() => {
    const svg = source.current;
    const size = cubeSizes[event];
    if (!svg || !turn || size === undefined) {
      svg?.querySelector('[data-part="picture-turn"]')?.remove();
      return;
    }
    if (reducedMotion()) {
      svg.querySelector('[data-part="picture-turn"]')?.remove();
      return;
    }
    playTurn(svg, size, turn);
  }, [turnId]);
  // Under a finger the picture changes many times a second: its sheen stands apart.
  const apart = touch && drawing !== null && "stickers" in drawing;
  // Exactly over the drawing, wherever the layout put it: measured, not laid out again
  // (WebKit and Chromium place an absolute svg of automatic width differently). Both
  // boxes are read at one moment, so the flight the picture may be in cancels out.
  useLayoutEffect(() => {
    const svg = source.current;
    const button = svg?.parentElement;
    const layer = button?.querySelector<SVGSVGElement>(
      '[data-part="picture-sheen-layer"]',
    );
    if (!apart || !svg || !button || !layer) return;
    const outer = button.getBoundingClientRect();
    const inner = svg.getBoundingClientRect();
    // The button's own width, before any transform and unrounded.
    const own = Number.parseFloat(getComputedStyle(button).width);
    const scale = own > 0 ? outer.width / own : 1;
    if (!(scale > 0)) return;
    layer.style.left = `${(inner.left - outer.left) / scale}px`;
    layer.style.top = `${(inner.top - outer.top) / scale}px`;
    layer.style.width = `${inner.width / scale}px`;
    layer.style.height = `${inner.height / scale}px`;
  }, [apart]);
  const aspect = drawing ? drawing.viewBox[2] / drawing.viewBox[3] : null;
  useLayoutEffect(() => {
    const art = source.current?.parentElement;
    const button = art?.parentElement;
    if (!preview || !art || !button || aspect === null) return;

    const fit = () => {
      // The button keeps the same box while the drawing scales.
      const home = button.getBoundingClientRect();
      if (!home.width || !home.height) return;
      const line = lineRef.current?.getBoundingClientRect();
      const growLeft = window.innerWidth - home.left < home.right;
      const main = button.closest("main");
      const file = main
        ?.querySelector(':scope > [data-part="file"]:has([data-solve-id])')
        ?.getBoundingClientRect();
      // On a portrait phone the recent times stand immediately beside the net.
      const rightLimit =
        file &&
        file.left >= home.right &&
        file.bottom > home.top - home.height * 0.75
          ? file.left - 8
          : window.innerWidth;
      const across = growLeft ? home.right : rightLimit - home.left;
      const width = Math.min(home.width * 1.75, across);
      const left = growLeft ? home.right - width : home.left;
      const right = growLeft ? home.right : home.left + width;
      const topLimit =
        line &&
        line.bottom <= home.top &&
        line.left < right &&
        line.right > left
          ? line.bottom + 8
          : 0;
      const up = home.bottom - topLimit;
      const footer = main?.querySelector("footer")?.getBoundingClientRect();
      const down =
        Math.min(window.innerHeight, footer?.top ?? Infinity) - home.top;
      const growDown = up < home.height * 1.75 && down > up;
      const vertical = growDown ? down : up;
      art.style.setProperty(
        "--preview-scale",
        String(
          Math.max(
            1,
            Math.min(1.75, across / home.width, vertical / home.height),
          ),
        ),
      );
      art.style.setProperty(
        "--preview-origin",
        `${growLeft ? "right" : "left"} ${growDown ? "top" : "bottom"}`,
      );
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(button);
    window.addEventListener("resize", fit);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", fit);
    };
  }, [aspect, lineRef, preview]);
  if (drawing === null) return null;
  const [, , width, height] = drawing.viewBox;

  return (
    <>
      <figure
        data-part="scramble-picture"
        data-size-part="picture"
        data-size={size}
        data-event={event}
        data-no-timer
        data-preview={preview ? "" : undefined}
        data-stepping={stepping === "jump" ? "jump" : stepping ? "" : undefined}
        // The drawing shrinks back from a move's preview over 200 ms, out from under a
        // press that went down on it: the press still enlarges (monkey seed 74210).
        onPointerDownCapture={keepPressOnMovingControl}
      >
        <button
          ref={buttonRef}
          type="button"
          data-action="picture-enlarge"
          aria-label={label}
          aria-expanded={zoom === "open"}
          onClick={onOpen}
        >
          <span data-part="picture-art" draggable={false}>
            <Drawing
              drawing={drawing}
              scramble={scramble}
              svgRef={source}
              sheen={!apart}
              faces={faces}
            />
            {apart && "stickers" in drawing && (
              <Sheen
                viewBox={drawing.viewBox.join(" ")}
                paths={drawing.stickers.map(({ path }) => path)}
              />
            )}
          </span>
        </button>
      </figure>
      {zoom !== null && (
        <PictureZoom
          source={source}
          line={lineRef}
          aspect={width / height}
          label={label}
          closeLabel={closeLabel}
          closeWord={closeWord}
          closing={zoom === "closing"}
          onClosed={onClosed}
        >
          <Drawing drawing={drawing} scramble={scramble} faces={faces} />
        </PictureZoom>
      )}
    </>
  );
}
