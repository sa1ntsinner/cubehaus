import { expect, it } from "vitest";
import {
  formatOfficial,
  freshRecords,
  linkedWcaId,
  wcaPersonUrl,
} from "./wca-records";

function storage(values: Record<string, unknown>) {
  return {
    getItem: (key: string) =>
      key in values ? JSON.stringify(values[key]) : null,
  };
}

it("reads WCA values in their own units", () => {
  expect(formatOfficial("333", "single", 812)).toBe("8.12");
  expect(formatOfficial("333", "average", 1003)).toBe("10.03");
  expect(formatOfficial("666", "single", 10000)).toBe("1:40.00");
  expect(formatOfficial("333fm", "single", 27)).toBe("27");
  expect(formatOfficial("333fm", "average", 3033)).toBe("30.33");
  // 0DDTTTTTMM: 99 − 7 points, 3 412 s, 1 missed: 8/9 in 56:52.
  expect(formatOfficial("333mbf", "single", 920341201)).toBe("8/9 56:52");
});

it("finds the WCA ID of the remembered account and keeps records a day", () => {
  const account = {
    "cubehaus.account.v1": {
      methods: [
        { provider: "email" },
        { provider: "wca", wcaId: "2015ABCD01" },
      ],
    },
  };
  expect(linkedWcaId(storage(account))).toBe("2015ABCD01");
  expect(linkedWcaId(storage({}))).toBeNull();
  expect(
    linkedWcaId(
      storage({ "cubehaus.account.v1": { methods: [{ provider: "google" }] } }),
    ),
  ).toBeNull();
  const records = { "333": { single: 812 } };
  const cached = storage({
    "cubehaus.wca.v1": { wcaId: "2015ABCD01", at: 1000, records },
  });
  expect(freshRecords(cached, "2015ABCD01", 1000 + 3_600_000)).toEqual(records);
  expect(freshRecords(cached, "2015ABCD01", 1000 + 86_400_000)).toBeNull();
  expect(freshRecords(cached, "2016WXYZ02", 2000)).toBeNull();
  expect(freshRecords(cached, "2015ABCD01", 0)).toBeNull();
});

it("a WCA ID's page, on one event's results when one is named", () => {
  expect(wcaPersonUrl("2016ABCD01")).toBe(
    "https://www.worldcubeassociation.org/persons/2016ABCD01",
  );
  expect(wcaPersonUrl("2016ABCD01", "333oh")).toBe(
    "https://www.worldcubeassociation.org/persons/2016ABCD01?event=333oh",
  );
});
