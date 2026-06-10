# KeyForge

> Clone any repo and get it running in seconds.

KeyForge is a local, offline-first CLI for the **local dev onboarding problem**: you copy a repo URL, clone it, hunt through the README, guess the install command, find the `.env.example`, and chase down API keys across four browser tabs before the app will even start.

KeyForge collapses that into one command:

```bash
kf https://github.com/owner/repo
```

It asks where to clone, clones the repo, detects the tech stack(s), installs the dependencies, and tells you exactly which API keys the project needs — without you reading a single setup doc.

> **Status:** Phase 1 (CLI MVP). KeyForge currently **detects** required API keys and reports them; it does not yet write `.env` files or manage credentials. The encrypted keychain, profiles, and GUI are on the [roadmap](#roadmap).

---

## Features

- **One-command setup** — `kf <repo-url>` runs the whole clone → detect → install → report pipeline.
- **Interactive destination** — clone into `./<repo-name>` or any directory you choose.
- **Multi-stack detection** — handles repos with more than one stack (e.g. a Node frontend + Python backend) in a single pass.
- **Smart package-manager selection** — picks `npm`/`yarn`/`pnpm`/`bun` from the lockfile present.
- **npm audit fix** — after a clean `npm install`, KeyForge checks for vulnerabilities and runs `npm audit fix` (it never auto-applies breaking `--force` fixes).
- **Python environment choice** — for pip-based projects, choose where dependencies go: a local `.venv` (recommended), globally, a **conda** env, or a **uv** env.
- **Tool availability checks** — if you pick `conda`/`uv` (or need `python`) and it isn't found, KeyForge tells you whether it's **missing** or **installed but not on your PATH** (probing the standard install locations), then lets you re-select.
- **API key detection** — scans `.env.example`/`.env.sample`/`.env.template` **and** the README/docs, and labels each required key with its provider (OpenAI, Anthropic, GitHub, Stripe, AWS, Supabase, and more).
- **Open when done** — launch the project in VS Code or a new terminal, or just finish.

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

## Install

Requires **Node.js 20+** and **git** on your PATH.

```bash
git clone https://github.com/Developerr86/keyforge
cd keyforge
npm install
npm run build
npm link        # makes `kf` and `keyforge` available globally
```

Undo the global link anytime with `npm unlink -g keyforge`.

---

## Usage

```bash
# Primary flow — clone and set up a repo
kf https://github.com/owner/repo

# Equivalent explicit subcommand
keyforge clone https://github.com/owner/repo
```

### Options

```
-d, --dest <path>     Destination directory (skips the prompt)
--open <target>       Open after setup: vscode | terminal | none
--no-install          Detect stacks but skip running install commands
-v, --version         Print the version
-h, --help            Show help
```

### Example

```bash
$ kf https://github.com/owner/some-api

▸ Cloning some-api
  ✓ Cloned into /home/you/some-api

▸ Detecting tech stack
  ✓ Node.js (pnpm)  (package.json)
  ✓ Python (pip)    (requirements.txt)

  How should KeyForge install Python (pip) dependencies?
  ❯ Local virtual env (.venv) — recommended

▸ Installing dependencies
  ...

▸ Checking for required API keys
  ! This project needs 2 credential(s). KeyForge will not set these yet:
    OPENAI_API_KEY      OpenAI    — .env.example
    DATABASE_URL        PostgreSQL — .env.example

▸ Done
  ✓ some-api is ready at /home/you/some-api
```

---

## Architecture

KeyForge keeps all business logic in a **Core Engine** with zero CLI/GUI dependencies, so the same logic can power the planned desktop GUI without drift.

```
src/
├── cli/            # Commander entry, Inquirer prompts, Chalk/Ora output (presentation only)
│   ├── commands/   # clone orchestration
│   └── ui/         # prompts + output helpers
├── core/           # Core Engine — all logic lives here
│   ├── clone.ts    # git clone + validation
│   ├── detect.ts   # dependency / stack detection
│   ├── install.ts  # install runner + npm audit fix
│   ├── python.ts   # Python env strategies (venv/global/conda/uv)
│   ├── tools.ts    # tool availability (available / not-on-path / missing)
│   ├── env.ts      # API key detection (detect-only)
│   ├── launch.ts   # open in editor / terminal
│   └── providers.ts# provider hint registry
└── shared/         # typed errors + shared interfaces
```

Built with **TypeScript** (strict mode), **Commander**, **Inquirer**, **Ora**, **Chalk**, **Execa**, and **simple-git**.

---

## Roadmap

KeyForge is built in phases:

- **Phase 1 — CLI MVP** *(current)* — clone, detect, install, report required keys.
- **Phase 2 — Keychain Core** — encrypted local credential store (AES-256-GCM); auto-inject matched keys into `.env`; key validity checking per provider.
- **Phase 3 — Polish + Integration** — profiles, optional `.keyforge.json` project config, `keyforge run` for already-cloned repos, `--dry-run` / `--json`.
- **Phase 4 — GUI** — an Electron desktop app wrapping the same Core Engine.
- **Phase 5 — AI Agent Layer** *(future)* — read setup docs to fill gaps detection can't.

See [`KEYFORGE_PLAN.md`](./KEYFORGE_PLAN.md) for the full design document.

---

## License

MIT
