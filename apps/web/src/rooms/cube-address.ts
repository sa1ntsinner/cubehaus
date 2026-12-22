import { ganMac } from "@cubehaus/hardware";

const UUID =
  /(?<![\p{L}\p{N}])[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}(?![\p{L}\p{N}])/giu;
/** Six bytes with one separator throughout, or none, or three groups of four digits. */
const ADDRESS =
  /(?<![\p{L}\p{N}])(?:[\da-f]{2}([:\-. ]?)(?:[\da-f]{2}\1){4}[\da-f]{2}|[\da-f]{4}\.[\da-f]{4}\.[\da-f]{4})(?![\p{L}\p{N}])/giu;
/** More bytes on either side: a longer list, of which six are no address. */
const BYTES_BEFORE = /(?<![\p{L}\p{N}])[\da-f]{2,}[:\-. ]$/iu;
const BYTES_AFTER = /^[:\-. ][\da-f]{2,}(?![\p{L}\p{N}])/iu;
const LABEL = /(?<![\p{L}\p{N}])mac(?:[ -]?(?:address|адрес))?\s*[:=]?\s*$/iu;

/**
 * The address in what a person pastes: six bytes with colons, hyphens, dots, spaces or
 * nothing between them, whatever words stand around. Null while there is none, and where
 * there are several and no one of them is called the MAC: a wrong one is never guessed.
 */
export function addressIn(text: string): string | null {
  const plain = text.replace(UUID, "|");
  const found = new Set<string>();
  const named = new Set<string>();
  for (const match of plain.matchAll(ADDRESS)) {
    const before = plain.slice(0, match.index);
    const after = plain.slice(match.index + match[0].length);
    if (BYTES_BEFORE.test(before) || BYTES_AFTER.test(after)) continue;
    const mac = ganMac(match[0].replace(/[^\da-f]/gi, ""));
    if (!mac) continue;
    found.add(mac);
    if (LABEL.test(before)) named.add(mac);
  }
  const [only] = named.size > 0 ? named : found;
  return only && (named.size || found.size) === 1 ? only : null;
}
