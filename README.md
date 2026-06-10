# KeyForge

> Clone any repo, get it running, and fill its `.env` — in seconds.

KeyForge is a local, offline-first CLI for the **local dev onboarding problem**: you copy a repo URL, clone it, hunt through the README, guess the install command, find the `.env.example`, and chase down API keys across four browser tabs before the app will even start.

KeyForge collapses that into one command:

```bash
kf https://github.com/owner/repo
```

It asks where to clone, clones the repo, detects the tech stack(s), installs the dependencies, and then **fills in `.env` from your encrypted vault** — auto-injecting keys you've used before and prompting only for the ones it's never seen.

> **Status:** Phase 2 complete (v0.2.0). KeyForge now ships an **encrypted local vault** that stores, classifies, validates, and auto-injects your environment values. All vault data stays on your machine — no cloud, no telemetry.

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
| `kf add [type]` | Add a key / URL / id / config / path to the vault (value entered at a hidden prompt) |
| `kf fetch` | Scan the current project's `.env` files and import the values into the vault |
| `kf vault [category]` | Browse and manage the vault (view, set default, validate, edit, delete) |
| `kf keys add\|list\|remove\|check` | Shortcuts for managing API keys |

### `kf <repo-url>` options

```
-d, --dest <path>     Destination directory (skips the prompt)
--open <target>       Open after setup: vscode | terminal | none
--no-install          Detect stacks but skip running install commands
-v, --version         Print the version
-h, --help            Show help
```

### `kf vault` / `kf fetch` options

```
kf vault [category] --list     Print entries non-interactively (no browser)
kf fetch --dir <path>          Scan a specific project directory (defaults to cwd)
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
│   ├── commands/        # clone · add · fetch · vault · keys
│   ├── ui/              # prompts + output helpers
│   └── vaultSession.ts  # master-password unlock / first-run setup
├── core/                # Core Engine — clone, detect, install logic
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
- **Phase 3 — Polish + Integration** — profiles, optional `.keyforge.json` project config, `keyforge run` for already-cloned repos, `--dry-run` / `--json`.
- **Phase 4 — GUI** — an Electron desktop app wrapping the same Core Engine + Vault.
- **Phase 5 — AI Agent Layer** *(future)* — read setup docs to fill gaps detection can't.

See [`KEYFORGE_PLAN.md`](./KEYFORGE_PLAN.md) for the full design document.

---

## License

MIT
