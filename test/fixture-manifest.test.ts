import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fixtureManifest, fixtures, manifestName } from "../scripts/fixture-manifest.ts";

test("every fixture file matches the SHA-256 manifest", () => {
  expect(readFileSync(join(fixtures, manifestName), "utf8")).toBe(fixtureManifest(fixtures));
});
