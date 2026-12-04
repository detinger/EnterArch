import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const TEMPLATE_PATH = fileURLToPath(new URL('../../apps/viewer/dist/viewer-template.html', import.meta.url));

/** Build the offline viewer template once if it is missing (or when ENTERARCH_E2E_BUILD=1). */
export default function globalSetup(): void {
  if (existsSync(TEMPLATE_PATH) && process.env.ENTERARCH_E2E_BUILD !== '1') return;
  execSync('npm run build:viewer', { cwd: ROOT, stdio: 'inherit' });
  if (!existsSync(TEMPLATE_PATH)) throw new Error(`Viewer build did not produce ${TEMPLATE_PATH}`);
}
