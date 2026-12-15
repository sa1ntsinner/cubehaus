/**
 * How the first solve insert goes wrong under test: `fail` rejects it as a broken
 * database would, `hang` never sends it, `unanswered` sends it and drops the answer
 * (written, never told). `?dbWrite=` in a test-hook build.
 */
export type SolveWriteFault = "fail" | "hang" | "unanswered";

export function readTestHooks(search: string): {
  delay: number;
  drop: boolean;
  write?: SolveWriteFault;
} {
  if (import.meta.env.VITE_TEST_HOOKS !== "1") return { delay: 0, drop: false };
  const params = new URLSearchParams(search);
  const delay = Number(params.get("dbDelay"));
  const write = params.get("dbWrite");
  return {
    delay: Number.isFinite(delay) && delay > 0 ? delay : 0,
    drop: params.get("dbDrop") === "1",
    ...((write === "fail" || write === "hang" || write === "unanswered") && {
      write,
    }),
  };
}
