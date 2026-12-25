import { createHash, randomUUID } from "node:crypto";
import { lstatSync, readlinkSync, renameSync, symlinkSync, unlinkSync, type Stats } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { checkPhysicalDirectory, ensureDirectory, publishImage, readImage, withConfigLock } from "./fs-safe.ts";
import { SKILL_HOSTS, type SkillHostId } from "./hosts.ts";
import type { ConfigImage } from "./json.ts";
import { asEntryRefusal, EntryRefusal, type RefusalCode } from "./refusal.ts";

const markers = [".ahub-skill.json", ".vmem-skill.json", ".amem-skill.json", ".arev-skill.json"] as const;
const receiptLimit = 64 * 1024;
const absentImage: ConfigImage = { bytes: null, mode: 0o600 };
const reserved = new Set([".system"]);

interface LinkIdentity {
  targetPath: string;
  link: string;
  device: string;
  inode: string;
  birth: string;
}

interface SkillReceipt {
  version: 1;
  host: SkillHostId;
  name: string;
  installed: LinkIdentity;
  pending?: { temporary: LinkIdentity; previous: LinkIdentity | null };
}

export interface SkillEntryTarget {
  host: SkillHostId;
  root: string;
  name: string;
  receiptDir: string;
}

export interface PlanSkillEntryOptions extends SkillEntryTarget {
  sourcePath: string;
  retarget?: boolean;
}

export type SkillTargetClassification =
  | { kind: "absent" | "system-reserved" | "unmanaged-directory" | "unmanaged-file" }
  | { kind: "owned-symlink" | "foreign-symlink"; link: string }
  | { kind: "tool-marker"; marker: typeof markers[number] };

type SkillChange = "add" | "replace" | "retarget" | "unchanged";
type SkillPreview = {
  change: SkillChange;
  targetPath: string;
  options: PlanSkillEntryOptions;
  intent: string;
};
export type SkillEntryPlan = SkillPreview
  | { change: "refused"; code: RefusalCode; reason: string; file?: string };

export interface SkillEntryResult {
  change: SkillChange | "removed";
  targetPath: string;
  receipt: string;
  code?: "no-receipt" | "entry-already-absent";
}

function fail(code: RefusalCode, file: string, reason: string): never {
  throw new EntryRefusal(code, `${file}: ${reason}`, { file });
}

