# KeyForge — Plan of Action
### A Comprehensive Build Document for Claude Code

---

## Table of Contents

1. [The Problem](#1-the-problem)
2. [Why We're Solving It This Way](#2-why-were-solving-it-this-way)
3. [What Makes KeyForge Different](#3-what-makes-keyforge-different)
4. [Architecture Overview](#4-architecture-overview)
5. [Tech Stack](#5-tech-stack)
6. [Project Structure](#6-project-structure)
7. [Phase 1 — CLI MVP](#7-phase-1--cli-mvp)
8. [Phase 2 — Keychain Core](#8-phase-2--keychain-core)
9. [Phase 3 — CLI Polish + Integration](#9-phase-3--cli-polish--integration)
10. [Phase 4 — GUI (Electron)](#10-phase-4--gui-electron)
11. [Phase 5 — AI Agent Layer (Future)](#11-phase-5--ai-agent-layer-future)
12. [Security Model](#12-security-model)
13. [Config Format Spec](#13-config-format-spec)
14. [Dependency Detection Matrix](#14-dependency-detection-matrix)
15. [CLI Command Reference](#15-cli-command-reference)
16. [Development Rules for Claude Code](#16-development-rules-for-claude-code)

---

## 1. The Problem

Every developer, at some point today, will:

1. Copy a GitHub repo URL
2. `git clone` it to their machine
3. Open the README, hunt for setup instructions
4. Run `npm install` or `pip install -r requirements.txt` (or both, or neither — the README is outdated)
5. Find a `.env.example` file, copy it to `.env`
6. Open 4 browser tabs to find their API keys
7. Paste keys into the `.env` manually
8. Wonder why the app still won't run
9. Realise they forgot a step

This is the **local dev onboarding problem**. It is entirely unsolved for solo developers and small teams working locally.

The problem has two distinct layers that currently require separate tools:

**Layer 1 — Setup Automation:** No native `git post-clone` hook exists. There is no standard way for a developer to say "when I clone this repo, also do X." Every tool that tries to solve this (Devbox, Dev Containers, Codespaces) requires either a heavy runtime (Nix, Docker), cloud dependency, or assumes the person who committed the repo set up the config — not the person cloning it.

**Layer 2 — Credential Management:** API keys live in a graveyard of `.env` files scattered across projects. There is no local tool that gives a developer a single view of their keys, their validity, and their usage — and also knows how to inject those keys into a new project automatically.

**The gap:** There is no tool that combines these two layers into a single, local, offline-first, lightweight workflow. That is what KeyForge builds.

---

## 2. Why We're Solving It This Way

### Why CLI First

The CLI is the minimum viable surface. It has no rendering overhead, no UI state, no Electron bootstrapping. It lets us validate the core logic — clone detection, dependency detection, credential injection, setup execution — with the least possible friction.

CLI users are also the target audience's early adopters: developers who already live in the terminal, feel the friction most acutely, and will give the best feedback.

Once the CLI is solid, the GUI is just a face on top of the same logic.

### Why Not Docker / Devbox / Nix

Devbox, Dev Containers, and Nix are excellent tools for **teams maintaining shared reproducible environments**. They solve a different problem: consistency across multiple developers on the same codebase over time.

KeyForge solves a different problem: **a solo developer or small team member wanting to clone any repo — one they didn't write — and get it running in under 60 seconds, using credentials they already own, without installing a container runtime or learning a new package manager.**

Nix requires learning. Docker requires a running daemon. Devbox requires the repo's author to have already configured a `devbox.json`. KeyForge requires none of these. It meets the developer where they are.

### Why Not Just Write a Shell Script

A shell script cannot:
- Persist a structured keychain across sessions
- Provide a queryable, encrypted credential store
- Expose a GUI for non-terminal workflows
- Detect API key validity by pinging endpoints
- Be distributed as an installable tool with versioning
- Scale to a multi-interface product

A shell script is a prototype. KeyForge is a product.

### Why a Keychain as the Core

The keychain is the **compound lever**. Once a developer's API keys are stored in KeyForge:
- Every future repo setup can be automated by referencing keychain keys
- Credential validity is observable in one place
- There is no more manual `.env` editing for known keys
- The keychain becomes infrastructure that powers all future workflows

The keychain is not a feature of the setup tool. The **setup tool is a feature of the keychain.**

---

## 3. What Makes KeyForge Different

| Feature | KeyForge | Devbox | Dev Containers | AutoSetup (shell) | 1Password/Bitwarden |
|---|---|---|---|---|---|
| Local, offline-first | ✅ | ✅ | ❌ (cloud) | ✅ | ✅ |
| No Docker/Nix required | ✅ | ❌ | ❌ | ✅ | ✅ |
| Works on repos you didn't write | ✅ | ❌ | ❌ | ✅ | N/A |
| Integrated keychain | ✅ | ❌ | ❌ | ❌ | ✅ |
| API key validity checking | ✅ | ❌ | ❌ | ❌ | ❌ |
| Auto credential injection into .env | ✅ | Partial | Partial | ❌ | ❌ |
| GUI + CLI dual interface | ✅ | CLI only | IDE only | CLI only | GUI only |
| Config declared by clone-er, not author | ✅ | ❌ | ❌ | N/A | N/A |
| AI-enhanced setup (roadmap) | ✅ | ❌ | ❌ | ❌ | ❌ |

### The Core Difference in One Sentence

Every existing tool requires either the **repo author** to pre-configure something (Devbox, Dev Containers) or the **developer to manually handle credentials** (shell scripts, password managers). KeyForge is built for the **person cloning**, not the person who wrote the repo.

---

## 4. Architecture Overview

```
keyforge/
│
├── CLI Layer                   ← Entry point: keyforge <repo-url>
│   ├── Command parser          (Commander.js)
│   ├── Interactive prompts     (Inquirer.js)
│   └── Progress output         (Ora spinners + Chalk)
│
├── Core Engine                 ← All business logic lives here
│   ├── clone.js                Git clone + validation
│   ├── detect.js               Dependency file detection
│   ├── install.js              Multi-language install runner
│   ├── env.js                  .env.example parser + injector
│   ├── launch.js               Post-setup project launch
│   └── config.js               .keyforge.json reader/writer
│
├── Keychain Module             ← Encrypted local credential store
│   ├── store.js                Encrypted key-value store
│   ├── validate.js             API key validity checker
│   └── usage.js                Usage/credit fetcher (per-provider)
│
├── GUI Layer (Phase 4)         ← Electron wrapper around Core Engine
│   ├── main.js                 Electron main process
│   ├── preload.js              IPC bridge
│   └── renderer/               React frontend
│
└── Config / Storage
    ├── ~/.config/keyforge/     Global app config
    ├── keychain.enc            Encrypted keychain store
    └── profiles/               Named credential profiles
```

**Key architectural principle:** The GUI never contains business logic. All logic lives in Core Engine. The CLI and GUI are both consumers of Core Engine. This means Core Engine can be tested independently and the GUI cannot drift from CLI behaviour.

---

## 5. Tech Stack

### Runtime
- **Node.js 20+** — cross-platform, strong ecosystem for CLI tools and Electron
- **TypeScript** — for type safety across CLI + GUI shared core

### CLI
- **Commander.js** — command parsing (`keyforge clone`, `keyforge keys add`, etc.)
- **Inquirer.js** — interactive prompts (destination folder, key selection, etc.)
- **Ora** — spinner feedback for long operations
- **Chalk** — terminal output styling
- **Execa** — running shell commands (npm install, pip install, etc.) safely

### Keychain / Storage
- **keytar** — cross-platform OS keychain integration (macOS Keychain, Windows Credential Manager, Linux libsecret). For the encrypted file fallback on systems without OS keychain.
- **crypto (Node built-in)** — AES-256-GCM encryption for the local keychain file
- **conf** — app config storage at `~/.config/keyforge/`

### Git
- **simple-git** — Node.js wrapper around Git CLI. Used for clone operations, branch detection, remote URL parsing.

### Validation (API Key Validity)
- Per-provider lightweight ping clients. No heavy SDK dependencies — just raw `fetch` calls to the cheapest validation endpoint for each supported provider.

### GUI (Phase 4)
- **Electron** — cross-platform desktop shell
- **React 18** — UI components
- **Tailwind CSS** — styling
- **Vite** — bundler for the renderer process

### Testing
- **Vitest** — unit tests for core engine
- **Mock-fs** — mocking file system in tests for dependency detection

---

## 6. Project Structure

```
keyforge/
├── package.json
├── tsconfig.json
├── vitest.config.ts
│
├── src/
│   ├── cli/
│   │   ├── index.ts             ← CLI entry point, registers all commands
│   │   ├── commands/
│   │   │   ├── clone.ts         ← `keyforge clone <url>`
│   │   │   ├── keys.ts          ← `keyforge keys <add|list|remove|check>`
│   │   │   ├── run.ts           ← `keyforge run` (setup existing local repo)
│   │   │   └── profile.ts       ← `keyforge profile <create|switch|list>`
│   │   └── ui/
│   │       ├── prompts.ts       ← All Inquirer prompt definitions
│   │       └── output.ts        ← Chalk + Ora output helpers
│   │
│   ├── core/
│   │   ├── clone.ts             ← Git clone logic
│   │   ├── detect.ts            ← Dependency file detection
│   │   ├── install.ts           ← Install runners per language
│   │   ├── env.ts               ← .env.example parser and injector
│   │   ├── launch.ts            ← Post-setup launch logic
│   │   └── config.ts            ← .keyforge.json reader
│   │
│   ├── keychain/
│   │   ├── store.ts             ← Encrypted store (read/write/delete)
│   │   ├── validate.ts          ← API key ping validators
│   │   ├── usage.ts             ← Credit/usage fetchers per provider
│   │   └── providers/           ← Per-provider validation logic
│   │       ├── anthropic.ts
│   │       ├── openai.ts
│   │       ├── github.ts
│   │       └── index.ts         ← Provider registry
│   │
│   ├── gui/ (Phase 4)
│   │   ├── main.ts              ← Electron main process
│   │   ├── preload.ts           ← IPC bridge
│   │   └── renderer/
│   │       ├── App.tsx
│   │       ├── pages/
│   │       └── components/
│   │
│   └── shared/
│       ├── types.ts             ← Shared TypeScript interfaces
│       ├── constants.ts         ← App-wide constants
│       └── errors.ts            ← Custom error classes
│
├── tests/
│   ├── core/
│   └── keychain/
│
└── dist/                        ← Compiled output
```

---

## 7. Phase 1 — CLI MVP

**Goal:** A working CLI that can clone a repo, detect its dependency type, run the install, read `.env.example`, and ask the user to fill in missing values.

No keychain in this phase. Keys are prompted manually and written to `.env`. The point of Phase 1 is to validate the entire clone-to-running pipeline.

### Phase 1 Features

- `keyforge clone <repo-url>` command
- Ask user for destination directory (default: current dir + repo name)
- Clone the repo using `simple-git`
- Run dependency detection (see matrix in Section 14)
- Execute detected install commands in sequence
- Parse `.env.example` (if present), prompt user for each value
- Write populated `.env` to project root
- Optional: ask "open project after setup?" and launch in VS Code or terminal

### Phase 1 — File-by-file Breakdown

#### `src/cli/commands/clone.ts`

```typescript
// Responsibilities:
// 1. Accept <repo-url> as argument
// 2. Validate it's a valid GitHub/GitLab/Bitbucket URL
// 3. Prompt for destination via Inquirer
// 4. Prompt for "open after setup?" checkbox
// 5. Call core/clone.ts → core/detect.ts → core/install.ts → core/env.ts → core/launch.ts
// 6. Show Ora progress spinners at each stage
// 7. Handle errors gracefully with human-readable messages
```

#### `src/core/clone.ts`

```typescript
// Responsibilities:
// 1. Accept repoUrl + destinationPath
// 2. Validate destination doesn't already exist (or ask to overwrite)
// 3. Run: simple-git().clone(repoUrl, destinationPath)
// 4. Return cloned repo path
// 5. Throw CloneError with reason on failure
```

#### `src/core/detect.ts`

```typescript
// Responsibilities:
// 1. Accept a directory path
// 2. Check for the presence of known config files (see Detection Matrix)
// 3. Return an array of DetectedStack objects: { type, installCommand, postInstall? }
// 4. Handle multiple stacks in one repo (e.g. Node frontend + Python backend)
// Example return:
// [
//   { type: 'node', installCommand: 'npm install', postInstall: null },
//   { type: 'python', installCommand: 'pip install -r requirements.txt', postInstall: null }
// ]
```

#### `src/core/install.ts`

```typescript
// Responsibilities:
// 1. Accept array of DetectedStack objects
// 2. Run each install command using Execa in the project directory
// 3. Stream output to terminal (don't swallow stdout/stderr)
// 4. Handle non-zero exit codes and throw InstallError with context
// 5. For Python: check if venv should be created first
// 6. For Node: detect npm vs yarn vs pnpm from lockfile presence
```

#### `src/core/env.ts`

```typescript
// Responsibilities:
// 1. Check if .env.example exists in project root
// 2. If yes, parse all KEY=VALUE or KEY= lines
// 3. For each key with an empty value, add to "required keys" list
// 4. For each key with a placeholder value (e.g. YOUR_KEY_HERE), add to list
// 5. Return: { requiredKeys: string[], optionalKeys: string[], rawTemplate: string }
// Phase 1: CLI will prompt user for each required key value
// Phase 2: CLI will offer "use from keychain" for each key
```

#### `src/core/launch.ts`

```typescript
// Responsibilities:
// 1. Accept projectPath + userChoice (vscode | terminal | none)
// 2. For 'vscode': run `code <projectPath>`
// 3. For 'terminal': spawn a new shell session in projectPath
// 4. For 'none': print success summary and exit
```

### Phase 1 Success Criteria

- [ ] `keyforge clone https://github.com/some/repo` works end to end
- [ ] Node, Python, and Java projects all detected and installed correctly
- [ ] `.env` populated from `.env.example` prompts
- [ ] Errors give the user actionable messages, not stack traces
- [ ] Works on macOS, Linux, and Windows

---

## 8. Phase 2 — Keychain Core

**Goal:** Build the encrypted local keychain. Integrate it with the clone flow so known keys are injected automatically rather than prompted manually.

### Phase 2 Features

- `keyforge keys add <name> <value>` — add a key to keychain
- `keyforge keys list` — list all stored keys (names only, not values)
- `keyforge keys show <name>` — show a specific key's value (requires confirmation)
- `keyforge keys remove <name>` — delete a key
- `keyforge keys check` — ping all stored keys against their provider APIs and report validity
- During `keyforge clone`: match `.env.example` keys against keychain, auto-inject matches, prompt only for missing ones

### Keychain Storage Design

The keychain is stored at `~/.config/keyforge/keychain.enc`.

**Schema (in-memory, before encryption):**

```typescript
interface KeychainEntry {
  id: string;                    // uuid
  name: string;                  // User-defined label e.g. "ANTHROPIC_API_KEY"
  value: string;                 // The actual key value
  provider: string | null;       // Detected or user-set provider e.g. "anthropic"
  aliases: string[];             // e.g. ["CLAUDE_KEY", "AI_API_KEY"]
  addedAt: string;               // ISO timestamp
  lastValidated: string | null;  // ISO timestamp
  isValid: boolean | null;       // null = not yet checked
  usageSummary: string | null;   // e.g. "$4.20 used / $10 limit"
  tags: string[];                // user-defined grouping
}

interface Keychain {
  version: number;
  entries: KeychainEntry[];
}
```

**Encryption:** AES-256-GCM. The encryption key is derived from the user's machine ID + a user-set master password using PBKDF2. The salt and IV are stored alongside the ciphertext in the `.enc` file. The master password is never stored.

**Keychain matching during clone:** When `env.ts` returns a list of required `.env` keys, `store.ts` is called to check if any of those key names (or their aliases) exist in the keychain. Matched keys are injected silently. Unmatched keys are prompted interactively, and the user is offered the option to save the entered value to keychain for future use.

### Phase 2 — Provider Validation Design

Each provider has a lightweight validator in `src/keychain/providers/`:

```typescript
// Interface all providers must implement
interface ProviderValidator {
  name: string;                          // "openai", "anthropic", "github"
  keyPattern: RegExp;                    // Regex to auto-detect provider from key format
  envVarPatterns: string[];              // Common env var names for this provider
  validate(key: string): Promise<ValidationResult>;
  fetchUsage?(key: string): Promise<UsageSummary | null>;
}

interface ValidationResult {
  isValid: boolean;
  reason?: string;        // e.g. "401 Unauthorized", "Key expired"
  latencyMs: number;
}
```

**Supported providers at launch:**
- OpenAI (`sk-...`) — validate via `/v1/models`, fetch usage via `/v1/usage`
- Anthropic (`sk-ant-...`) — validate via `/v1/models`
- GitHub (`ghp_...` / `github_pat_...`) — validate via `/user` endpoint
- Generic (unknown format) — mark as "unverified, manual check needed"

**More providers added iteratively:** Supabase, Vercel, Stripe, HuggingFace, Gemini, Groq, Replicate.

### Phase 2 Success Criteria

- [ ] `keyforge keys add/list/remove/check` all work
- [ ] Keychain file is encrypted at rest; plaintext never appears in filesystem
- [ ] `keyforge clone` auto-injects matched keychain keys without prompting
- [ ] Unknown keys in `.env.example` prompt the user and offer "save to keychain"
- [ ] `keyforge keys check` pings all known providers and reports valid/invalid/unknown

---

## 9. Phase 3 — CLI Polish + Integration

**Goal:** Make the CLI feel production-ready. Add profiles, better error handling, and the optional `.keyforge.json` project config.

### Phase 3 Features

#### Profiles

Profiles let a user maintain separate keychains for different contexts (work, personal, client-A, client-B).

- `keyforge profile create <name>` — create a new profile
- `keyforge profile switch <name>` — switch active profile
- `keyforge profile list` — list profiles and show which is active

All keychain operations use the active profile by default. `keyforge clone` always asks "which profile?" if more than one exists.

#### `.keyforge.json` Project Config

An optional config file that can be committed to a repo by its author, or created locally by the developer cloning it. If present, it overrides auto-detection.

```json
{
  "version": 1,
  "name": "my-project",
  "setup": {
    "install": [
      "npm install",
      "pip install -r requirements.txt"
    ],
    "env": {
      "ANTHROPIC_API_KEY": {
        "source": "keychain",
        "description": "Anthropic Claude API key",
        "required": true
      },
      "DATABASE_URL": {
        "source": "input",
        "description": "PostgreSQL connection string",
        "required": true
      },
      "PORT": {
        "source": "default",
        "value": "3000",
        "required": false
      }
    },
    "postSetup": "npm run dev",
    "openIn": "vscode"
  }
}
```

If `.keyforge.json` is present, the setup flow skips auto-detection entirely and runs exactly what is declared. This is the "repo-author opt-in" path.

#### `keyforge run` Command

For repos already cloned. Lets the user set up an existing local project without re-cloning.

```
keyforge run [path]
```

If `path` is omitted, uses current working directory.

#### Better Output

- Structured success/failure summary at the end of every `clone` or `run`
- `--verbose` flag to show full install output
- `--dry-run` flag to show what would happen without executing anything
- `--json` flag to output machine-readable results (useful for scripting and future GUI)

### Phase 3 Success Criteria

- [ ] Profile switching works and keychain is isolated per profile
- [ ] `.keyforge.json` config overrides auto-detection correctly
- [ ] `keyforge run` works on an already-cloned directory
- [ ] `--dry-run` produces accurate previews
- [ ] `--json` output is valid JSON and parseable

---

## 10. Phase 4 — GUI (Electron)

**Goal:** Build a desktop GUI that wraps the core engine. The GUI is for developers who prefer visual workflows, non-developer team members, and for the "clipboard detection → clone" flow that can't be done in CLI.

### GUI Architecture

The GUI is **not** a rewrite. It calls the same Core Engine from Phase 1–3. The Electron main process spawns or imports the core engine directly. The renderer (React) communicates via IPC.

```
Renderer (React)
     ↓ IPC (preload bridge)
Main Process (Electron)
     ↓ Direct import
Core Engine (TypeScript)
```

This means: fixing a bug in Core Engine fixes it for both CLI and GUI simultaneously.

### GUI Pages

#### 1. Home / Dashboard
- Keychain health overview: X keys stored, Y valid, Z need re-validation
- Recent setups: list of last N repos cloned with KeyForge
- Quick action: "Clone a repo" button
- Clipboard monitor: if a GitHub URL is detected in clipboard, show a non-intrusive banner: "GitHub URL detected — Clone with KeyForge?"

#### 2. Clone Wizard
- Step 1: Repo URL (pre-filled from clipboard if detected)
- Step 2: Destination folder (file picker)
- Step 3: Profile selector (which keychain to use)
- Step 4: Review — show what will be installed, what keys will be injected, what will be prompted
- Step 5: "Open after setup" toggle (VS Code / Terminal / Nothing)
- Execute: animated progress view showing each step in real time
- Summary: success/failure with full log accessible via "View details"

#### 3. Keychain Manager
- Table view: key name | provider | status (valid/invalid/unchecked) | last validated | usage
- Add key: form with name, value, provider (auto-detected or manual), tags
- Edit key: update value, aliases, tags
- Check validity: button to re-ping a single key or all keys
- Usage panel: expandable per-key view of credit/usage fetched from provider API
- Search + filter by provider, tag, validity status

#### 4. Profiles
- List of profiles
- Create / rename / delete
- Switch active profile
- Export profile to encrypted file (for backup or sharing between machines)

#### 5. Settings
- Master password management
- Default open-in preference (VS Code / terminal)
- Clipboard monitoring toggle
- Theme (light / dark / system)
- CLI path configuration

### Phase 4 Success Criteria

- [ ] Clipboard detection works and prompts the user non-intrusively
- [ ] Full clone wizard works end-to-end without touching the terminal
- [ ] Keychain manager shows all keys, statuses, and usage
- [ ] GUI and CLI produce identical outcomes for the same inputs
- [ ] App is packaged and distributable on macOS, Windows, Linux

---

## 11. Phase 5 — AI Agent Layer (Future)

**Goal:** Add an AI agent that reads a repo's README and any other setup documentation to intelligently fill in the gaps that `.env.example` and dependency detection can't handle.

This phase is explicitly deferred. Do not build toward it in Phases 1–4. The only thing to keep in mind is: **don't make architectural decisions that would block adding this layer later.**

### What the Agent Will Do

- Read `README.md`, `CONTRIBUTING.md`, `SETUP.md`, `docs/` folder
- Identify setup steps not covered by standard dependency detection
- Identify environment variables mentioned in docs but not in `.env.example`
- Generate a structured setup plan and present it to the user for confirmation before execution
- Suggest keychain key matches based on semantic similarity (e.g. README says "paste your OpenAI key" → KeyForge matches to stored `OPENAI_API_KEY`)

### Agent Design Notes (for when this phase is built)

Following the context engineering principles from the agent-creator reference:

- **Tier:** Standard (5–10 tools, single-session task, no persistent memory needed per run)
- **Tools the agent will have:**
  - `read_file(path)` — read any file in the cloned repo
  - `list_directory(path)` — explore repo structure
  - `get_keychain_keys()` — get list of available key names (not values) for matching
  - `propose_step(description, command)` — propose a setup step for user approval
  - `write_env_key(name, value)` — write an approved key to `.env`
- **Isolation:** The agent runs in a dedicated sub-process. It reads the repo; it does not execute commands. Commands are proposed to the user and executed only after explicit approval.
- **Authority order:** User approval > Agent proposal. The agent never executes anything autonomously.

---

## 12. Security Model

Security is non-negotiable for a tool that stores API keys. The following constraints must be maintained across all phases.

### Keychain Security

- **Encryption at rest:** AES-256-GCM. The keychain file is never stored in plaintext.
- **Key derivation:** The encryption key is derived using PBKDF2 (100,000 iterations, SHA-256) from the user's master password + a machine-specific salt. The master password is never stored anywhere.
- **Memory hygiene:** Key values are decrypted on demand and should not linger in memory longer than needed. Avoid storing the full decrypted keychain in a long-lived JavaScript object.
- **No cloud sync by default:** Keychain files never leave the local machine unless the user explicitly exports them.
- **File permissions:** The keychain file should be created with `0600` permissions (owner read/write only).

### CLI Security

- **No key values in CLI output by default.** `keyforge keys list` shows names only. Values require `keyforge keys show <name>` with a confirmation prompt.
- **No key values in logs.** Ensure Ora, Chalk, and any debug output never print key values. Redact values in `--verbose` and `--json` output.
- **No key values in process arguments.** `keyforge keys add OPENAI_KEY` should prompt for the value interactively (hidden input), not accept it as a CLI argument (which would be visible in shell history and `ps` output).

### `.env` File Security

- `.env` files written by KeyForge should be appended to `.gitignore` automatically if not already present.
- If `.gitignore` doesn't exist, create it with `.env` as the first entry and warn the user.

### Validation Requests

- When pinging provider APIs to validate keys, use the cheapest/lowest-privilege endpoint available.
- Never send more data than necessary. The validation request should only include the API key in the auth header — no other user data.
- Validation should be opt-in or explicitly triggered, never automatic in the background.

---

## 13. Config Format Spec

### `.keyforge.json` (project-level, optional)

Placed in repo root. Committed or local-only (add to `.gitignore` if containing sensitive defaults).

```json
{
  "version": 1,
  "name": "project-name",
  "setup": {
    "install": ["npm install"],
    "env": {
      "KEY_NAME": {
        "source": "keychain | input | default | skip",
        "keychainAlias": "OPTIONAL_OVERRIDE_NAME",
        "description": "Human-readable description shown in prompts",
        "default": "optional default value if source is default",
        "required": true
      }
    },
    "postInstall": ["npm run build"],
    "postSetup": "npm run dev",
    "openIn": "vscode | terminal | none"
  }
}
```

**`source` values:**
- `keychain` — look up from keychain; prompt if not found; offer to save
- `input` — always prompt user; offer to save to keychain
- `default` — use the `default` value; no prompt
- `skip` — don't populate this key at all

### `~/.config/keyforge/config.json` (global app config)

```json
{
  "version": 1,
  "activeProfile": "default",
  "defaultOpenIn": "vscode",
  "clipboardMonitoring": true,
  "masterPasswordHint": "optional user-set hint string"
}
```

---

## 14. Dependency Detection Matrix

`core/detect.ts` checks for the following files in order. Multiple stacks can be detected in a single repo.

| File Present | Stack Detected | Install Command | Notes |
|---|---|---|---|
| `package.json` | Node.js | `npm install` | Check for `yarn.lock` → use `yarn install`. Check for `pnpm-lock.yaml` → use `pnpm install` |
| `requirements.txt` | Python (pip) | `pip install -r requirements.txt` | Check for `venv/` or `.venv/` first; create venv if absent |
| `pyproject.toml` | Python (poetry/uv) | `poetry install` | Check for `uv.lock` → use `uv sync`. Check for `poetry.lock` → use `poetry install` |
| `Pipfile` | Python (pipenv) | `pipenv install` | — |
| `pom.xml` | Java (Maven) | `mvn install` | Requires `mvn` in PATH |
| `build.gradle` | Java (Gradle) | `./gradlew build` | Fall back to `gradle build` if no wrapper |
| `Cargo.toml` | Rust | `cargo build` | — |
| `go.mod` | Go | `go mod download` | — |
| `composer.json` | PHP | `composer install` | Requires `composer` in PATH |
| `Gemfile` | Ruby | `bundle install` | Requires `bundler` |
| `mix.exs` | Elixir | `mix deps.get` | — |
| `pubspec.yaml` | Dart/Flutter | `flutter pub get` | — |
| `Dockerfile` | Docker | Detected but not run automatically | Prompt user: "Docker project detected — run `docker-compose up`?" |
| `docker-compose.yml` | Docker Compose | Prompt | Same as above |
| `Makefile` | Make | Detect; look for `make install` or `make setup` target | Show targets to user, let them choose |

If no known config file is found, KeyForge reports: "No dependency files detected. Run setup manually or add a `.keyforge.json` config."

---

## 15. CLI Command Reference

```
keyforge clone <repo-url> [options]
  Clone and set up a repository.
  Options:
    -d, --dest <path>       Destination directory
    -p, --profile <name>    Keychain profile to use
    --open <editor>         Open in: vscode | terminal | none (default: prompt)
    --dry-run               Preview actions without executing
    --verbose               Show full install output
    --json                  Output machine-readable JSON result
    --no-install            Skip dependency installation
    --no-env                Skip .env setup
    --no-launch             Skip post-setup launch

keyforge run [path] [options]
  Set up an already-cloned local repository.
  Options: (same as clone, minus --dest)

keyforge keys add <name> [options]
  Add a key to the keychain. Value is prompted interactively.
  Options:
    -p, --provider <name>   Provider (auto-detected if omitted)
    --profile <name>        Target profile
    --alias <name>          Additional env var name alias

keyforge keys list [options]
  List all keys in the active keychain.
  Options:
    --profile <name>
    --json

keyforge keys show <name>
  Show the value of a stored key (prompts for confirmation).

keyforge keys remove <name>
  Remove a key from the keychain.

keyforge keys check [name]
  Validate one or all keys against their provider APIs.
  Options:
    --json

keyforge profile create <name>
keyforge profile switch <name>
keyforge profile list
keyforge profile delete <name>

keyforge config
  Open the global config in the default editor.
```

---

## 16. Development Rules for Claude Code

These are hard constraints to maintain throughout development. Do not violate them.

### Architecture Rules

1. **Core Engine has zero CLI dependencies.** Nothing in `src/core/` should import from `src/cli/`. Core Engine must be importable standalone.
2. **Core Engine has zero GUI dependencies.** Nothing in `src/core/` should know Electron exists.
3. **All business logic in Core Engine.** If you find yourself writing logic in a CLI command file or a React component, it belongs in Core Engine.
4. **GUI uses IPC for all core engine calls.** No direct function calls from renderer to core. Always via `preload.ts` bridge.

### Security Rules

5. **Key values never appear in CLI arguments.** Always use interactive hidden prompts for value input.
6. **Key values never appear in logs.** Sanitise all output before printing. If in doubt, redact.
7. **Keychain file always encrypted.** Never write the raw keychain JSON to disk. Always AES-256-GCM.
8. **`.env` files get `.gitignore` protection automatically.** Always check and update `.gitignore` when writing `.env`.

### Code Quality Rules

9. **TypeScript strict mode.** `"strict": true` in `tsconfig.json`. No `any` except where genuinely unavoidable, documented with a comment.
10. **Every Core Engine function has a unit test.** Especially `detect.ts`, `env.ts`, and `store.ts`.
11. **Errors are typed and human-readable.** All thrown errors must be instances of a named custom error class from `src/shared/errors.ts` and must contain a human-readable `message` suitable for display to the user.
12. **No silent failures.** Every catch block either re-throws or produces visible output. No empty catch blocks.

### Scope Rules

13. **Phase 1 ships without keychain.** Do not add keychain logic to Phase 1. Validate the pipeline first.
14. **Phase 5 (AI agent) is not designed for in Phases 1–4.** Leave the door open architecturally, but do not add AI dependencies or abstractions "for later."
15. **No cloud services in Phases 1–3.** Everything runs locally. No telemetry, no analytics, no remote config.

---

*Document version: 1.0*
*Product: KeyForge*
*Author: Ashish Tembhekar*
*Status: Ready for build*
