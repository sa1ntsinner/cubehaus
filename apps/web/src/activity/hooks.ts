import type { ActivityStore } from "@cubehaus/storage";
import { useEffect, useLayoutEffect } from "react";
import { type ActivityRecorder, activityScreen } from "./recorder";

/** The recorder follows the page, the open database and the route (App). */
export function useActivityRoute(
  activity: ActivityRecorder,
  db: ActivityStore | undefined,
  route: string,
  event: string | null,
) {
  useLayoutEffect(() => activity.mount(), [activity]);
  useEffect(() => {
    void activity.connect(db).catch(() => {});
  }, [activity, db]);
  useLayoutEffect(() => {
    activity.screen(activityScreen(route, event));
  }, [activity, route, event]);
}

/** The timer's phase, and a drill on the timer as its own section (TimerPage). */
export function useTimerActivity(
  activity: ActivityRecorder,
  {
    drill,
    awake,
    event,
    phase,
    inspectionStartedAt,
  }: {
    drill: boolean;
    awake: boolean;
    event: string;
    phase: string;
    inspectionStartedAt: number | null;
  },
) {
  useLayoutEffect(() => {
    if (drill && awake) return activity.override({ section: "drill", event });
  }, [activity, awake, drill, event]);
  useLayoutEffect(() => {
    activity.timing("timer", { phase, inspectionStartedAt });
  }, [activity, phase, inspectionStartedAt]);
}
