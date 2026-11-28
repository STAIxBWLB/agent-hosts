# Skill root verification

Probes used separate scratch homes, working directories, and host overrides. Network access was blocked for skill discovery. The ACP probes for Kimi and Antigravity allowed loopback only for their local server. Each positive fixture contained a minimal `SKILL.md` with a unique name. Default and override runs used the same binary or bundle for each version.

| Host and version | Probe | Observed default and override |
| --- | --- | --- |
| Claude Code 2.1.332 | `claude -p hi --debug-file <scratch-log>` with scratch skill fixtures present and absent | Debug output watched `$HOME/.claude/skills` by default, then `$CLAUDE_CONFIG_DIR/skills` with the override. Moving the fixture directory out of the search path reduced the logged skill attachment count in both cases, before the request reached authentication. |
| Codex 0.172.0 | `codex app-server` with `initialize`, `initialized` and `skills/list` using the scratch working directory | The reply listed the fixture from `$HOME/.codex/skills` by default and from `$CODEX_HOME/skills` with the override. A separate `$HOME/.agents/skills` fixture remained discoverable with the override. |
| Pi 1.6.1 | `pi --mode rpc` with `get_commands` | The user-scoped skill command named the fixture from `$HOME/.pi/agent/skills` by default and from `$PI_CODING_AGENT_DIR/skills` with the override. |
| Qwen Code 0.26.9 and 0.27.1 | `qwen --version` and Node importing each bundle's `SkillManager`, calling `loadSkill(name, "user")` | The loader returned the fixture from `$HOME/.qwen/skills` with an empty override and from `$QWEN_HOME/skills` with both an absolute override and a tilde override. It selected the overridden Qwen root in place of the default Qwen root. The 0.27.1 bundle was staged offline from the local npm cache. |
| OpenCode 1.19.5 | `opencode debug skill` | The default fixture came from `$HOME/.config/opencode/skills`. With both overrides set, the command loaded distinct fixtures from `$XDG_CONFIG_HOME/opencode/skills` and `$OPENCODE_CONFIG_DIR/skills`. For matching names it chose the fixture from `OPENCODE_CONFIG_DIR`. The package selects that higher-priority installation root when set. |
| Gemini CLI 0.67.0 | `gemini skills list --all` | The CLI listed the fixture from `$HOME/.gemini/skills` by default and from `$GEMINI_CLI_HOME/.gemini/skills` with the override. |

The resolver applies package path policy to overrides, including refusal of relative paths and the optional managed-profile redirect for Claude and Codex. The probes establish the native roots and the precedence noted above. The maintainer reported that Orca's Claude and Codex profile `home/skills` entries link to the corresponding personal skill directories. Fixture tests cover redirect selection and refusal to follow a linked recorded root during mutation.

## Deferred hosts

- Antigravity 1.5.18 initialized ACP, then required authentication for `session/new`. Its paths and precedence remain unverified at that version. [Google Antigravity customization discovery](https://antigravity.google/docs/customization-discovery?tab=cli)
- Kimi Code 2.7.2 also required authentication for ACP `session/new`. The documented Kimi root is a lead for a later versioned probe.
- Jcode 1.0.3 has no `skill` list subcommand. Source for the reported build identifies a loader, but scratch CLI probes did not establish root and override behavior. [Jcode skill loader](https://github.com/1jehuang/jcode/blob/a0ae514c4/crates/jcode-base/src/skill.rs)
