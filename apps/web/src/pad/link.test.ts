import { expect, test, vi } from "vitest";
import { PadLink } from "./link";

test("reconnect retires old packets and tolerates malformed frames", () => {
  vi.useFakeTimers();
  const sockets: Fake[] = [];
  class Fake {
    onmessage?: (e: { data: string }) => void;
    onclose?: (e: { code: number }) => void;
    constructor() {
      sockets.push(this);
    }
    close() {}
  }
  vi.stubGlobal("location", { hostname: "example.invalid" });
  vi.stubGlobal("WebSocket", Fake);
  const receive = vi.fn();
  const link = new PadLink("computer", "token", "ABC234", () => {}, receive);
  try {
    const first = sockets[0];
    first?.onmessage?.({ data: '{"type":"peer","connected":true}' });
    first?.onclose?.({ code: 1006 });
    vi.advanceTimersByTime(401);
    expect(sockets).toHaveLength(2);
    const result = JSON.stringify({
      type: "stop",
      seq: 2,
      attempt: 1,
      timeMs: 11000,
      inspectionMs: null,
    });
    first?.onmessage?.({ data: result });
    sockets[1]?.onmessage?.({ data: result });
    expect(receive).toHaveBeenCalledTimes(1);
    for (const data of ["{", "null", '{"type":"peer","connected":"no"}'])
      sockets[1]?.onmessage?.({ data });
    expect(receive).toHaveBeenCalledTimes(1);
    expect(link.state.status).toBe("dropped");
  } finally {
    link.close();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});
