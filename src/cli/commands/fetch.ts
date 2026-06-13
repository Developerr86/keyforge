// `kf fetch` — scan the current project's env files and import into the vault.
//
// Reads .env / .env.local / *.local, classifies every variable, shows a grouped
// review screen, then imports the confirmed entries. config and paths default to
// "skip"; api-keys / urls / ids default to "import".

import path from 'node:path';
import { readProjectEnvFiles, type ParsedEnvVar } from '../../core/envFiles.js';
import { classifyVar } from '../../vault/classify.js';
import * as store from '../../vault/store.js';
import type { ClassificationResult, VaultCategory } from '../../shared/types.js';
import { ui, emitJson } from '../ui/output.js';
import { ensureVaultUnlocked, unlockForJson, type VaultKey } from '../vaultSession.js';
import { errorEnvelope } from '../jsonView.js';
import { envelopeFromError } from '../commandUtil.js';
import {
  promptCategorySelection,
  promptImportMode,
  promptItemSelection,
  promptDuplicateResolution,
  promptEntryName,
  promptConfirm,
  type CategoryChoice,
} from '../ui/prompts.js';

const CATEGORY_ORDER: VaultCategory[] = ['api-keys', 'urls', 'ids', 'config', 'paths'];
const CATEGORY_LABEL: Record<VaultCategory, string> = {
  'api-keys': 'API Keys',
  urls: 'URLs',
  ids: 'IDs',
  config: 'Config',
  paths: 'Paths',
};
/** Categories pre-checked for import. config + paths default to skip. */
const DEFAULT_IMPORT: Record<VaultCategory, boolean> = {
  'api-keys': true,
  urls: true,
  ids: true,
  config: false,
  paths: false,
};

interface Row {
  name: string;
  value: string;
  file: string;
  cls: ClassificationResult;
}

function pad(s: string, n: number): string {
  return s.length >= n ? s : s + ' '.repeat(n - s.length);
}

/** Masked for secrets, truncated for everything else. */
function displayValue(row: Row): string {
  if (row.cls.isSecret) return ui.mask(row.value);
  const v = row.value.replace(/\s+/g, ' ');
  return v.length > 32 ? v.slice(0, 31) + '…' : v;
}

export interface FetchCommandOptions {
  dir?: string;
  json?: boolean;
}

