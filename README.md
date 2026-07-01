# KeyForge

> Clone any repo, get it running, and fill its `.env` — in seconds.

KeyForge is a local, offline-first CLI for the **local dev onboarding problem**: you copy a repo URL, clone it, hunt through the README, guess the install command, find the `.env.example`, and chase down API keys across four browser tabs before the app will even start.

KeyForge collapses that into one command:

```bash
kf https://github.com/owner/repo
```

It asks where to clone, clones the repo, detects the tech stack(s), installs the dependencies, and then **fills in `.env` from your encrypted vault** — auto-injecting keys you've used before and prompting only for the ones it's never seen.

> **Status:** Phase 4 complete (v0.4.0). KeyForge now ships a **desktop GUI** (a lightweight Tauri app) on top of the same Core Engine + vault, backed by a `kf daemon` that unlocks the vault once per session. All vault data stays on your machine — no cloud, no telemetry.

---

## What's new in v4 — the desktop app

The CLI is still the single source of truth; the GUI is a visual face over the exact same logic (it shells out to `kf --json` and a local vault daemon — no reimplemented crypto or detection).

- 🖥️ **Tauri desktop app** (`gui/`) — ~10–20MB, native OS webview, not a 150MB Electron bundle.
- 🔓 **Unlock once per launch** — a new `kf daemon` holds the *derived* key (never the password) in memory and serves vault operations over a **local-only** socket (Unix domain socket / Windows named pipe), so you type your master password once.
- 🧙 **Redesigned Clone Wizard** — copy from clipboard, pick a folder, and view repository metadata (description, stars, language via the GitHub CLI `gh`) alongside required env vars pre-scanned and checked against your vault.
- 🤖 **Agent-like Setup Progress** — watch active agent tasks (cloning, package installs, key injection) in real-time with an active progress bar, key-filling micro-animations, and a toggleable developer log console.
- 🗂️ **Visual vault** — browse by category, reveal masked values on demand, validate keys, set defaults, add/edit/delete, and bulk-import variables from local `.env` files using a **"Fetch from directory"** review modal.
- 📋 **Clipboard detection** — copy a GitHub/GitLab/Bitbucket URL and the dashboard or wizard offers to instantly use it.
- 🔐 **Optional Master Password** — disable the master password in Settings to unlock GUI and CLI automatically using machine-derived keys only.
- 🗑️ **Lockscreen Reset** — click "Forgot password" to completely wipe and reset the vault to start fresh.
- 🛠️ Two additive CLI commands power the GUI and scripting: **`kf write-env`** (writes `.env` from a name→value payload on stdin) and **`kf <clone|run> --no-vault-match`** (returns the required env var names instead of resolving them).

---

## What's new in v3 — run, preview, and JSON

Phase 2 could clone-and-fill. Phase 3 meets you wherever your code already is:

