import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import * as fs from "node:fs";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, readdirSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import {
  applySkillEntry, classifySkillTarget, planSkillEntry, realPath, resolveSkillRoots, SKILL_HOSTS, undoSkillEntry,
  type PlanSkillEntryOptions,
} from "../src/index.ts";

let scratch: string;
let options: PlanSkillEntryOptions;

beforeEach(() => {
  scratch = realPath(mkdtempSync(join(tmpdir(), "agent-hosts-skills-")));
  options = {
    host: "codex", name: "example", root: join(scratch, "skills"), receiptDir: join(scratch, "receipts"),
    sourcePath: join(scratch, "source"),
  };
  mkdirSync(options.sourcePath);
  writeFileSync(join(options.sourcePath, "SKILL.md"), "fixture");
});

afterEach(() => rmSync(scratch, { recursive: true, force: true }));

test("resolves installed user roots and their overrides; omits unverified hosts", () => {
  const expected = {
    claude: ".claude/skills", codex: ".codex/skills", pi: ".pi/agent/skills", qwen: ".qwen/skills",
    opencode: ".config/opencode/skills", gemini: ".gemini/skills",
    kimi: ".kimi-code/skills", jcode: ".jcode/skills", agy: ".gemini/antigravity-cli/skills",
  };
  expect(Object.keys(expected)).toEqual(Object.keys(SKILL_HOSTS));
  expect(resolveSkillRoots({ home: scratch, env: {} }).roots).toEqual(
    Object.fromEntries(Object.entries(expected).map(([host, path]) => [host, [join(scratch, path)]])),
  );
  const override = join(scratch, "isolated");
  const env = {
    CLAUDE_CONFIG_DIR: override, CODEX_HOME: override, PI_CODING_AGENT_DIR: override, QWEN_HOME: "~/isolated",
    OPENCODE_CONFIG_DIR: override, XDG_CONFIG_HOME: join(scratch, "xdg"), GEMINI_CLI_HOME: override,
  };
  expect(resolveSkillRoots({ home: scratch, env }).roots).toEqual({
    claude: [join(override, "skills")], codex: [join(override, "skills")],
    pi: [join(override, "skills")], qwen: [join(override, "skills")], opencode: [join(override, "skills")],
    gemini: [join(override, ".gemini/skills")],
    kimi: [join(scratch, expected.kimi)], jcode: [join(scratch, expected.jcode)], agy: [join(scratch, expected.agy)],
  });
  expect(resolveSkillRoots({ home: scratch, env: { XDG_CONFIG_HOME: env.XDG_CONFIG_HOME }, hosts: ["opencode"] }).roots)
    .toEqual({ opencode: [join(env.XDG_CONFIG_HOME, "opencode/skills")] });
  expect(resolveSkillRoots({ home: scratch, env: {}, hosts: ["copilot", "codex"], scopes: ["project"] }).roots)
    .toEqual({ codex: [] });
  const invalid = resolveSkillRoots({
    home: scratch, env: { ...env, OPENCODE_CONFIG_DIR: "relative", CODEX_HOME: String.fromCharCode(0) },
  });
  expect(invalid.refusals).toEqual([
    expect.objectContaining({ host: "codex", code: "invalid-skill-override" }),
    expect.objectContaining({ host: "opencode", code: "relative-override" }),
  ]);
  expect(invalid.roots.opencode).toBeUndefined();
});

test("validates Kimi and Jcode skill home overrides independently of MCP", () => {
  const input = { home: scratch, hosts: ["kimi", "jcode"] as const };
  const kimi = join(scratch, "kimi-home");
  const jcode = join(scratch, "jcode-home");
  expect(resolveSkillRoots({ ...input, env: { KIMI_CODE_HOME: kimi, JCODE_HOME: jcode } }).roots)
    .toEqual({ kimi: [join(kimi, "skills")], jcode: [join(jcode, "skills")] });
  expect(resolveSkillRoots({ ...input, env: { KIMI_CODE_HOME: "", JCODE_HOME: "" } }))
    .toMatchObject({
      roots: { kimi: [join(scratch, ".kimi-code/skills")] },
      refusals: [expect.objectContaining({ host: "jcode", variable: "JCODE_HOME", code: "empty-override" })],
    });
  for (const value of [` ${kimi} `, "relative"]) {
    const { roots, refusals } = resolveSkillRoots({ ...input, env: { KIMI_CODE_HOME: value } });
    expect(roots.kimi).toBeUndefined();
    expect(refusals).toEqual([expect.objectContaining({ host: "kimi", variable: "KIMI_CODE_HOME", code: "relative-override" })]);
  }
});

