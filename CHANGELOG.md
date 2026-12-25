# Changelog

During 0.x, a breaking API change, receipt format change, or host path change is a minor release. A new host or scope widens a closed union and also requires a minor with a changelog note. Other changes are patches. Version 1.0.0 follows the vault-mem, agent-research, and agent-mem migrations. A host definition change also requires an exact pin update in each consumer.

## Unreleased

### Patch changes

- Skill links stay owned after their volume gets a new device number, for example after a restart. Plan and undo refused untouched links with `managed-entry-changed`, and `classifySkillTarget` reported them as `foreign-symlink`. A replaced link is still refused, and the receipt format is unchanged.

## 0.7.0

### Minor changes

- `HostId` gains `kiro` for the user-scoped Kiro CLI configuration verified on 3.7.1.

## 0.6.1

### Patch changes

- Clarified undo refusal documentation, added legacy and pending receipt regression tests, and shared receipt validation between plan and undo.

## 0.6.0

### Minor changes

- `undoEntry` accepts an optional receipt owner.

### Consumer behavior changes

- When a caller receipt exists, undo refuses suite-managed entries with `suite-managed`. The suite's own undo must supply `owner: "asuite"`.
- With a caller receipt, undo also refuses relative `AGENT_SUITE_HOME` or `AGENTHUB_HOME` values with `relative-override`, and unreadable or linked suite receipts with `invalid-receipt`. These refusals leave the configuration and caller receipt untouched.

## 0.5.1

### Patch changes

- Clarified the fixture divergence table for Kimi MCP paths. Runtime behavior is unchanged.
- Added a regression test confirming that Kimi MCP and skill paths keep their absolute override under `env.HOME` when the supplied home differs.

## 0.5.0

### Minor changes

- `SkillHostId` gains `agy`, `kimi`, and `jcode` with verified user and project skill roots. Pass an explicit `workspaceRoot` when requesting project roots.

### Consumer behavior changes

- `HostSkillDefinition.override` is now optional. Check for an override before reading its fields. For a generic `SKILL_HOSTS[id]` lookup, narrow with `"override" in definition` before reading `definition.override`.
- Kimi MCP resolution uses `KIMI_CODE_HOME` literally, matching Kimi Code 2.8.1, the newly verified version. Values with leading spaces and space-only values now return `relative-override`. Absolute overrides under `env.HOME` keep their original location even when the supplied `home` differs. An empty value still uses the default home.

## 0.4.0

### Minor changes

- `HostId` gains `copilot` for the user-scoped Copilot CLI configuration verified on 1.0.107.
- Version 1 entry receipts accept an optional owner. `RefusalCode` gains `suite-managed` to protect entries owned by `asuite` at preview and apply.
- Added a SHA-256 manifest, package receipt fixtures, and replayable host behavior and receipt name fixtures for cross-language consumers.

## 0.3.0

### Minor changes

- Added verified host skill roots and receipt-backed skill link preview, apply and undo. Skill support includes Claude, Codex, Pi, Qwen, OpenCode, and Gemini.
- `RefusalCode` gains `invalid-skill-override`, `foreign-skill-link`, `skill-tool-marker`, `system-reserved-skill`, `unmanaged-skill-target`, and `profile-root-changed`.
- Skill link preview refuses a source directory that contains the destination, preventing recursive links during skill discovery.

## 0.2.0

### Minor changes

- `HostId` gains `"agy"` for project-scoped Antigravity configuration. The default `resolveHostPaths({ env, home })` returns `paths.agy: []` and `roots.agy: { current: [], legacy: [] }`. Consumers that iterate every host and plan an entry for each get `invalid-target` for `agy` unless they pass `scopes: ["project"]` and `workspaceRoot`.
- Verified the existing MCP configuration layouts on Codex 0.172.0, Pi 1.6.1, Qwen Code 0.27.1, Jcode 1.0.3, OpenCode 1.19.5, and Gemini CLI 0.67.0.

### Consumer behavior changes

- Vault-mem and agent-research can drop their local Antigravity project writers. Use the previous writer's workspace root to find existing receipts. See the [migration recipe](README.md#consumer-migration).

## 0.1.0

### Added

- Verified MCP path and format metadata for eight hosts, including managed-profile redirects with historical paths.
- Read-only entry preview, guarded apply and undo, and versioned receipts with retry recovery.
- Lexical JSON and TOML codecs and the Bun-compatible `realPath` helper.
- MCP-only undo compatibility with vault-mem v1, agent-research v1, and agent-mem v1 and v2 receipts.
- Recorded setup fixtures and a consumer migration recipe.
- Explicit entry removal, read-only receipt inspection, current and historical sibling roots, and legacy baseline promotion when applying a new entry.
- Recovery for interrupted replacements with the version 1 receipt schema, plus stable results for user-deleted package entries.

### Consumer behavior changes

- Vault-mem and agent-research gain `QWEN_HOME` tilde expansion and refuse an explicitly empty `JCODE_HOME`.
- Host override validation, OpenCode routing and merge checks, and Jcode interpolation checks are shared by all consumers. Refusals and unchanged undo results carry stable codes.
- Antigravity's project writer stays with each consumer pending exact-version evidence. Other recorded behavior differences are documented in the [fixture divergence table](fixtures/DIVERGENCES.md).
