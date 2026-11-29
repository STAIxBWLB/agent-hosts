import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const fixtures = fileURLToPath(new URL("../fixtures/", import.meta.url));
export const manifestName = "MANIFEST.sha256";

export function fixtureManifest(root: string): string {
  const files: string[] = [];

  function visit(prefix: string): void {
    for (const entry of readdirSync(join(root, prefix), { withFileTypes: true })) {
      const path = prefix + entry.name;
      if (entry.isDirectory()) visit(path + "/");
      else if (!entry.isFile()) throw new Error(`fixture must be a regular file: ${path}`);
      else if (path !== manifestName) files.push(path);
    }
  }

  visit("");
  return files.sort().map((path) => {
    const digest = createHash("sha256").update(readFileSync(join(root, path))).digest("hex");
    return `${digest}  ${path}\n`;
  }).join("");
}

if (import.meta.main) writeFileSync(join(fixtures, manifestName), fixtureManifest(fixtures));