function stat(path: string): Stats | undefined {
  try {
    return lstatSync(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

function plainAbsolute(path: unknown): path is string {
  return typeof path === "string" && path.length <= 4096 && !path.includes(String.fromCharCode(0))
    && isAbsolute(path) && resolve(path) === path;
}

/** Leaves out `device`: a volume can get a new number at the next mount. */
function sameLink(a: LinkIdentity | undefined | null, b: LinkIdentity | undefined | null): boolean {
  return !!a && !!b && a.targetPath === b.targetPath && a.link === b.link
    && a.inode === b.inode && a.birth === b.birth;
}

function identify(targetPath: string, named: Stats): LinkIdentity {
  const link = readlinkSync(targetPath);
  const current = stat(targetPath);
  if (!current?.isSymbolicLink() || named.ino !== current.ino || named.dev !== current.dev
    || named.ctimeMs !== current.ctimeMs) {
    fail("file-changed", targetPath, "link changed during inspection; inspect it and retry");
  }
  return { targetPath, link, device: String(named.dev), inode: String(named.ino), birth: String(named.birthtimeMs) };
}

function inspect(targetPath: string, owned?: LinkIdentity): {
  classification: SkillTargetClassification; identity?: LinkIdentity;
} {
  if (!plainAbsolute(targetPath)) fail("unsafe-path", targetPath, "use an absolute physical skill path");
  if (reserved.has(basename(targetPath))) return { classification: { kind: "system-reserved" } };
  checkPhysicalDirectory(dirname(targetPath));
  const named = stat(targetPath);
  if (!named) return { classification: { kind: "absent" } };
  if (named.isSymbolicLink()) {
    const identity = identify(targetPath, named);
    return {
      identity,
      classification: { kind: sameLink(identity, owned) ? "owned-symlink" : "foreign-symlink", link: identity.link },
    };
  }
  if (!named.isDirectory()) return { classification: { kind: "unmanaged-file" } };
  checkPhysicalDirectory(targetPath);
  for (const marker of markers) {
    if (stat(join(targetPath, marker))) return { classification: { kind: "tool-marker", marker } };
  }
  return { classification: { kind: "unmanaged-directory" } };
}

/** Classify ownership only when a validated receipt is supplied by host, name and directory. */
export function classifySkillTarget(options: {
  targetPath: string; host?: SkillHostId; receiptDir?: string;
}): SkillTargetClassification {
  const { targetPath, host, receiptDir } = options;
  const owned = host !== undefined && receiptDir !== undefined
    ? readSkillReceipt({ host, name: basename(targetPath), root: dirname(targetPath), receiptDir }).receipt?.installed
    : undefined;
  return inspect(targetPath, owned).classification;
}

function targetFor(options: SkillEntryTarget): { targetPath: string; receiptPath: string } {
  const { host, root, name, receiptDir } = options;
  if (!Object.hasOwn(SKILL_HOSTS, host) || !/^(?:[A-Za-z0-9][A-Za-z0-9._-]{0,127}|\.system)$/.test(name)) {
    fail("invalid-target", root, "supply a verified skill host and a single skill name");
  }
  if (!plainAbsolute(root) || !plainAbsolute(receiptDir)) {
    fail("unsafe-path", root, "use absolute physical skill and receipt directories");
  }
  const key = createHash("sha256").update(JSON.stringify([host, name])).digest("hex");
  return { targetPath: join(root, name), receiptPath: join(receiptDir, `skill-${key}.json`) };
}

function validLink(value: unknown): value is LinkIdentity {
  if (typeof value !== "object" || value === null) return false;
  const link = value as Partial<LinkIdentity>;
  return plainAbsolute(link.targetPath) && typeof link.link === "string" && link.link.length > 0
    && link.link.length <= 4096 && !isAbsolute(link.link) && !link.link.includes(String.fromCharCode(0))
    && /^\d+$/.test(link.device ?? "") && /^\d+$/.test(link.inode ?? "")
    && /^\d+(\.\d+)?$/.test(link.birth ?? "");
}

function readSkillReceipt(options: SkillEntryTarget): {
  path: string; image: ConfigImage; receipt?: SkillReceipt;
} {
  const { receiptPath: path } = targetFor(options);
  const image = readImage(path, receiptLimit);
  if (image.bytes === null) return { path, image };
  let value: SkillReceipt;
  try {
    value = JSON.parse(Buffer.from(image.bytes, "base64").toString("utf8"));
  } catch {
    fail("invalid-receipt", path, "receipt is malformed; inspect it before retrying");
  }
  if (!value || value.version !== 1 || value.host !== options.host || value.name !== options.name
    || !validLink(value.installed) || basename(value.installed.targetPath) !== value.name
    || (value.pending !== undefined && (!value.pending || !validLink(value.pending.temporary)
      || dirname(value.pending.temporary.targetPath) !== dirname(value.installed.targetPath)
      || !/^\.agent-hosts-skill-[a-f0-9-]{36}\.tmp$/.test(basename(value.pending.temporary.targetPath))
      || !sameLink({ ...value.pending.temporary, targetPath: value.installed.targetPath }, value.installed)
      || (value.pending.previous !== null && (!validLink(value.pending.previous)
        || basename(value.pending.previous.targetPath) !== value.name))))) {
    fail("invalid-receipt", path, "receipt does not match this skill; inspect it before retrying");
  }
  return { path, image, receipt: value };
}

function receiptImage(receipt: SkillReceipt): ConfigImage {
  return { bytes: Buffer.from(JSON.stringify(receipt) + "\n").toString("base64"), mode: 0o600 };
}

function checkAvailable(targetPath: string, owned?: LinkIdentity): boolean {
  const { classification } = inspect(targetPath, owned);
  switch (classification.kind) {
    case "absent": return false;
    case "owned-symlink": return true;
    case "foreign-symlink":
      return fail(owned ? "managed-entry-changed" : "foreign-skill-link", targetPath,
        "link is outside this receipt's ownership; move it aside or restore the recorded link, then retry");
    case "tool-marker":
      return fail("skill-tool-marker", targetPath, `owned by ${classification.marker}; manage it with its owning tool`);
    case "system-reserved":
      return fail("system-reserved-skill", targetPath, "name is reserved for host skills; choose another name");
    default:
      return fail("unmanaged-skill-target", targetPath, "entry already exists; move it aside or choose another name");
  }
}

function sourceLink(options: PlanSkillEntryOptions, targetPath: string): string {
  if (!plainAbsolute(options.sourcePath) || !checkPhysicalDirectory(options.sourcePath)) {
    fail("invalid-entry", String(options.sourcePath), "supply an existing physical source directory");
  }
  const outside = (path: string): boolean => path === ".." || path.startsWith(".." + sep);
  if (!outside(relative(targetPath, options.sourcePath)) || !outside(relative(options.sourcePath, targetPath))) {
    fail("invalid-entry", targetPath, "source and destination overlap and may create a recursive skill link; choose a source in a separate directory");
  }
  return relative(dirname(targetPath), options.sourcePath);
}

function plan(options: PlanSkillEntryOptions): SkillPreview {
  const { targetPath } = targetFor(options);
  const { receipt, image } = readSkillReceipt(options);
  const link = sourceLink(options, targetPath);
  const prior = receipt?.pending ? receipt.pending.previous ?? undefined : receipt?.installed;
  const moved = !!prior && prior.targetPath !== targetPath;
  if (receipt?.pending && (receipt.installed.targetPath !== targetPath || receipt.installed.link !== link)) {
    fail("pending-operation", targetPath,
      `preview and apply the interrupted publication for ${receipt.installed.targetPath} from ${resolve(dirname(receipt.installed.targetPath), receipt.installed.link)} first`);
  }
  if (moved && !options.retarget) {
    fail("profile-root-changed", targetPath, `recorded skill root is ${dirname(prior.targetPath)}; pass retarget: true to move it`);
  }
  if (receipt?.pending) {
    const change = moved ? "retarget" : prior ? "replace" : "add";
    return { change, targetPath, options: { ...options }, intent: pendingIntent(image) };
  }
  const present = checkAvailable(targetPath, moved ? undefined : prior);
  const oldPresent = moved && atRecordedRoot(prior, () => checkAvailable(prior.targetPath, prior));
  const change = moved ? "retarget" : !present ? "add" : prior?.link === link ? "unchanged" : "replace";
  const intent = createHash("sha256").update(JSON.stringify([targetPath, link, image.bytes, image.mode, present, oldPresent])).digest("hex");
  return { change, targetPath, options: { ...options }, intent };
}

export function planSkillEntry(options: PlanSkillEntryOptions): SkillEntryPlan {
  try {
    return plan(options);
  } catch (error) {
    const refusal = asEntryRefusal(error, "Plan skill entry");
    return { change: "refused", code: refusal.code, reason: refusal.reason, file: refusal.file };
  }
}

function removeOwned(link: LinkIdentity): boolean {
  if (!checkAvailable(link.targetPath, link)) return false;
  unlinkSync(link.targetPath);
  return true;
}

function atRecordedRoot<T>(link: LinkIdentity, action: () => T): T {
  try {
    return action();
  } catch (error) {
    if (!(error instanceof EntryRefusal) || error.code !== "unsafe-path") throw error;
    fail("unsafe-path", link.targetPath,
      `recorded skill root is redirected or unsafe; restore ${dirname(link.targetPath)} as a physical directory for undo, or move the receipt aside to stop tracking this link without following it`);
  }
}

function pendingIntent(image: ConfigImage): string {
  return createHash("sha256").update(JSON.stringify(["pending", image.bytes, image.mode])).digest("hex");
}

function rollback(path: string, image: ConfigImage, temporary: LinkIdentity, restoration: ConfigImage): void {
  try {
    const current = inspect(temporary.targetPath).identity;
    if (sameLink(current, temporary)) unlinkSync(temporary.targetPath);
  } finally {
    // A redirected directory may make the staged link unreachable. Never follow it.
    publishImage(path, receiptLimit, image, restoration);
  }
}

/** Finish a publication that reached rename, or roll back one that did not. */
function recover(options: SkillEntryTarget): boolean {
  const { path, image, receipt } = readSkillReceipt(options);
  if (!receipt?.pending) return false;
  const { installed, pending: { previous, temporary } } = receipt;
  const current = atRecordedRoot(installed, () => inspect(installed.targetPath).identity);
  if (sameLink(current, installed)) {
    if (previous && previous.targetPath !== installed.targetPath) {
      atRecordedRoot(previous, () => removeOwned(previous));
    }
    const { pending: _pending, ...committed } = receipt;
    publishImage(path, receiptLimit, image, receiptImage(committed));
    return true;
  }
  const restoration = previous ? receiptImage({ version: 1, host: receipt.host, name: receipt.name, installed: previous }) : absentImage;
  rollback(path, image, temporary, restoration);
  return false;
}

export function applySkillEntry(preview: SkillEntryPlan): SkillEntryResult {
  if (preview.change === "refused") throw new EntryRefusal(preview.code, preview.reason, { file: preview.file });
  const options = preview.options;
  const { targetPath, receiptPath } = targetFor(options);
  try {
    return withConfigLock(receiptPath, () => {
      if (targetPath !== preview.targetPath) {
        fail("changed-since-preview", targetPath, "skill target changed; preview it again before applying");
      }
      const staged = readSkillReceipt(options);
      const freshPendingPreview = staged.receipt?.pending !== undefined && preview.intent === pendingIntent(staged.image);
      const resumed = staged.receipt?.pending ? plan(options) : undefined;
      if (recover(options) && resumed) {
        return { change: resumed.change, targetPath, receipt: receiptPath };
      }
      const current = plan(options);
      if (!freshPendingPreview
        && (current.intent !== preview.intent || current.change !== preview.change)) {
        fail("changed-since-preview", targetPath, "skill state changed; preview it again before applying");
      }
      const result = { change: current.change, targetPath, receipt: receiptPath };
      if (current.change === "unchanged") return result;

      const { receipt, image } = readSkillReceipt(options);
      const parentPath = dirname(targetPath);
      ensureDirectory(parentPath);
      const parent = checkPhysicalDirectory(parentPath)!;
      const temporaryPath = join(parentPath, `.agent-hosts-skill-${randomUUID()}.tmp`);
      let created = false;
      let named: Stats | undefined;
      let journal: { image: ConfigImage; link: LinkIdentity } | undefined;
      let renamed = false;
      try {
        symlinkSync(sourceLink(options, targetPath), temporaryPath);
        created = true;
        named = lstatSync(temporaryPath);
        const temporary = identify(temporaryPath, named);
        const pending: SkillReceipt = {
          version: 1, host: options.host, name: options.name, installed: { ...temporary, targetPath },
          pending: { temporary, previous: receipt?.installed ?? null },
        };
        const stagedImage = receiptImage(pending);
        publishImage(receiptPath, receiptLimit, image, stagedImage);
        journal = { image: stagedImage, link: temporary };
        const refreshed = checkPhysicalDirectory(parentPath);
        if (!refreshed || parent.dev !== refreshed.dev || parent.ino !== refreshed.ino
          || !sameLink(inspect(temporaryPath).identity, temporary)) {
          fail("file-changed", targetPath, "destination directory or staged link changed; inspect it before retrying");
        }
        const previous = receipt?.installed;
        const stillPresent = checkAvailable(targetPath, previous?.targetPath === targetPath ? previous : undefined);
        const expectedPresent = current.change === "replace";
        if (stillPresent !== expectedPresent) {
          fail("changed-since-preview", targetPath, "destination changed after staging; inspect it before retrying");
        }
        // ponytail: rename(2) can replace a foreign file or link created after this check.
        // The receipt lock coordinates cooperating writers only.
        renameSync(temporaryPath, targetPath);
        renamed = true;
        recover(options);
        return result;
      } catch (error) {
        if (journal && !renamed) {
          try {
            rollback(receiptPath, journal.image, journal.link, image);
          } catch (rollbackError) {
            throw new AggregateError([error, rollbackError], "Skill staging failed and cleanup needs inspection");
          }
        } else if (created && !journal) {
          try {
            const currentParent = checkPhysicalDirectory(parentPath);
            const current = stat(temporaryPath);
            if (currentParent?.dev === parent.dev && currentParent.ino === parent.ino
              && current?.isSymbolicLink() && (!named || (current.dev === named.dev && current.ino === named.ino))) {
              unlinkSync(temporaryPath);
            }
          } catch {
            // Do not replace the publication error with a cleanup error.
          }
        }
        throw error;
      }
    });
  } catch (error) {
    throw asEntryRefusal(error, "Apply skill entry", targetPath);
  }
}

export function undoSkillEntry(options: SkillEntryTarget): SkillEntryResult {
  const { targetPath, receiptPath } = targetFor(options);
  try {
    if (!readSkillReceipt(options).receipt) return { change: "unchanged", code: "no-receipt", targetPath, receipt: receiptPath };
    return withConfigLock(receiptPath, () => {
      const staged = readSkillReceipt(options).receipt;
      if (staged && staged.installed.targetPath !== targetPath) {
        fail("profile-root-changed", targetPath, `use the recorded root ${dirname(staged.installed.targetPath)} to undo this skill`);
      }
      recover(options);
      const { receipt, image } = readSkillReceipt(options);
      if (!receipt) return { change: "unchanged", code: "no-receipt", targetPath, receipt: receiptPath };
      const installed = receipt.installed;
      if (installed.targetPath !== targetPath) {
        fail("profile-root-changed", targetPath, `use the recorded root ${dirname(installed.targetPath)} to undo this skill`);
      }
      const removed = atRecordedRoot(installed, () => removeOwned(installed));
      publishImage(receiptPath, receiptLimit, image, absentImage);
      return removed
        ? { change: "removed", targetPath, receipt: receiptPath }
        : { change: "unchanged", code: "entry-already-absent", targetPath, receipt: receiptPath };
    });
  } catch (error) {
    throw asEntryRefusal(error, "Undo skill entry", targetPath);
  }
}
