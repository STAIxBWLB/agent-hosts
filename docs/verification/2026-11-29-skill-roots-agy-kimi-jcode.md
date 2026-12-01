# Antigravity, Kimi Code, and Jcode skill roots

The observations were recorded on 2026-11-29 in [issue #21](https://github.com/STAIxBWLB/agent-hosts/issues/21). ACP probes used only `initialize` and `session/new`. The `available_commands_update` notification identified each discovered skill. Same-name `SKILL.md` fixtures used distinct descriptions to show which root won a collision. Temporary fixtures were removed after each probe.

## Kimi Code 2.8.1

- `kimi acp` in a signed-in session discovered user skills under `~/.kimi-code/skills`. A scratch `KIMI_CODE_HOME` moved that root to `$KIMI_CODE_HOME/skills` and displaced the default root.
- An empty `KIMI_CODE_HOME` used the default. A space-padded value was used literally, consistent with `defaultHomeDir` and `resolveKimiHome` in the bundled source.
- The shared `~/.agents/skills` root was still read from the OS home and lost collisions to the Kimi user root.
- Project discovery used the nearest directory containing `.git`. In precedence order, its `.kimi-code/skills` and `.agents/skills` both won over user roots.

## Antigravity 1.5.20

- `agy acp` in a signed-in session discovered six roots. In descending precedence they were project `.agents/skills`, project `_agents/skills`, `~/.gemini/antigravity-cli/skills`, `~/.gemini/config/skills`, `~/.gemini/skills`, and `~/.agents/skills`.
- `GEMINI_CLI_HOME`, `ANTIGRAVITY_HOME`, `AGY_HOME`, `GEMINI_HOME`, and `XDG_CONFIG_HOME` left the fixtures in their alternate roots undiscovered. Changing `HOME` moved the sign-in state and required authentication.

## Jcode 1.0.3 (a0ae514c4)

- A temporary `jcode serve --temporary-server` and `jcode acp` used a private socket and a scratch home. The default user root was `~/.jcode/skills`. With `JCODE_HOME`, the user root became `$JCODE_HOME/skills`.
- The shared root was `~/.agents/skills` by default and `$JCODE_HOME/external/.agents/skills` with an override. The Jcode root won collisions.
- The project roots were relative to the working directory. In descending precedence, they were `.jcode/skills`, `.agents/skills`, and `.claude/skills`, all ahead of user roots.
- The `jcode_dir` loader in `crates/jcode-storage/src/lib.rs` accepts any set `JCODE_HOME`, including an empty value. The package applies its existing `empty-means-set` refusal for empty write targets.
