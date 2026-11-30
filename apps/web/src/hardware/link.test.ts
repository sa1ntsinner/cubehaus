import { expect, test } from "vitest";
import { failureStatus } from "./link";

const failure = (name: string, message = "") =>
  Object.assign(new Error(message), { name });

test("a failed connection always has something to say", () => {
  expect(failureStatus("stackmat", failure("NotAllowedError"))).toBe("denied");
  expect(failureStatus("stackmat", failure("NotFoundError"))).toBe("noInput");
  expect(failureStatus("stackmat", failure("NotSupportedError"))).toBe(
    "unsupported",
  );
  expect(failureStatus("stackmat", failure("NotReadableError"))).toBe("busy");
  expect(failureStatus("stackmat", failure("OverconstrainedError"))).toBe(
    "noInput",
  );
  expect(
    failureStatus(
      "bluetooth",
      failure("NotFoundError", "User cancelled the requestDevice() chooser."),
    ),
  ).toBe("notChosen");
  expect(
    failureStatus(
      "bluetooth",
      failure("NotFoundError", "Bluetooth adapter not available."),
    ),
  ).toBe("failed");
});
