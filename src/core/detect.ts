// Dependency / tech-stack detection. Pure Core Engine, no CLI deps.
// Maps marker files in a repo to install commands (see Plan §14).

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { DetectedStack } from '../shared/types.js';
import { buildPythonInstallCommands } from './python.js';

function has(dir: string, file: string): boolean {
  return existsSync(path.join(dir, file));
}

function readSafe(dir: string, file: string): string {
  try {
    return readFileSync(path.join(dir, file), 'utf8');
  } catch {
    return '';
  }
}

/** Pick the Node package manager from whichever lockfile is present. */
function detectNodeManager(dir: string): { manager: string; install: string } {
  if (has(dir, 'pnpm-lock.yaml')) return { manager: 'pnpm', install: 'pnpm install' };
  if (has(dir, 'yarn.lock')) return { manager: 'yarn', install: 'yarn install' };
  if (has(dir, 'bun.lockb')) return { manager: 'bun', install: 'bun install' };
  return { manager: 'npm', install: 'npm install' };
}

export interface DetectOptions {
  platform?: NodeJS.Platform;
}

/**
 * Inspect `dir` and return every detected stack. Multiple stacks per repo
 * are supported (e.g. a Node frontend + Python backend).
 */
export function detectStacks(dir: string, options: DetectOptions = {}): DetectedStack[] {
  const platform = options.platform ?? process.platform;
  const isWin = platform === 'win32';
  const stacks: DetectedStack[] = [];

  // --- Node.js ---
  if (has(dir, 'package.json')) {
    const { manager, install } = detectNodeManager(dir);
    stacks.push({
      type: 'node',
      label: `Node.js (${manager})`,
      marker: 'package.json',
      installCommands: [install],
      autoRun: true,
      npmAudit: manager === 'npm',
    });
  }

  // --- Python: requirements.txt (pip) ---
  if (has(dir, 'requirements.txt')) {
    const target = '-r requirements.txt';
    stacks.push({
      type: 'python-pip',
      label: 'Python (pip)',
      marker: 'requirements.txt',
      // Default to a local venv; the CLI may re-ask and rebuild these.
      installCommands: buildPythonInstallCommands('venv', target, { dir, platform }),
      autoRun: true,
      python: { target },
    });
  }

  // --- Python: pyproject.toml (uv / poetry) ---
  if (has(dir, 'pyproject.toml')) {
    const pyproject = readSafe(dir, 'pyproject.toml');
    if (has(dir, 'uv.lock')) {
      stacks.push({
        type: 'python-uv',
        label: 'Python (uv)',
        marker: 'pyproject.toml',
        installCommands: ['uv sync'],
        autoRun: true,
      });
    } else if (has(dir, 'poetry.lock') || /\[tool\.poetry\]/.test(pyproject)) {
      stacks.push({
        type: 'python-poetry',
        label: 'Python (poetry)',
        marker: 'pyproject.toml',
        installCommands: ['poetry install'],
        autoRun: true,
      });
    } else {
      stacks.push({
        type: 'python-pep517',
        label: 'Python (pyproject)',
        marker: 'pyproject.toml',
        installCommands: buildPythonInstallCommands('venv', '.', { dir, platform }),
        autoRun: true,
        python: { target: '.' },
      });
    }
  }

  // --- Python: Pipfile (pipenv) ---
  if (has(dir, 'Pipfile')) {
    stacks.push({
      type: 'python-pipenv',
      label: 'Python (pipenv)',
      marker: 'Pipfile',
      installCommands: ['pipenv install'],
      autoRun: true,
    });
  }

  // --- Java: Maven ---
  if (has(dir, 'pom.xml')) {
    stacks.push({
      type: 'java-maven',
      label: 'Java (Maven)',
      marker: 'pom.xml',
      installCommands: ['mvn install'],
      autoRun: true,
    });
  }

  // --- Java: Gradle ---
  if (has(dir, 'build.gradle') || has(dir, 'build.gradle.kts')) {
    const wrapper = isWin ? 'gradlew.bat' : './gradlew';
    const hasWrapper = has(dir, isWin ? 'gradlew.bat' : 'gradlew');
    stacks.push({
      type: 'java-gradle',
      label: `Java (Gradle${hasWrapper ? ' wrapper' : ''})`,
      marker: has(dir, 'build.gradle') ? 'build.gradle' : 'build.gradle.kts',
      installCommands: [`${hasWrapper ? wrapper : 'gradle'} build`],
      autoRun: true,
    });
  }

  // --- Rust ---
  if (has(dir, 'Cargo.toml')) {
    stacks.push({
      type: 'rust',
      label: 'Rust (Cargo)',
      marker: 'Cargo.toml',
      installCommands: ['cargo build'],
      autoRun: true,
    });
  }

  // --- Go ---
  if (has(dir, 'go.mod')) {
    stacks.push({
      type: 'go',
      label: 'Go (modules)',
      marker: 'go.mod',
      installCommands: ['go mod download'],
      autoRun: true,
    });
  }

  // --- PHP ---
  if (has(dir, 'composer.json')) {
    stacks.push({
      type: 'php',
      label: 'PHP (Composer)',
      marker: 'composer.json',
      installCommands: ['composer install'],
      autoRun: true,
    });
  }

  // --- Ruby ---
  if (has(dir, 'Gemfile')) {
    stacks.push({
      type: 'ruby',
      label: 'Ruby (Bundler)',
      marker: 'Gemfile',
      installCommands: ['bundle install'],
      autoRun: true,
    });
  }

  // --- Elixir ---
  if (has(dir, 'mix.exs')) {
    stacks.push({
      type: 'elixir',
      label: 'Elixir (Mix)',
      marker: 'mix.exs',
      installCommands: ['mix deps.get'],
      autoRun: true,
    });
  }

  // --- Dart / Flutter ---
  if (has(dir, 'pubspec.yaml')) {
    stacks.push({
      type: 'dart',
      label: 'Dart / Flutter',
      marker: 'pubspec.yaml',
      installCommands: ['flutter pub get'],
      autoRun: true,
    });
  }

  // --- Docker (detected, never auto-run) ---
  if (has(dir, 'docker-compose.yml') || has(dir, 'docker-compose.yaml')) {
    stacks.push({
      type: 'docker-compose',
      label: 'Docker Compose',
      marker: has(dir, 'docker-compose.yml') ? 'docker-compose.yml' : 'docker-compose.yaml',
      installCommands: [],
      autoRun: false,
      note: 'Not run automatically. Start it yourself with `docker compose up` when ready.',
    });
  } else if (has(dir, 'Dockerfile')) {
    stacks.push({
      type: 'docker',
      label: 'Docker',
      marker: 'Dockerfile',
      installCommands: [],
      autoRun: false,
      note: 'Not run automatically. Build it yourself with `docker build .` when ready.',
    });
  }

  // --- Makefile (detected, never auto-run) ---
  if (has(dir, 'Makefile')) {
    const makefile = readSafe(dir, 'Makefile');
    const targets = [...makefile.matchAll(/^([a-zA-Z0-9_-]+):/gm)].map((m) => m[1]).filter(Boolean);
    const interesting = targets.filter((t) => /^(install|setup|init|bootstrap|deps)$/i.test(t ?? ''));
    stacks.push({
      type: 'make',
      label: 'Makefile',
      marker: 'Makefile',
      installCommands: [],
      autoRun: false,
      note: interesting.length
        ? `Not run automatically. Relevant targets: ${interesting.map((t) => `make ${t}`).join(', ')}`
        : 'Not run automatically. Inspect the Makefile for a setup target.',
    });
  }

  return stacks;
}