test("Antigravity resolves its user skill root beneath the injected home", () => {
  const override = join(scratch, "alternate");
  const env = {
    HOME: override, GEMINI_CLI_HOME: override, ANTIGRAVITY_HOME: override,
    AGY_HOME: override, GEMINI_HOME: override, XDG_CONFIG_HOME: override,
  };
  expect(resolveSkillRoots({ home: scratch, env, hosts: ["agy"] })).toEqual({
    roots: { agy: [join(scratch, ".gemini/antigravity-cli/skills")] }, redirects: [], refusals: [],
  });
});

test("project skill roots follow user roots and require an explicit workspace", () => {
  const workspaceRoot = join(scratch, "workspace");
  const input = { home: scratch, workspaceRoot, env: {}, hosts: ["kimi", "jcode", "agy", "codex"] as const };
  const projectRoots = {
    kimi: [join(workspaceRoot, ".kimi-code/skills")],
    jcode: [join(workspaceRoot, ".jcode/skills")],
    agy: [join(workspaceRoot, ".agents/skills")],
    codex: [],
  };
  expect(resolveSkillRoots({ ...input, scopes: ["project"] }).roots).toEqual(projectRoots);
  expect(resolveSkillRoots({ ...input, scopes: ["project", "user"] }).roots).toEqual({
    kimi: [join(scratch, ".kimi-code/skills"), ...projectRoots.kimi],
    jcode: [join(scratch, ".jcode/skills"), ...projectRoots.jcode],
    agy: [join(scratch, ".gemini/antigravity-cli/skills"), ...projectRoots.agy],
    codex: [join(scratch, ".codex/skills")],
  });
  const missing = resolveSkillRoots({ ...input, workspaceRoot: undefined, scopes: ["project"] });
  expect(missing.roots).toEqual({ codex: [] });
  expect(missing.refusals).toEqual(["kimi", "jcode", "agy"].map((host) =>
    expect.objectContaining({ host, code: "invalid-target", reason: expect.stringContaining("workspaceRoot") })));
});

test("redirects the managed Codex and Claude profiles in the same way as MCP", () => {
  const orca = join(scratch, "orca");
  const env = {
    ORCA_USER_DATA_PATH: orca,
    CODEX_HOME: join(orca, "codex-accounts/account/home"),
    CLAUDE_CONFIG_DIR: join(orca, "claude-profiles/profile/home"),
  };
  const input = { home: scratch, env, hosts: ["claude", "codex"] as const };
  const resolved = resolveSkillRoots(input);
  expect(resolved.roots).toEqual({ claude: [join(scratch, ".claude/skills")], codex: [join(scratch, ".codex/skills")] });
  expect(resolved.redirects.map(({ target }) => target)).toEqual(["claude", "codex"]);
  expect(resolveSkillRoots({ ...input, redirectManagedProfiles: false }).roots).toEqual({
    claude: [join(env.CLAUDE_CONFIG_DIR, "skills")], codex: [join(env.CODEX_HOME, "skills")],
  });
});

