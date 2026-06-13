// Shared interactive Python-strategy prompt for `kf clone` and `kf run`.
// Asks which environment to install into, then verifies the chosen strategy's
// tool is usable (probing PATH + known install locations), letting the user
// re-select or proceed anyway.

import { requiredToolFor } from '../core/python.js';
import { checkTool } from '../core/tools.js';
import type { PythonEnvStrategy } from '../shared/types.js';
import { ui } from './ui/output.js';
import { promptCondaEnvName, promptPythonEnv, promptReselectEnv } from './ui/prompts.js';

export async function resolvePythonStrategy(
  stackLabel: string,
  defaultEnvName: string,
): Promise<{ strategy: PythonEnvStrategy; envName: string | undefined }> {
  ui.blank();
  let strategy = await promptPythonEnv(stackLabel);

  for (;;) {
    const tool = requiredToolFor(strategy);
    const check = await checkTool(tool);
    if (check.status === 'available') break;

    ui.blank();
    if (check.status === 'not-on-path') {
      ui.warn(
        `${check.tool} is installed but not on your PATH${check.foundAt ? ` (found at ${check.foundAt})` : ''}.`,
      );
    } else {
      ui.warn(`${check.tool} isn't installed.`);
    }
    if (check.hint) ui.dim(check.hint);
    ui.blank();

    const reselect = await promptReselectEnv(check.tool);
    if (!reselect) break; // proceed anyway with the current strategy
    strategy = await promptPythonEnv(stackLabel);
  }

  const envName = strategy === 'conda' ? await promptCondaEnvName(defaultEnvName) : undefined;
  return { strategy, envName };
}
