# Host version verification

Each CLI reported its exact version under a separate scratch `HOME`, configuration root, and working directory. The probes used an allowlisted environment and ran with network access blocked. Codex and Gemini used the installed alternatives on PATH. Qwen Code 0.27.1 came from the local npm cache into a scratch prefix. The registration method follows [PR #5](https://github.com/STAIxBWLB/agent-hosts/pull/5).

| Host | Version | Native command | Observed file, key, and entry | Result |
| --- | --- | --- | --- | --- |
| Codex | 0.172.0 | `codex mcp add fixture-mcp -- /usr/bin/true sample` | `$CODEX_HOME/config.toml` → `[mcp_servers.fixture-mcp]` with `command = "/usr/bin/true"` and `args = ["sample"]` | Passed |
| Pi | 1.6.1 | `pi mcp add fixture-mcp -- /usr/bin/true sample` | `$PI_CODING_AGENT_DIR/mcp.json` → `mcpServers.fixture-mcp` with `command: "/usr/bin/true"` and `args: ["sample"]` | Passed |
| Qwen Code | 0.27.1 | `qwen mcp add --scope user --transport stdio fixture-mcp /usr/bin/true -- sample` | `$QWEN_HOME/settings.json` → `mcpServers.fixture-mcp` with `command: "/usr/bin/true"` and `args: ["sample"]` | Passed |
| Jcode | 1.0.3 | `jcode --no-update mcp list --json` | Seeded `$JCODE_HOME/mcp.json` with `servers.fixture-mcp` containing `command: "/usr/bin/true"`, `args: ["sample"]`, and `shared: false`. Native listing reported an enabled stdio entry. A separate home confirmed the `mcpServers` alias. | Passed |
| OpenCode | 1.19.5 | `opencode mcp add fixture-mcp -- /usr/bin/true sample`, then `opencode mcp list` | With `$XDG_CONFIG_HOME/opencode/opencode.json` present, native add wrote `mcp.fixture-mcp` with `type: "local"` and `command: ["/usr/bin/true", "sample"]`. Native listing reported the package-written entry as disabled when it included `enabled: false`. | Passed |
| Gemini CLI | 0.67.0 | `gemini mcp add --scope user --transport stdio fixture-mcp /usr/bin/true -- sample` | `$GEMINI_CLI_HOME/.gemini/settings.json` → `mcpServers.fixture-mcp` with `command: "/usr/bin/true"` and `args: ["sample"]` | Passed |

On an empty OpenCode config root, native add chose `opencode.jsonc`. The package targets `opencode.json` and already refuses writes when that JSONC sibling is present, since OpenCode merges both files. The verification used a separate scratch root with an existing strict-JSON file and confirmed that the native CLI writes and reads that supported path.

For all six hosts, `resolveHostPaths` selected the observed file and `planEntry` decoded the original entry. The replacement preview left the file untouched, `applyEntry` wrote the new entry, and `undoEntry` restored the full original file byte for byte.