test("plans without writes, publishes a relative link and receipt, replaces and undoes it", () => {
  const plan = planSkillEntry(options);
  expect(plan.change).toBe("add");
  expect(existsSync(options.root)).toBe(false);
  expect(existsSync(options.receiptDir)).toBe(false);
  const result = applySkillEntry(plan);
  const { targetPath } = result;
  expect(lstatSync(targetPath).isSymbolicLink()).toBe(true);
  expect(readlinkSync(targetPath)).toBe(relative(options.root, options.sourcePath));
  expect(readdirSync(options.root)).toEqual([options.name]);
  expect(readdirSync(options.receiptDir)).toEqual([result.receipt.split("/").at(-1)!]);
  expect(classifySkillTarget({ targetPath })).toMatchObject({ kind: "foreign-symlink" });
  expect(classifySkillTarget({ targetPath, host: options.host, receiptDir: options.receiptDir }))
    .toMatchObject({ kind: "owned-symlink" });
  expect(applySkillEntry(planSkillEntry(options)).change).toBe("unchanged");

  const replacement = { ...options, sourcePath: join(scratch, "new-source") };
  mkdirSync(replacement.sourcePath);
  expect(applySkillEntry(planSkillEntry(replacement)).change).toBe("replace");
  expect(readlinkSync(targetPath)).toBe(relative(options.root, replacement.sourcePath));
  expect(undoSkillEntry(replacement).change).toBe("removed");
  expect(existsSync(targetPath)).toBe(false);
  expect(undoSkillEntry(options).code).toBe("no-receipt");
  expect(readFileSync(join(options.sourcePath, "SKILL.md"), "utf8")).toBe("fixture");
});

test("refuses foreign links, names reserved by the host, and sibling-tool directories", () => {
  mkdirSync(options.root);
  const targetPath = join(options.root, options.name);
  symlinkSync(options.sourcePath, targetPath);
  expect(planSkillEntry(options)).toMatchObject({ change: "refused", code: "foreign-skill-link" });
  expect(readlinkSync(targetPath)).toBe(options.sourcePath);
  expect(planSkillEntry({ ...options, name: ".system" })).toMatchObject({ code: "system-reserved-skill" });
  unlinkSync(targetPath);
  mkdirSync(targetPath);
  expect(planSkillEntry(options)).toMatchObject({ code: "unmanaged-skill-target" });
  for (const marker of [".vmem-skill.json", ".ahub-skill.json", ".amem-skill.json", ".arev-skill.json"] as const) {
    const file = join(targetPath, marker);
    symlinkSync(join(scratch, "absent-marker-body"), file);
    expect(classifySkillTarget({ targetPath })).toEqual({ kind: "tool-marker", marker });
    expect(planSkillEntry(options)).toMatchObject({ code: "skill-tool-marker" });
    expect(lstatSync(file).isSymbolicLink()).toBe(true);
    unlinkSync(file);
  }
});

// Another number for the same volume, as after a remount.
function renumber(...links: { device: string }[]): void {
  for (const link of links) link.device = `${link.device}1`;
}

function editReceipt(receipt: string, change: (value: any) => void): void {
  const value = JSON.parse(readFileSync(receipt, "utf8"));
  change(value);
  writeFileSync(receipt, JSON.stringify(value));
}

function otherSource(): PlanSkillEntryOptions {
  const other = { ...options, sourcePath: join(scratch, "other-source") };
  mkdirSync(other.sourcePath);
  return other;
}

test("a new device number for the volume keeps the link owned", () => {
  const { receipt, targetPath } = applySkillEntry(planSkillEntry(options));
  editReceipt(receipt, (value) => renumber(value.installed));
  const recorded = readFileSync(receipt);
  expect(applySkillEntry(planSkillEntry(options)).change).toBe("unchanged");
  expect(readFileSync(receipt)).toEqual(recorded);
  expect(classifySkillTarget({ targetPath, host: options.host, receiptDir: options.receiptDir }))
    .toMatchObject({ kind: "owned-symlink" });
  const replacement = otherSource();
  expect(applySkillEntry(planSkillEntry(replacement)).change).toBe("replace");
  expect(readlinkSync(targetPath)).toBe(relative(options.root, replacement.sourcePath));
  editReceipt(receipt, (value) => renumber(value.installed));
  expect(undoSkillEntry(replacement).change).toBe("removed");
  expect(existsSync(receipt)).toBe(false);
  expect(readdirSync(options.root)).toEqual([]);
});

test("a replaced link with the same text is refused under a new device number", () => {
  const { receipt, targetPath } = applySkillEntry(planSkillEntry(options));
  editReceipt(receipt, (value) => renumber(value.installed));
  const destination = readlinkSync(targetPath);
  // Keep the old link so its inode cannot be reused.
  renameSync(targetPath, join(scratch, "old-link"));
  symlinkSync(destination, targetPath);
  expect(planSkillEntry(options)).toMatchObject({ change: "refused", code: "managed-entry-changed" });
  expect(() => undoSkillEntry(options)).toThrow("outside this receipt's ownership");
  expect(readlinkSync(targetPath)).toBe(destination);
});

