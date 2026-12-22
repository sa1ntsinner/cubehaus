import { expect, test } from "vitest";
import { addressIn } from "./cube-address";

test.each([
  "02:00:00:00:EE:FE",
  "02-00-00-00-ee-fe",
  "02000000eefe",
  "02 00 00 00 EE FE",
  "02.00.00.00.ee.fe",
  "0200.0000.eefe",
  "  02:00:00:00:EE:FE\n",
  "MAC address: 02:00:00:00:EE:FE (GANi4)",
  "MAC:02000000eefe",
  "MAC-адрес: 02-00-00-00-ee-fe",
  "UUID 6E400001-B5A3-F393-E0A9-E50E24DCCA9E, MAC: 02:00:00:00:EE:FE",
  "11:22:33:44:55:66 phone, cube MAC 02:00:00:00:EE:FE",
  "02:00:00:00:EE:FE, 02-00-00-00-ee-fe",
])("%s is read as the address", (text) =>
  expect(addressIn(text)).toBe("02:00:00:00:EE:FE"),
);

test.each([
  "",
  "EEFE",
  "GANi4_EEFE",
  "02:00:00:00:EE",
  "02:00:00:00:EE:FG",
  "02:00-00:00:EE:FE",
  "02:00:00:00:EE:FE1",
  "6E400001B5A3F393E0A9E50E24DCCA9E",
  "6E400001-B5A3-F393-E0A9-E50E24DCCA9E",
  "FF:02:00:00:00:EE:FE",
  "02:00:00:00:EE:FE:FF",
  "FF 02 00 00 00 EE FE",
  "0200.0000.eefe.abcd",
  "X02000000eefeZ",
  "02:00:00:00:EE:FEZ",
  "11:22:33:44:55:66, 02:00:00:00:EE:FE",
])("%s is no address", (text) => expect(addressIn(text)).toBeNull());
