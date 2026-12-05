export type HostScope = "user" | "project";

export interface HomeOverride {
  key: string;
  rule: "trim-presence" | "empty-means-set" | "expand-tilde" | "absolute-only";
  directory: string;
}

export interface HostConfig {
  scope: HostScope;
  path: string;
  override?: HomeOverride;
  defaultSiblingRoot?: string;
  routeVariables?: readonly string[];
  mergedFiles?: readonly string[];
  personalSource?: { profile: "claude" | "codex"; orcaHomeVariable: "ORCA_USER_DATA_PATH" };
}

export type HostFormat =
  | { kind: "json"; key: string; aliases?: readonly string[] }
  | { kind: "toml"; table: readonly string[] };

export interface HostDefinition {
  id: string;
  files: readonly HostConfig[];
  format: HostFormat;
  /** Minimum fields read by the host. Additional entry fields pass through. */
  entry: Readonly<Record<string, string>>;
  verified: readonly [string, ...string[]];
}

const stdio = { command: "string", args: "string[]" } as const;
const mcpServers = { kind: "json", key: "mcpServers" } as const;

export const HOSTS = {
  claude: {
    id: "claude",
    files: [{
      scope: "user",
      path: ".claude.json",
      defaultSiblingRoot: ".claude",
      override: { key: "CLAUDE_CONFIG_DIR", rule: "trim-presence", directory: "" },
      personalSource: { profile: "claude", orcaHomeVariable: "ORCA_USER_DATA_PATH" },
    }],
    format: mcpServers,
    entry: { ...stdio, type: "stdio", env: "Record<string, string>" },
    verified: ["2.1.332"],
  },
  codex: {
    id: "codex",
    files: [{
      scope: "user",
      path: "config.toml",
      override: { key: "CODEX_HOME", rule: "trim-presence", directory: ".codex" },
      personalSource: { profile: "codex", orcaHomeVariable: "ORCA_USER_DATA_PATH" },
    }],
    format: { kind: "toml", table: ["mcp_servers"] },
    entry: stdio,
    verified: ["0.165.0", "0.172.0"],
  },
  kimi: {
    id: "kimi",
    files: [
      { scope: "user", path: "mcp.json", override: { key: "KIMI_CODE_HOME", rule: "absolute-only", directory: ".kimi-code" } },
      { scope: "project", path: ".kimi-code/mcp.json" },
    ],
    format: mcpServers,
    entry: stdio,
    verified: ["2.8.1"],
  },
  pi: {
    id: "pi",
    files: [{ scope: "user", path: "mcp.json", override: { key: "PI_CODING_AGENT_DIR", rule: "trim-presence", directory: ".pi/agent" } }],
    format: mcpServers,
    entry: stdio,
    verified: ["1.6.0", "1.6.1"],
  },
  qwen: {
    id: "qwen",
    files: [{ scope: "user", path: "settings.json", override: { key: "QWEN_HOME", rule: "expand-tilde", directory: ".qwen" } }],
    format: mcpServers,
    entry: stdio,
    verified: ["0.26.1", "0.27.1"],
  },
  jcode: {
    id: "jcode",
    files: [{ scope: "user", path: "mcp.json", override: { key: "JCODE_HOME", rule: "empty-means-set", directory: ".jcode" } }],
    format: { kind: "json", key: "servers", aliases: ["mcpServers"] },
    entry: { ...stdio, shared: "boolean" },
    verified: ["0.99.1", "1.0.3"],
  },
  opencode: {
    id: "opencode",
    files: [{
      scope: "user",
      path: "opencode/opencode.json",
      override: { key: "XDG_CONFIG_HOME", rule: "absolute-only", directory: ".config" },
      routeVariables: ["OPENCODE_CONFIG", "OPENCODE_CONFIG_DIR", "OPENCODE_CONFIG_CONTENT"],
      mergedFiles: ["opencode.jsonc", "config.json"],
    }],
    format: { kind: "json", key: "mcp" },
    entry: { type: "local", command: "string[]", enabled: "boolean" },
    verified: ["1.18.35", "1.19.5"],
  },
  gemini: {
    id: "gemini",
    files: [{ scope: "user", path: ".gemini/settings.json", override: { key: "GEMINI_CLI_HOME", rule: "absolute-only", directory: "" } }],
    format: mcpServers,
    entry: stdio,
    verified: ["0.61.0", "0.67.0"],
  },
  copilot: {
    id: "copilot",
    files: [{ scope: "user", path: "mcp-config.json", override: { key: "COPILOT_HOME", rule: "absolute-only", directory: ".copilot" } }],
    format: mcpServers,
    entry: { ...stdio, type: "local", tools: "string[]" },
    verified: ["1.0.107"],
  },
  kiro: {
    id: "kiro",
    files: [{ scope: "user", path: "settings/mcp.json", override: { key: "KIRO_HOME", rule: "trim-presence", directory: ".kiro" } }],
    format: mcpServers,
    entry: stdio,
    verified: ["3.7.1"],
  },
  agy: {
    id: "agy",
    files: [{ scope: "project", path: ".agents/mcp_config.json" }],
    format: mcpServers,
    entry: stdio,
    verified: ["1.5.18"],
  },
} as const satisfies Record<string, HostDefinition>;

export type HostId = keyof typeof HOSTS;

export interface HostSkillDefinition {
  readonly path: string;
  readonly override?: HomeOverride;
  readonly project?: string;
  readonly preferredOverride?: HomeOverride;
  readonly managedProfile?: "claude" | "codex";
  readonly verified: readonly [string, ...string[]];
}

/** Verified installation roots. Hosts may discover skills from additional locations. */
export const SKILL_HOSTS = {
  claude: {
    path: "skills",
    override: { key: "CLAUDE_CONFIG_DIR", rule: "trim-presence", directory: ".claude" },
    managedProfile: "claude",
    verified: ["2.1.332"],
  },
  codex: {
    path: "skills",
    override: HOSTS.codex.files[0].override,
    managedProfile: "codex",
    verified: ["0.172.0"],
  },
  pi: {
    path: "skills",
    override: HOSTS.pi.files[0].override,
    verified: ["1.6.1"],
  },
  qwen: {
    path: "skills",
    override: HOSTS.qwen.files[0].override,
    verified: ["0.26.9", "0.27.1"],
  },
  opencode: {
    path: "opencode/skills",
    override: HOSTS.opencode.files[0].override,
    preferredOverride: { key: "OPENCODE_CONFIG_DIR", rule: "absolute-only", directory: "" },
    verified: ["1.19.5"],
  },
  gemini: {
    path: ".gemini/skills",
    override: HOSTS.gemini.files[0].override,
    verified: ["0.67.0"],
  },
  kimi: {
    path: "skills",
    override: { key: "KIMI_CODE_HOME", rule: "absolute-only", directory: ".kimi-code" },
    project: ".kimi-code/skills",
    verified: ["2.8.1"],
  },
  jcode: {
    path: "skills",
    override: HOSTS.jcode.files[0].override,
    project: ".jcode/skills",
    verified: ["1.0.3"],
  },
  agy: {
    path: ".gemini/antigravity-cli/skills",
    project: ".agents/skills",
    verified: ["1.5.20"],
  },
} as const satisfies Partial<Record<HostId, HostSkillDefinition>>;

export type SkillHostId = keyof typeof SKILL_HOSTS;