test.each([true, false])("an interrupted replacement recovers under a new device number (renamed: %p)", (renamed) => {
  const original = applySkillEntry(planSkillEntry(options));
  const { installed: previous } = JSON.parse(readFileSync(original.receipt, "utf8"));
  const kept = join(scratch, "kept");
  renameSync(original.targetPath, kept);
  const replacement = otherSource();
  applySkillEntry(planSkillEntry(replacement));
  const temporaryPath = join(options.root, ".agent-hosts-skill-00000000-0000-0000-0000-000000000000.tmp");
  if (!renamed) {
    renameSync(original.targetPath, temporaryPath);
    renameSync(kept, original.targetPath);
  }
  editReceipt(original.receipt, (value) => {
    value.pending = { previous, temporary: { ...value.installed, targetPath: temporaryPath } };
    renumber(value.installed, value.pending.previous, value.pending.temporary);
  });
  expect(applySkillEntry(planSkillEntry(replacement)).change).toBe("replace");
  expect(readlinkSync(original.targetPath)).toBe(relative(options.root, replacement.sourcePath));
  expect(readdirSync(options.root)).toEqual([options.name]);
  expect(planSkillEntry(replacement).change).toBe("unchanged");
});

test.each([undefined, "", "x"])("a receipt with device %p is refused", (device) => {
  const { receipt } = applySkillEntry(planSkillEntry(options));
  editReceipt(receipt, (value) => { value.installed.device = device; });
  expect(planSkillEntry(options)).toMatchObject({ change: "refused", code: "invalid-receipt" });
});

test("a stale preview refuses external edits and undo preserves replaced links", () => {
  const plan = planSkillEntry(options);
  mkdirSync(options.root);
  const targetPath = join(options.root, options.name);
  writeFileSync(targetPath, "foreign");
  expect(() => applySkillEntry(plan)).toThrow("entry already exists");
  expect(readFileSync(targetPath, "utf8")).toBe("foreign");
  unlinkSync(targetPath);
  const { receipt } = applySkillEntry(planSkillEntry(options));
  const previous = join(scratch, "old-link");
  const destination = readlinkSync(targetPath);
  renameSync(targetPath, previous);
  symlinkSync(destination, targetPath);
  expect(() => undoSkillEntry(options)).toThrow("outside this receipt's ownership");
  expect(readlinkSync(targetPath)).toBe(destination);
  expect(existsSync(receipt)).toBe(true);
});

test("sticky roots require explicit retargeting and remove only the unchanged previous link", () => {
  const original = applySkillEntry(planSkillEntry(options));
  const moved = { ...options, root: join(scratch, "other", "skills") };
  expect(planSkillEntry(moved)).toMatchObject({ code: "profile-root-changed" });
  expect(() => undoSkillEntry(moved)).toThrow("recorded root");
  const next = applySkillEntry(planSkillEntry({ ...moved, retarget: true }));
  expect(next.change).toBe("retarget");
  expect(next.receipt).toBe(original.receipt);
  expect(readdirSync(dirname(original.targetPath))).toEqual([]);
  expect(readlinkSync(next.targetPath)).toBe(relative(moved.root, options.sourcePath));
  expect(undoSkillEntry(moved).change).toBe("removed");
});

test("receipt directories, receipt files, and skill roots refuse symlinks", () => {
  const redirected = join(scratch, "redirected");
  symlinkSync(options.sourcePath, redirected);
  expect(planSkillEntry({ ...options, receiptDir: redirected })).toMatchObject({ code: "unsafe-path" });
  expect(planSkillEntry({ ...options, root: redirected })).toMatchObject({ code: "unsafe-path" });
  const { receipt } = applySkillEntry(planSkillEntry(options));
  unlinkSync(receipt);
  symlinkSync(join(options.sourcePath, "SKILL.md"), receipt);
  expect(() => undoSkillEntry(options)).toThrow("unsafe path component");
  expect(lstatSync(join(options.root, options.name)).isSymbolicLink()).toBe(true);
});

