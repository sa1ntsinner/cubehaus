import { inspectionPenalty, type Solve } from "@cubehaus/core";
import type { PhoneMessage } from "./protocol";

export function finishPhoneSolve(
  start: Pick<Solve, "id" | "sessionId" | "event" | "scramble" | "startedAt">,
  result: Extract<PhoneMessage, { type: "stop" }>,
): Solve {
  const { timeMs, inspectionMs } = result;
  return {
    ...start,
    timeMs,
    inspectionMs,
    ...inspectionPenalty(
      inspectionMs === null ? null : Math.floor(inspectionMs / 10) * 10,
    ),
    comment: null,
    input: "touch",
  };
}
