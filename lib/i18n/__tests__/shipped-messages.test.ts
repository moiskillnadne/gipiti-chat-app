/**
 * Keeps a text from getting lost: the browser gets `messages/ru.json` only, so
 * whoever reads a text of `messages/ru.server.json` has to use
 * `lib/i18n/server-translate` and must never reach the browser.
 */
import { readFileSync } from "node:fs";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { messages } from "@/lib/i18n/dictionary";
import type { MessageDictionary } from "@/lib/i18n/format";
import { serverMessages } from "@/lib/i18n/server-dictionary";
import server from "@/messages/ru.server.json" with { type: "json" };
import {
  readSourceModules,
  type SourceModule,
  stripSourceExtension,
} from "@/tests/architecture/import-graph";
import { isTestFile } from "@/tests/architecture/rules";

const CLIENT_TRANSLATE = "lib/i18n/translate";
const SERVER_MODULES = [
  "lib/i18n/server-translate",
  "lib/i18n/server-dictionary",
  "messages/ru.server.json",
  "messages/ru.server",
];

const TRAILING_DOT = /\.$/;

const listPaths = (node: MessageDictionary, prefix = ""): string[] =>
  Object.entries(node).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return typeof value === "object"
      ? listPaths(value as MessageDictionary, path)
      : [path];
  });

/** Every text the browser does not get. */
const SERVER_ONLY_KEYS = listPaths(server);

const lookup = (dictionary: MessageDictionary, path: string): unknown =>
  path
    .split(".")
    .reduce<unknown>(
      (node, segment) =>
        node && typeof node === "object"
          ? (node as MessageDictionary)[segment]
          : undefined,
      dictionary
    );

/** Every string written in a file, template heads included. */
const listStrings = (path: string): string[] => {
  const sourceFile = ts.createSourceFile(
    path,
    readFileSync(path, "utf8"),
    ts.ScriptTarget.Latest,
    false,
    path.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );
  const strings: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node)) {
      strings.push(node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);

  return strings;
};

/** The server-only texts and the groups that hold them. */
const SERVER_ONLY_PATHS = new Set(
  SERVER_ONLY_KEYS.flatMap((key) => {
    const segments = key.split(".");
    return segments.map((_, index) => segments.slice(0, index + 1).join("."));
  })
);

/**
 * The server-only texts a file of the shipped translator could be asking for:
 * a string that, alone or after another string of the file (its namespace),
 * names one or a group of them that the shipped dictionary does not have.
 */
const findLostTexts = (strings: string[]): string[] => {
  const namespaces = strings.filter((value) => SERVER_ONLY_PATHS.has(value));
  const prefixes = ["", ...namespaces.map((value) => `${value}.`)];

  return prefixes.flatMap((prefix) =>
    strings
      .map((value) => `${prefix}${value}`.replace(TRAILING_DOT, ""))
      .filter(
        (path) =>
          SERVER_ONLY_PATHS.has(path) && lookup(messages, path) === undefined
      )
  );
};

const importsAny = (module: SourceModule, targets: string[]): boolean =>
  module.edges.some(
    (edge) => !edge.isTypeOnly && targets.includes(edge.to ?? "")
  );

const modules = readSourceModules(process.cwd()).filter(
  (module) => !isTestFile(module.path)
);

describe("the dictionary shipped to the browser", () => {
  it("has every text asked for through the shipped translator", () => {
    // Arrange
    const users = modules.filter((module) =>
      importsAny(module, [CLIENT_TRANSLATE])
    );

    // Act
    const lost = users.flatMap((module) =>
      findLostTexts(listStrings(module.path)).map(
        (path) => `${module.path}: ${path}`
      )
    );

    // Assert
    expect(users.length).toBeGreaterThan(0);
    expect(lost).toEqual([]);
  });

  it("finds a server-only namespace asked for through it", () => {
    expect(findLostTexts(["legal.offer", "title"])).toContain(
      "legal.offer.title"
    );
    expect(findLostTexts(["legal", "offer.title"])).toContain(
      "legal.offer.title"
    );
    expect(findLostTexts(["legal", "offer.linkText"])).toEqual([]);
  });

  it("keeps the server-only texts out of every client component's imports", () => {
    // Arrange: everything a "use client" module imports ships to the browser.
    const byPath = new Map(
      modules.map((module) => [stripSourceExtension(module.path), module])
    );
    const queue = modules.filter((module) => module.hasUseClientDirective);
    const seen = new Set(queue);

    // Act
    for (const module of queue) {
      for (const edge of module.edges) {
        const target =
          byPath.get(edge.to ?? "") ?? byPath.get(`${edge.to}/index`);
        if (
          !edge.isTypeOnly &&
          target &&
          !target.hasUseServerDirective &&
          !seen.has(target)
        ) {
          seen.add(target);
          queue.push(target);
        }
      }
    }
    const shipped = queue
      .filter((module) => importsAny(module, SERVER_MODULES))
      .map((module) => module.path);

    // Assert
    expect(seen.size).toBeGreaterThan(0);
    expect(shipped).toEqual([]);
  });

  it("is the server dictionary without the server-only texts", () => {
    expect(listPaths(serverMessages).sort()).toEqual(
      [...listPaths(messages), ...SERVER_ONLY_KEYS].sort()
    );
  });
});
