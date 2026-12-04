# RAPcl Discovered Harnesses

This file documents the AI execution harnesses discovered on this machine.
Consuming applications (such as ORC, Hive Worker, or custom scripts) can discover available harnesses from `harnesses.json` or this document.

## Status on Current Host (`darwin`)

| Harness | Command | Status | Path |
|---|---|---|---|
| `agy` | `agy` | Available | `/usr/local/bin/agy` |
| `claude` | `claude` | Available | `/usr/local/bin/claude` |
| `codex` | `codex` | Available | `/opt/homebrew/bin/codex` |
| `kiro` | `kiro-cli` | Available | `/usr/local/bin/kiro-cli` |
| `opencode` | `opencode` | Available | `/usr/local/bin/opencode` |

## Canonical Invocations

### 1. `agy`
- **MAC**:
  ```bash
  caffeinate -i agy \
          --dangerously-skip-permissions \
          --effort high \
          --print-timeout 30m \
          -p "/$SKILL \"$PROMPT_FILE\""
  ```
- **Linux**:
  ```bash
  agy \
          --dangerously-skip-permissions \
          --effort high \
          --print-timeout 30m \
          -p "/$SKILL \"$PROMPT_FILE\""
  ```

### 2. `claude`
- **MAC**:
  ```bash
  caffeinate -i claude \
          --dangerously-skip-permissions \
          --effort high \
          -p "/$SKILL \"$PROMPT_FILE\""
  ```
- **Linux**:
  ```bash
  claude \
          --dangerously-skip-permissions \
          --effort high \
          -p "/$SKILL \"$PROMPT_FILE\""
  ```

### 3. `codex`
- **MAC**:
  ```bash
  caffeinate -i codex \
          --dangerously-bypass-approvals-and-sandbox \
          --no-daemon \
          exec "\$$SKILL \"$PROMPT_FILE\""
  ```
- **Linux**:
  ```bash
  codex \
          --dangerously-bypass-approvals-and-sandbox \
          --no-daemon \
          exec "\$$SKILL \"$PROMPT_FILE\""
  ```

### 4. `kiro`
- **MAC**:
  ```bash
  caffeinate -i kiro-cli chat \
          --trust-all-tools \
          --no-interactive \
          --effort high \
          "/$SKILL \"$PROMPT_FILE\""
  ```
- **Linux**:
  ```bash
  kiro-cli chat \
          --trust-all-tools \
          --no-interactive \
          --effort high \
          "/$SKILL \"$PROMPT_FILE\""
  ```

### 5. `opencode`
- **MAC**:
  ```bash
  caffeinate -i opencode run \
          --auto \
          --variant high \
          --command "$SKILL" \
          "$PROMPT_FILE"
  ```
- **Linux**:
  ```bash
  opencode run \
          --auto \
          --variant high \
          --command "$SKILL" \
          "$PROMPT_FILE"
  ```