- ▶️ **`kf run [path]`** — run the full detect → install → fill-`.env` pipeline on a project you already have locally. If a `.env` exists, it **merges** — adding only the missing vars, never overwriting your real values.
- 🔎 **`--dry-run`** — on `kf clone` and `kf run`: see exactly what KeyForge *would* do (stacks, install commands, which env vars come from the vault vs. a prompt, where it'd open) without writing a single file.
- 🤖 **`--json`** — machine-readable output on `clone`, `run`, `vault`, `keys`, and `fetch`. No colours, no prompts, just one JSON object to stdout and a clean exit code. (Vault **values are never** included.)
- ⚠️ **Machine-local path safety** — path vars flagged machine-local now ask before being injected into a fresh `.env` (and are flagged for callers in `--json`).
- 🐍 **Smarter Python detection** — `kf` now tells "installed but not on PATH" apart from "not installed", probing common install locations and spotting the Microsoft Store stub.

---

## What's new in v2 — the Vault

Phase 1 could *detect* which keys a project needed. Phase 2 actually manages them:

- 🔐 **Encrypted vault** — AES-256-GCM at `~/.config/keyforge/vault.enc`, unlocked by a master password (or a machine-derived key if you skip one).
- 🧠 **Classification engine** — every value is sorted into `api-keys`, `urls`, `ids`, `config`, or `paths`, with provider detection and a confidence score.
- ✍️ **`.env` auto-fill on clone** — matched values are injected silently; unknowns are prompted (and offered for saving). `.env` is written and added to `.gitignore` automatically.
- 📥 **Import what you already have** — `kf fetch` reads an existing project's `.env` and pulls the values into your vault.
- ✅ **Key validity checks** — ping OpenAI / Anthropic / GitHub to see if a stored key still works.

---

## Features

**Setup pipeline** (Phase 1, still here)

- **One-command setup** — `kf <repo-url>` runs the whole clone → detect → install → `.env` pipeline.
- **Interactive destination** — clone into `./<repo-name>` or any directory you choose.
- **Multi-stack detection** — handles repos with more than one stack (e.g. a Node frontend + Python backend) in a single pass.
- **Smart package-manager selection** — picks `npm`/`yarn`/`pnpm`/`bun` from the lockfile present.
- **npm audit fix** — after a clean `npm install`, checks for vulnerabilities and runs `npm audit fix` (never the breaking `--force`).
- **Python environment choice** — for pip projects: a local `.venv` (recommended), globally, a **conda** env, or a **uv** env, with tool-availability checks.
- **Open when done** — launch the project in VS Code or a new terminal.

**Vault** (Phase 2, new)

- **Encrypted, offline, local** — values are only ever written encrypted; the master password is never stored or cached between commands; `.env` is protected via `.gitignore`.
- **Smart classification** — name + value heuristics detect the category, provider, and whether a value is a secret to mask.
- **Auto-inject on clone** — matched env vars are filled from the vault (exact name → provider alias → provider match); only genuine unknowns are prompted.
- **Provider validity checks** — OpenAI, Anthropic, GitHub.
- **Multiple keys per type** — name them (`work`, `personal`), set a default, and the default is what `kf clone` injects.
- **Security-first input** — secret values are never accepted as CLI arguments (they'd leak into shell history); they're always entered at a hidden prompt.

---

## Commands

| Command | What it does |
|---|---|
| `kf <repo-url>` | Clone, detect, install, and fill `.env` from the vault |
| `kf run [path]` | Same pipeline on an **existing** local project (merges into any current `.env`) |
| `kf add [type]` | Add a key / URL / id / config / path to the vault (value entered at a hidden prompt) |
| `kf fetch` | Scan the current project's `.env` files and import the values into the vault |
| `kf vault [category]` | Browse and manage the vault (view, set default, validate, edit, delete) |
| `kf keys add\|list\|remove\|check` | Shortcuts for managing API keys |

Add `--dry-run` to `kf clone`/`kf run` to preview without writing, or `--json` to `clone`, `run`, `vault`, `keys list`, `keys check`, and `fetch` for machine-readable output.

### `kf <repo-url>` options

```
-d, --dest <path>     Destination directory (skips the prompt)
--open <target>       Open after setup: vscode | terminal | none
--no-install          Detect stacks but skip running install commands
--dry-run             Preview what KeyForge would do without writing anything
--json                Machine-readable JSON output (no prompts, no colour)
-v, --version         Print the version
-h, --help            Show help
```

### `kf run [path]` options

```
--open <target>       Open after setup: vscode | terminal | none
--no-install          Skip dependency installation (only fill .env)
--no-env              Skip .env injection (only run installs)
--dry-run             Preview without writing anything
--json                Machine-readable JSON output
```

### `kf vault` / `kf fetch` options

```
kf vault [category] --list     Print entries non-interactively (no browser)
kf vault [category] --json     Machine-readable entries (never includes values)
kf fetch --dir <path>          Scan a specific project directory (defaults to cwd)
kf fetch --json                Scan + classify only (no import, no values)
kf keys list --json            Stored keys as JSON
kf keys check --json           Per-key validation results as JSON
```

---

## How it works

### Clone → set up → fill `.env`

```bash
$ kf https://github.com/owner/some-api

▸ Cloning some-api
  ✓ Cloned into /home/you/some-api

▸ Detecting tech stack
  ✓ Node.js (pnpm)  (package.json)

▸ Installing dependencies
  ...

▸ Setting up .env
  ✓ OPENAI_API_KEY      → matched vault (openai › work)    will inject
  ✓ DATABASE_URL        → matched vault (supabase)         will inject
  · STRIPE_SECRET_KEY   → not in vault                     will prompt

  1 value needs your input:

  STRIPE_SECRET_KEY  (api-keys — stripe)
    Enter value: ********
    Save to vault? (Y/n)

  ✓ Wrote .env  (3 values)
  ✓ Added .env to .gitignore

▸ Done
  ✓ some-api is ready at /home/you/some-api
```

If a project has no `.env.example`, the env step is skipped silently. If you have no vault yet, KeyForge doesn't force you to create one just to clone — every var is simply prompted.

### Building up your vault

```bash
# Add a key — value is typed at a hidden prompt, never as an argument
kf add openai

# Import everything from a project you've already set up
cd my-existing-project
kf fetch

# Browse, validate, and manage
kf vault
kf keys check        # validate all stored API keys
```

---

## Install

Requires **Node.js 20+** and **git** on your PATH.

```bash
git clone https://github.com/Developerr86/keyforge
cd keyforge
npm install
npm run build
npm link        # makes `kf` and `keyforge` available globally
```

Undo the global link anytime with `npm unlink -g keyforge`. Run the test suite with `npm test`.

### Desktop app (Tauri)

The GUI lives in `gui/` and depends on the built CLI. It additionally needs the **Rust toolchain** (`rustup`), the platform webview (WebView2 on Windows, WebKitGTK on Linux — preinstalled on macOS), and a C/C++ build toolchain.

```bash
# from the repo root, with the CLI already built (npm run build)
npm link                       # so the app can find `kf` (or set KEYFORGE_CLI)
cd gui
npm install
npm run tauri dev              # run the app in development
npm run tauri build            # produce an installer (e.g. NSIS .exe on Windows)
```

The app never reimplements vault or detection logic — it calls the same `kf` CLI and a local `kf daemon`.

---

## Supported stacks

| Marker file | Stack | Install |
|---|---|---|
| `package.json` | Node.js | `npm` / `yarn` / `pnpm` / `bun` (from lockfile) |
| `requirements.txt` | Python (pip) | venv / global / conda / uv |
| `pyproject.toml` | Python | `uv sync` / `poetry install` / pip |
| `Pipfile` | Python | `pipenv install` |
| `pom.xml` | Java | `mvn install` |
| `build.gradle` | Java | Gradle wrapper or `gradle build` |
| `Cargo.toml` | Rust | `cargo build` |
| `go.mod` | Go | `go mod download` |
| `composer.json` | PHP | `composer install` |
| `Gemfile` | Ruby | `bundle install` |
| `mix.exs` | Elixir | `mix deps.get` |
| `pubspec.yaml` | Dart / Flutter | `flutter pub get` |
| `Dockerfile` / `docker-compose.yml` | Docker | Detected, not auto-run |
| `Makefile` | Make | Detected; relevant targets surfaced |

---

## Security

- **Values are never CLI arguments** — pass `kf add openai`, then type the value at the hidden prompt. A value passed as an argument is detected and discarded.
- **The vault is always encrypted** — AES-256-GCM; only the salt and a non-secret config file are stored in the clear.
- **The master password is never stored** — not in config, not cached between commands. (Skip it and KeyForge falls back to a machine-derived key — less secure, but no prompt.)
- **`.env` is always protected** — after writing, `.env` is added to `.gitignore`.
- **No cloud, no telemetry** — the only outbound calls are user-initiated key-validation pings, which send nothing but the key in the auth header.

---

## Architecture

KeyForge keeps all business logic in a **Core Engine** and a **Vault** layer, both with zero CLI/GUI dependencies, so the same logic can power the planned desktop GUI without drift.

```
src/
├── cli/                 # presentation only — Commander, Inquirer, Chalk/Ora
│   ├── commands/        # clone · run · add · fetch · vault · keys
│   ├── ui/              # prompts + output helpers (+ dry-run preview, JSON emit)
│   ├── envResolve.ts    # shared vault match + prompt + machine-local + merge
│   ├── setupHooks.ts pythonPrompt.ts commandUtil.ts jsonView.ts version.ts
│   └── vaultSession.ts  # master-password unlock / first-run setup
├── core/                # Core Engine — clone, detect, install logic
│   ├── setup.ts         # shared detect → install → env → launch pipeline (clone + run)
│   ├── clone.ts detect.ts install.ts python.ts tools.ts launch.ts
│   ├── env.ts           # API key detection (detect-only)
│   ├── envFiles.ts      # read real .env files + .env.example names
│   ├── envWriter.ts     # write .env (merge, not clobber) + .gitignore protect
│   └── providers.ts     # provider registry (value + name + alias patterns)
├── vault/               # the Vault — zero CLI imports
│   ├── store.ts         # AES-256-GCM encrypted persistence + CRUD
│   ├── classify.ts      # classification engine (pure)
│   ├── match.ts         # match env var names → vault entries
│   └── validate.ts      # provider key validators
└── shared/              # typed errors + shared interfaces
```

Built with **TypeScript** (strict mode), **Commander**, **Inquirer** (`@inquirer/prompts` + `@inquirer/search`), **Ora**, **Chalk**, **Execa**, and **simple-git**. Encryption and UUIDs use Node's built-in `crypto`. Tests use Node's built-in `node:test`.

---

## Roadmap

KeyForge is built in phases:

- **Phase 1 — CLI MVP** ✅ — clone, detect, install, report required keys.
- **Phase 2 — Keychain Core** ✅ — encrypted local vault; classify/store/validate; auto-inject `.env` on clone; `add` / `fetch` / `vault` / `keys`.
- **Phase 3 — Polish + Integration** ✅ — `kf run` for already-local projects, `--dry-run`, `--json`, machine-local path warning, Python not-on-path probing. *(Profiles and optional `.keyforge.json` project config deferred to a later pass.)*
- **Phase 4 — GUI** ✅ — a **Tauri** desktop app (`gui/`) wrapping the same Core Engine + Vault, talking to the CLI via `--json` and a local `kf daemon`. *(Tauri replaces the originally-planned Electron — same React/TS frontend, a fraction of the footprint.)*
- **Phase 5 — AI Agent Layer** *(future)* — read setup docs to fill gaps detection can't.

See [`KEYFORGE_PLAN.md`](./KEYFORGE_PLAN.md) for the full design document.

---

## License

MIT
