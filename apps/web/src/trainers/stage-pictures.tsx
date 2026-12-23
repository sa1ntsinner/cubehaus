import {
  CaseDiagram,
  SlotDiagram,
  TwoDiagram,
} from "../scramble/TrainingDiagrams";

/** The last layer of a T perm, of a Sune and of a CLL, as Algorithms draws them. */
const PLL_T = "UUUUUUUUUBBLFRBLFFRLR";
const OLL_SUNE = "FULUUUUUBRRURBUBLULFF";
/** The cross as it is planned: its own side up, each edge on its centre. */
const CROSS = "xDxDDDxDxxFxxLxxBxxRx";
/** A pair over its open slot, the rest of the first two layers solved. */
const PAIR = "xxRxxxxFxxRxFFxFFxxxFxRRxRR";
const CLL = "ULUBFURBFRLU";

/** The picture a step of the solve is known by, the same wherever the step is named. */
export function StagePicture({
  stage,
  faces,
}: {
  stage: "cross" | "f2l" | "pll" | "oll" | "more" | "slow";
  /** The colours as the person holds the cube. */
  faces?: Record<string, string> | undefined;
}) {
  switch (stage) {
    case "cross":
      return (
        <CaseDiagram stickers={CROSS} faces={faces} orientationOnly={false} />
      );
    case "f2l":
      return <SlotDiagram stickers={PAIR} faces={faces} />;
    case "pll":
      return (
        <CaseDiagram stickers={PLL_T} faces={faces} orientationOnly={false} />
      );
    case "oll":
      return <CaseDiagram stickers={OLL_SUNE} faces={faces} orientationOnly />;
    case "more":
      return <TwoDiagram stickers={CLL} faces={faces} />;
    case "slow":
      return <Beat />;
  }
}

/** The metronome: even beats, the one sounding now taller than the rest. */
const Beat = () => (
  <svg viewBox="0 0 40 40" aria-hidden="true" data-part="practice-beat">
    {[4, 12, 20, 28, 36].map((x, at) => (
      <rect
        key={x}
        x={x - 1.5}
        y={at === 2 ? 6 : 14}
        width="3"
        height={at === 2 ? 28 : 12}
        rx="1.5"
      />
    ))}
  </svg>
);