test("recovers an interrupted staged symlink without deleting a foreign entry", () => {
  const preview = planSkillEntry(options);
  const { targetPath, receipt } = applySkillEntry(preview);
  const value = JSON.parse(readFileSync(receipt, "utf8"));
  const temporaryPath = join(options.root, ".agent-hosts-skill-00000000-0000-0000-0000-000000000000.tmp");
  renameSync(targetPath, temporaryPath);
  value.pending = { previous: null, temporary: { ...value.installed, targetPath: temporaryPath } };
  writeFileSync(receipt, JSON.stringify(value));
  expect(planSkillEntry(options)).toMatchObject({ change: "add" });
  writeFileSync(targetPath, "foreign");
  expect(() => applySkillEntry(planSkillEntry(options))).toThrow("entry already exists");
  expect(readFileSync(targetPath, "utf8")).toBe("foreign");
  expect(existsSync(receipt)).toBe(false);
  expect(lstatSync(targetPath).isFile()).toBe(true);
  expect(readdirSync(options.root)).toEqual([options.name]);
  unlinkSync(targetPath);
  expect(applySkillEntry(planSkillEntry(options)).change).toBe("add");
  expect(readdirSync(options.root)).toEqual([options.name]);
  expect(undoSkillEntry(options).change).toBe("removed");
});

test("finishes a retarget whose rename happened before the previous link was removed", () => {
  const original = applySkillEntry(planSkillEntry(options));
  const originalReceipt = JSON.parse(readFileSync(original.receipt, "utf8"));
  const moved = { ...options, root: join(scratch, "moved"), retarget: true };
  // Stage a second publication using a separate receipt, so the old link remains in place.
  const newEntry = applySkillEntry(planSkillEntry({ ...moved, receiptDir: join(scratch, "separate") }));
  const newReceipt = JSON.parse(readFileSync(newEntry.receipt, "utf8"));
  newReceipt.pending = {
    previous: originalReceipt.installed,
    temporary: {
      ...newReceipt.installed,
      targetPath: join(moved.root, ".agent-hosts-skill-00000000-0000-0000-0000-000000000000.tmp"),
    },
  };
  writeFileSync(original.receipt, JSON.stringify(newReceipt));
  expect(applySkillEntry(planSkillEntry(moved)).change).toBe("retarget");
  expect(readdirSync(options.root)).toEqual([]);
  expect(undoSkillEntry(moved).change).toBe("removed");
});

test("a fresh preview resumes an interrupted replacement without uninstalling the prior link", () => {
  const original = applySkillEntry(planSkillEntry(options));
  const originalReceipt = JSON.parse(readFileSync(original.receipt, "utf8"));
  const replacement = { ...options, sourcePath: join(scratch, "replacement") };
  mkdirSync(replacement.sourcePath);
  const secondRoot = join(scratch, "second");
  const staged = applySkillEntry(planSkillEntry({ ...replacement, root: secondRoot, receiptDir: join(scratch, "second-receipts") }));
  const stagedReceipt = JSON.parse(readFileSync(staged.receipt, "utf8"));
  const temporaryPath = join(options.root, ".agent-hosts-skill-00000000-0000-0000-0000-000000000000.tmp");
  renameSync(staged.targetPath, temporaryPath);
  stagedReceipt.installed.targetPath = original.targetPath;
  stagedReceipt.pending = {
    previous: originalReceipt.installed,
    temporary: { ...stagedReceipt.installed, targetPath: temporaryPath },
  };
  writeFileSync(original.receipt, JSON.stringify(stagedReceipt));

  const unrelated = planSkillEntry(options);
  expect(unrelated).toMatchObject({ change: "refused", code: "pending-operation" });
  const fresh = planSkillEntry(replacement);
  expect(fresh.change).toBe("replace");
  expect(readlinkSync(original.targetPath)).toBe(relative(options.root, options.sourcePath));
  expect(applySkillEntry(fresh).change).toBe("replace");
  expect(readlinkSync(original.targetPath)).toBe(relative(options.root, replacement.sourcePath));
  expect(readdirSync(options.root)).toEqual([options.name]);
  expect(undoSkillEntry(replacement).change).toBe("removed");
});

