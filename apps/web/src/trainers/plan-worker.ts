/// <reference lib="webworker" />
import { handlePlan, type PlanMessage } from "./plan-work";

/** Scrambles for a level and their cross and xcross answers; the tables are kept. */
self.onmessage = ({ data }: MessageEvent<PlanMessage>) => {
  self.postMessage(handlePlan(data));
};