export async function runFetchCommand(opts: FetchCommandOptions = {}): Promise<void> {
  const dir = path.resolve(opts.dir ?? process.cwd());

  // --- Machine-readable: scan + classify only, no interactive import, no values.
  if (opts.json) {
    try {
      const scan = readProjectEnvFiles(dir);
      const key = store.vaultExists() ? unlockForJson() : null;
      const classified = [];
      for (const v of scan.vars) {
        const cls = classifyVar(v.name, v.value);
        const existing = store.vaultExists() ? await store.vaultGetByEnvName(v.name, key) : [];
        classified.push({
          name: v.name,
          category: cls.category,
          type: cls.type,
          confidence: cls.confidence,
          isSecret: cls.isSecret,
          isMachineLocal: cls.isMachineLocal,
          alreadyInVault: existing.length > 0,
        });
      }
      emitJson({ ok: true, command: 'fetch', scannedFiles: scan.files, classified });
    } catch (err) {
      const { code, message } = envelopeFromError(err, 'VAULT');
      emitJson(errorEnvelope(code, message));
      process.exitCode = 1;
    }
    return;
  }

  ui.banner();

  // --- Step 1: Scan --------------------------------------------------------
  ui.step('Scanning env files');
  const scan = readProjectEnvFiles(dir);
  if (scan.files.length === 0) {
    ui.warn('No .env files found in this directory.');
    ui.dim('Run kf fetch from inside a project that has a .env / .env.local.');
    return;
  }
  for (const f of scan.perFile) {
    const dupNote = f.duplicates > 0 ? ui.label.dim(`, ${f.duplicates} duplicate`) : '';
    ui.success(`${f.file}  ${ui.label.dim(`(${f.found} vars${''})`)}${dupNote}`);
  }
  ui.dim(`→ ${scan.vars.length} unique var(s) to classify`);
  if (scan.vars.length === 0) return;

  // --- Step 2: Classify ----------------------------------------------------
  const rows: Row[] = scan.vars.map((v: ParsedEnvVar) => ({
    name: v.name,
    value: v.value,
    file: v.file,
    cls: classifyVar(v.name, v.value),
  }));

  const byCategory = new Map<VaultCategory, Row[]>();
  for (const cat of CATEGORY_ORDER) byCategory.set(cat, []);
  for (const row of rows) byCategory.get(row.cls.category)!.push(row);

  // --- Step 3: Review screen ----------------------------------------------
  ui.blank();
  ui.title('Review');
  for (const cat of CATEGORY_ORDER) {
    const list = byCategory.get(cat)!;
    if (list.length === 0) continue;
    ui.info(ui.label.bold(`${CATEGORY_LABEL[cat]} (${list.length})`));
    for (const row of list) {
      ui.info(
        `  ${pad(row.name, 24)} ${pad(row.cls.type, 12)} ${ui.label.dim(displayValue(row))}`,
      );
    }
  }
  const hasPaths = byCategory.get('paths')!.length > 0;
  if (hasPaths) {
    ui.blank();
    ui.warn('Paths are machine-local and will be flagged in the vault.');
    ui.dim('They won’t be auto-injected on other machines.');
  }

  // --- Category selection --------------------------------------------------
  const categoryChoices: CategoryChoice[] = CATEGORY_ORDER.filter(
    (c) => byCategory.get(c)!.length > 0,
  ).map((c) => ({
    category: c,
    label: CATEGORY_LABEL[c],
    count: byCategory.get(c)!.length,
    defaultChecked: DEFAULT_IMPORT[c],
  }));

  ui.blank();
  const chosenCategories = await promptCategorySelection(categoryChoices);
  if (chosenCategories.length === 0) {
    ui.blank();
    ui.dim('Nothing selected — nothing imported.');
    return;
  }

  // --- Step 4: per-category individual review ------------------------------
  const selectedRows: Row[] = [];
  for (const cat of chosenCategories) {
    const list = byCategory.get(cat)!;
    ui.blank();
    const mode = await promptImportMode(CATEGORY_LABEL[cat]);
    if (mode === 'all') {
      selectedRows.push(...list);
      continue;
    }
    const picked = await promptItemSelection(
      CATEGORY_LABEL[cat],
      list.map((r) => ({ name: r.name, detail: ui.label.dim(displayValue(r)) })),
    );
    selectedRows.push(...list.filter((r) => picked.includes(r.name)));
  }

  if (selectedRows.length === 0) {
    ui.blank();
    ui.dim('Nothing selected — nothing imported.');
    return;
  }

  const key = await ensureVaultUnlocked();

  // --- Step 5: already-in-vault check --------------------------------------
  const toImport: Row[] = [];
  for (const row of selectedRows) {
    const existing = await store.vaultGetByEnvName(row.name, key);
    if (existing.length === 0) {
      toImport.push(row);
      continue;
    }
    ui.blank();
    const decision = await promptDuplicateResolution(row.name, existing[0]!.addedAt);
    if (decision === 'skip') continue;
    if (decision === 'replace') {
      for (const e of existing) await store.vaultDelete(e.id, key);
    }
    toImport.push(row);
  }

  if (toImport.length === 0) {
    ui.blank();
    ui.dim('Nothing left to import.');
    return;
  }

  // --- Step 6: optional naming of api-keys ---------------------------------
  const apiKeyRows = toImport.filter((r) => r.cls.category === 'api-keys');
  const names = new Map<string, string | null>();
  if (apiKeyRows.length > 0) {
    ui.blank();
    const wantNames = await promptConfirm(
      `Name any of these ${apiKeyRows.length} API key entries? (helps with multiple keys of one type)`,
    );
    if (wantNames) {
      for (const row of apiKeyRows) {
        ui.dim(`  ${row.name} (${row.cls.type})`);
        names.set(row.name, await promptEntryName());
      }
    }
  }

  // --- Step 7: write + summary --------------------------------------------
  const importedByCat = new Map<VaultCategory, number>();
  for (const row of toImport) {
    await store.vaultAdd(
      {
        category: row.cls.category,
        type: row.cls.type,
        name: names.get(row.name) ?? null,
        envVarName: row.name,
        value: row.value,
        provider: row.cls.provider,
        isDefault: false,
        isMachineLocal: row.cls.isMachineLocal,
        lastValidated: null,
        isValid: null,
        tags: [],
      },
      key,
    );
    importedByCat.set(row.cls.category, (importedByCat.get(row.cls.category) ?? 0) + 1);
  }

  const skippedCats = CATEGORY_ORDER.filter(
    (c) => byCategory.get(c)!.length > 0 && !importedByCat.has(c),
  );

  ui.blank();
  ui.step('Done');
  ui.success(`Imported ${toImport.length} entr${toImport.length === 1 ? 'y' : 'ies'} into the vault`);
  const parts = CATEGORY_ORDER.filter((c) => importedByCat.has(c)).map(
    (c) => `${importedByCat.get(c)} ${CATEGORY_LABEL[c].toLowerCase()}`,
  );
  if (parts.length > 0) ui.dim(`  ${parts.join(' · ')}`);
  if (skippedCats.length > 0) {
    const skips = skippedCats.map((c) => `${byCategory.get(c)!.length} ${CATEGORY_LABEL[c].toLowerCase()}`);
    ui.dim(`  Skipped: ${skips.join(' · ')}`);
  }
  ui.blank();
}