test("retarget and undo provide recovery instructions for a redirected recorded root", () => {
  const { receipt } = applySkillEntry(planSkillEntry(options));
  const physical = join(scratch, "physical");
  renameSync(options.root, physical);
  symlinkSync(physical, options.root);
  const moved = { ...options, root: join(scratch, "other"), retarget: true };
  expect(planSkillEntry(moved)).toMatchObject({
    code: "unsafe-path", reason: expect.stringContaining("move the receipt aside"),
  });
  expect(() => undoSkillEntry(options)).toThrow("as a physical directory for undo");
  expect(existsSync(receipt)).toBe(true);
  expect(lstatSync(join(physical, options.name)).isSymbolicLink()).toBe(true);
});

test("a publish failure after journaling restores the prior receipt and removes the staged link", () => {
  const original = applySkillEntry(planSkillEntry(options));
  const before = readFileSync(original.receipt);
  const replacement = { ...options, sourcePath: join(scratch, "replacement") };
  mkdirSync(replacement.sourcePath);
  const preview = planSkillEntry(replacement);
  const rename = fs.renameSync;
  const fault = spyOn(fs, "renameSync").mockImplementation((from, to) => {
    if (to === original.targetPath) throw new Error("simulated publish failure");
    rename(from, to);
  });
  try {
    expect(() => applySkillEntry(preview)).toThrow("simulated publish failure");
  } finally {
    fault.mockRestore();
  }
  expect(readFileSync(original.receipt)).toEqual(before);
  expect(readlinkSync(original.targetPath)).toBe(relative(options.root, options.sourcePath));
  expect(readdirSync(options.root)).toEqual([options.name]);
  expect(applySkillEntry(planSkillEntry(replacement)).change).toBe("replace");
});

test("a destination that appears after receipt publication survives staging rollback", () => {
  const preview = planSkillEntry(options);
  if (preview.change === "refused") throw new Error(preview.reason);
  const rename = fs.renameSync;
  const fault = spyOn(fs, "renameSync").mockImplementation((from, to) => {
    rename(from, to);
    if (typeof to === "string" && dirname(to) === options.receiptDir && to.endsWith(".json")) {
      writeFileSync(preview.targetPath, "foreign");
    }
  });
  try {
    expect(() => applySkillEntry(preview)).toThrow("entry already exists");
  } finally {
    fault.mockRestore();
  }
  expect(readFileSync(preview.targetPath, "utf8")).toBe("foreign");
  expect(readdirSync(options.root)).toEqual([options.name]);
  expect(readdirSync(options.receiptDir)).toEqual([]);
});

test("refuses source directories that contain the destination skill root", () => {
  const root = join(options.sourcePath, "skills");
  expect(planSkillEntry({ ...options, root })).toMatchObject({
    code: "invalid-entry", reason: expect.stringContaining("choose a source in a separate directory"),
  });
  expect(existsSync(root)).toBe(false);
});

test("undo retires ownership when the recorded link was deleted externally", () => {
  const { receipt, targetPath } = applySkillEntry(planSkillEntry(options));
  unlinkSync(targetPath);
  expect(undoSkillEntry(options)).toMatchObject({ change: "unchanged", code: "entry-already-absent" });
  expect(existsSync(receipt)).toBe(false);
  expect(undoSkillEntry(options).code).toBe("no-receipt");
});

test("a staged link that fails identification is cleaned up with its original error intact", () => {
  const readlink = fs.readlinkSync;
  const fault = spyOn(fs, "readlinkSync").mockImplementation((file, options) => {
    if (String(file).includes(".agent-hosts-skill-")) throw new Error("simulated identification failure");
    return Reflect.apply(readlink, fs, [file, options]);
  });
  try {
    expect(() => applySkillEntry(planSkillEntry(options))).toThrow("simulated identification failure");
  } finally {
    fault.mockRestore();
  }
  expect(readdirSync(options.root)).toEqual([]);
  expect(readdirSync(options.receiptDir)).toEqual([]);
});
