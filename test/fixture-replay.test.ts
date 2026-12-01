import { afterEach, expect, test } from "bun:test";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { applyEntry, planEntry, readEntryReceipt, realPath, resolveHostPaths, undoEntry, type HostId, type RefusalCode } from "@staix/agent-hosts";
import { readReceipt, receiptPath, writeReceipt, type Receipt, type ReceiptTarget } from "../src/receipt.ts";
import { fixtures } from "../scripts/fixture-manifest.ts";

type Snapshot = Record<string, { text: string; mode: number }>;
interface Family {
  cases: {
    id: string;
    host: HostId;
    name: string;
    file: string;
    env: Record<string, string>;
    entry: Record<string, unknown>;
    owner?: string;
    plan: { change: string; code?: RefusalCode };
    before: Snapshot;
    afterApply?: Snapshot;
    afterUndo?: Snapshot;
    suiteReceipt?: string;
    suiteReceiptAfterApply?: string;
    suiteReceipts?: string;
    links?: Record<string, string>;
    directoryLinks?: Record<string, string>;
  }[];
  receiptNames?: { file: string; name: string; basename: string }[];
}

const homes: string[] = [];
afterEach(() => {
  for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true });
});

function temporaryHome(): string {
  const home = realPath(mkdtempSync(join(tmpdir(), "agent-hosts-replay-")));
  homes.push(home);
  return home;
}

function write(path: string, text: string, mode: number): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text, { mode });
}

function packageReceipt(fixture: string, target: ReceiptTarget): Receipt {
  const value = JSON.parse(readFileSync(join(fixtures, fixture), "utf8")) as Receipt;
  return { ...value, file: target.file };
}

for (const filename of readdirSync(join(fixtures, "v1")).filter((file) => file.endsWith(".json"))) {
  const family = JSON.parse(readFileSync(join(fixtures, "v1", filename), "utf8")) as Family;
  for (const vector of family.receiptNames ?? []) {
    test(`receipt name for ${vector.file} and ${vector.name}`, () => {
      expect(basename(receiptPath("/receipts", { ...vector, host: "copilot" }))).toBe(vector.basename);
    });
  }
  for (const item of family.cases) {
    test(`fixture ${filename}: ${item.id}`, () => {
      const home = temporaryHome();
      const expand = (value: string) => value.replaceAll("$FIXTURE", home);
      const env = Object.fromEntries(Object.entries(item.env).map(([key, value]) => [key, expand(value)]));
      for (const [path, destination] of Object.entries(item.directoryLinks ?? {})) {
        mkdirSync(expand(destination), { recursive: true });
        mkdirSync(dirname(expand(path)), { recursive: true });
        symlinkSync(expand(destination), expand(path), "dir");
      }
      const paths = resolveHostPaths({ home, env, hosts: [item.host] });
      if (item.suiteReceipts) expect(paths.suiteReceipts).toBe(expand(item.suiteReceipts));
      const file = expand(item.file);
      expect(paths.paths[item.host]).toEqual([file]);
      const selection = { host: item.host, file, name: item.name };
      const target = { ...selection, paths };
      const receiptDir = item.suiteReceipt ? paths.suiteReceipts! : join(home, "tool-receipts");
      const receiptFile = receiptPath(receiptDir, selection);
      for (const [path, image] of Object.entries(item.before)) {
        const linked = item.links?.[path];
        write(expand(linked ?? path), image.text, image.mode);
        if (linked) {
          mkdirSync(dirname(expand(path)), { recursive: true });
          symlinkSync(expand(linked), expand(path));
        }
      }
      if (item.suiteReceipt) {
        write(receiptFile, JSON.stringify(packageReceipt(item.suiteReceipt, selection)), 0o600);
      }
      const assertSnapshot = (snapshot: Snapshot) => {
        for (const [path, image] of Object.entries(snapshot)) {
          expect(readFileSync(expand(path), "utf8")).toBe(image.text);
          expect(statSync(expand(path)).mode & 0o777).toBe(image.mode);
        }
      };
      const receiptBefore = existsSync(receiptFile) ? readFileSync(receiptFile, "utf8") : undefined;
      const plan = planEntry({ ...target, entry: item.entry, owner: item.owner });
      expect(plan).toMatchObject({ change: item.plan.change });
      if (plan.change === "refused") {
        expect(plan.code).toBe(item.plan.code!);
        expect(plan.file).toBe(file);
        if (plan.code === "suite-managed") expect(plan.reason).toContain("asuite sync");
        expect(() => applyEntry(plan, { receiptDir })).toThrow();
        assertSnapshot(item.before);
        if (receiptBefore !== undefined) expect(readFileSync(receiptFile, "utf8")).toBe(receiptBefore);
        else expect(existsSync(receiptDir)).toBe(false);
        if (item.links?.[item.file]) expect(lstatSync(file).isSymbolicLink()).toBe(true);
        expect(existsSync(file + ".agent-hosts.lock")).toBe(false);
        return;
      }
      expect(applyEntry(plan, { receiptDir })).toMatchObject({ change: item.plan.change });
      assertSnapshot(item.afterApply!);
      if (existsSync(receiptFile)) {
        expect(readEntryReceipt({ ...target, receiptDir })?.owner).toBe(item.owner);
      }
      if (item.suiteReceiptAfterApply) {
        const suiteFile = receiptPath(paths.suiteReceipts!, selection);
        const suite = packageReceipt(item.suiteReceiptAfterApply, selection);
        const suiteBytes = JSON.stringify(suite);
        write(suiteFile, suiteBytes, 0o600);
        const toolBytes = readFileSync(receiptFile, "utf8");
        expect(() => undoEntry({ ...target, receiptDir })).toThrow(expect.objectContaining({
          code: "suite-managed", reason: expect.stringContaining("asuite sync"),
        }));
        assertSnapshot(item.afterApply!);
        expect(readFileSync(receiptFile, "utf8")).toBe(toolBytes);
        expect(readFileSync(suiteFile, "utf8")).toBe(suiteBytes);
      }
      undoEntry({ ...target, receiptDir, owner: item.suiteReceiptAfterApply ? "asuite" : item.owner });
      assertSnapshot(item.afterUndo!);
      expect(existsSync(receiptFile)).toBe(false);
    });
  }
}

for (const kind of ["owner-absent", "owner-present"]) {
  test(`package v1 ${kind} receipt round-trips and undoes`, () => {
    const home = temporaryHome();
    const host = "copilot";
    const paths = resolveHostPaths({ home, env: {}, hosts: [host] });
    const file = paths.paths[host]![0]!;
    const selection = { host, file, name: "managed" } as const;
    const receiptDir = paths.suiteReceipts!;
    const receiptFile = receiptPath(receiptDir, selection);
    const value = packageReceipt(`receipts/package/${kind}.json`, selection);
    const formatted = JSON.stringify(value);
    write(receiptFile, formatted, 0o600);
    write(file, Buffer.from(value.after.bytes!, "base64").toString(), value.after.mode);
    const { image, receipt } = readReceipt(receiptFile, selection);
    expect(receipt).toEqual(value);
    writeReceipt(receiptFile, image, receipt);
    expect(readFileSync(receiptFile, "utf8")).toBe(formatted);
    expect(readEntryReceipt({ ...selection, paths, receiptDir })?.owner).toBe(value.owner);
    expect(undoEntry({ ...selection, paths, receiptDir, owner: value.owner }).change).toBe("removed");
    expect(readFileSync(file, "utf8")).toBe(Buffer.from(value.before.bytes!, "base64").toString());
  });
}
