import { expect, it } from "vitest";
import { givenByApp, kindOf, nameOf } from "./device-name";

const agents = {
  macSafari:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15",
  macChrome:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
  windowsEdge:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0",
  windowsFirefox:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0",
  iPhone:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1",
  android:
    "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36",
  linux:
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
};

it("names a device by its platform, a computer's browser with it", () => {
  expect(nameOf({ userAgent: agents.macSafari })).toBe("Mac · Safari");
  expect(nameOf({ userAgent: agents.macChrome })).toBe("Mac · Chrome");
  expect(nameOf({ userAgent: agents.windowsEdge })).toBe("Windows PC · Edge");
  expect(nameOf({ userAgent: agents.windowsFirefox })).toBe(
    "Windows PC · Firefox",
  );
  expect(nameOf({ userAgent: agents.iPhone })).toBe("iPhone");
  expect(nameOf({ userAgent: agents.android })).toBe("Android");
  expect(nameOf({ userAgent: agents.linux })).toBe("Linux · Chrome");
  // iPadOS reports itself as a Mac; its touch screen gives it away.
  expect(nameOf({ userAgent: agents.macSafari, maxTouchPoints: 5 })).toBe(
    "iPad",
  );
  // In the desktop app the browser is not worth saying.
  expect(nameOf({ userAgent: agents.macSafari }, true)).toBe("Mac");
  expect(nameOf({ userAgent: "curl/8" })).toBe("Web");
  expect(kindOf({ userAgent: agents.iPhone })).toBe("phone");
  expect(kindOf({ userAgent: agents.windowsEdge })).toBe("computer");
});

it("corrects names the app gave, never one the person typed", () => {
  for (const name of ["PC", "Web", "Mac", "Windows", "Mac · Safari", "iPhone"])
    expect(givenByApp(name)).toBe(true);
  for (const name of ["Office Mac", "PC at the club", "Мой ноутбук"])
    expect(givenByApp(name)).toBe(false);
});
