import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseSync } from "vite";
import { expect, test } from "vitest";
import { withHooks } from ".";
import { hooksAsClasses } from "./stylesheet";

test("a selector's hooks become classes; anything else stays an attribute", () => {
  expect(
    hooksAsClasses(
      'main:has(> [data-part="time"]) > button[data-action="undo"]:not([data-part="a-1"])[data-event="333"]',
    ),
  ).toBe(
    'main:has(> .part-time) > button.act-undo:not(.part-a-1)[data-event="333"]',
  );
  for (const kept of ['[data-action^="scramble-"]', "[data-part]", "main"])
    expect(hooksAsClasses(kept)).toBe(kept);
});

test("an element gets a class for each hook and keeps its own; a component gets none", () => {
  expect(withHooks("p", { "data-part": "time", "data-action": "go" })).toEqual({
    "data-part": "time",
    "data-action": "go",
    className: "part-time act-go",
  });
  expect(withHooks("p", { "data-part": "time", className: "mine" })).toEqual({
    "data-part": "time",
    className: "mine part-time",
  });
  const plain = { id: "x", "data-part": undefined };
  expect(withHooks("p", plain)).toBe(plain);
  const given = { "data-part": "time" };
  expect(withHooks(() => null, given)).toBe(given);
});

type Tree = { type: string; [key: string]: unknown };
const HOOK_NAME = /^data-(part|action)$/;
/** Markup in a string: the hook as an attribute, not a selector's `[data-part="…"]`. */
const MARKUP = /(^|[^[\w-])data-(part|action)\s*=/;
/** What a member or a key is called, written plainly or in brackets. */
const nameOf = (key: Tree): string =>
  String(key.type === "Identifier" ? key.name : (key.value ?? ""));

/** Where a source names a part without its class: each place's own words. */
function namedByHand(code: string): string[] {
  const found: string[] = [];
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const each of node) walk(each);
      return;
    }
    if (!node || typeof (node as Tree).type !== "string") return;
    const tree = node as Tree;
    const say = () =>
      found.push(code.slice(tree.start as number, tree.end as number));
    if (tree.type === "Literal" && MARKUP.test(String(tree.value))) say();
    if (tree.type === "TemplateElement")
      if (MARKUP.test((tree.value as { raw: string }).raw)) say();
    if (tree.type === "AssignmentExpression") {
      const to = tree.left as Tree;
      const of = to.object as Tree | undefined;
      if (
        to.type === "MemberExpression" &&
        of?.type === "MemberExpression" &&
        nameOf(of.property as Tree) === "dataset" &&
        /^(part|action)$/.test(nameOf(to.property as Tree))
      )
        say();
    }
    if (tree.type === "CallExpression") {
      const callee = tree.callee as Tree;
      const called = nameOf(
        callee.type === "MemberExpression" ? (callee.property as Tree) : callee,
      );
      const [first, second] = tree.arguments as Tree[];
      // React's own two make an element past the runtime that adds the classes.
      const hooked =
        called === "setAttribute"
          ? first !== undefined && HOOK_NAME.test(nameOf(first))
          : /^(createElement|cloneElement)$/.test(called) &&
            second?.type === "ObjectExpression" &&
            (second.properties as Tree[]).some(
              ({ key }) => key && HOOK_NAME.test(nameOf(key as Tree)),
            );
      if (hooked) say();
    }
    for (const each of Object.values(tree)) walk(each);
  };
  walk(parseSync("part.tsx", code).program);
  return found;
}

test("a part named by hand is found however it is written", () => {
  for (const bad of [
    'box.dataset.part = "time";',
    'box.dataset["action"] = "go";',
    'box.setAttribute("data-part", "time");',
    "box.setAttribute('data-action', 'go');",
    `box.innerHTML = '<p data-part="time"></p>';`,
    'box.innerHTML = "<p class=a data-part=time></p>";',
    // biome-ignore lint/suspicious/noTemplateCurlyInString: it is source to be read.
    'box.innerHTML = `<p class="${a}" data-action="go"></p>`;',
    'createElement("p", { "data-part": "time" });',
    'React.cloneElement(made, { "data-action": "go" });',
  ])
    expect(namedByHand(bad), bad).toHaveLength(1);
  for (const good of [
    'const a = <p data-part="time" />;',
    `box.querySelector('[data-part="time"]');`,
    'box.closest(`main > [data-action="go"]:not([data-part="time"])`);',
    'if (box.dataset.part === "time") go();',
    'setPart(box, "time");',
    'createElement("p", { title: "time" });',
  ])
    expect(namedByHand(good), good).toEqual([]);
});

// The built styles look for the class, so an element named by hand without it is drawn
// without its styles.
test("nothing in the app names a part by hand past setPart", () => {
  const root = join(import.meta.dirname, "..");
  const byHand = (readdirSync(root, { recursive: true }) as string[])
    .filter(
      (name) =>
        /\.tsx?$/.test(name) &&
        !/\.test\.tsx?$/.test(name) &&
        !name.startsWith("part-class"),
    )
    .flatMap((name) => {
      const code = readFileSync(join(root, name), "utf8");
      return /data-(part|action)|dataset/.test(code)
        ? namedByHand(code).map((each) => `${name}: ${each}`)
        : [];
    });
  expect(byHand).toEqual([]);
});
