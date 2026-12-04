/**
 * Writes the versioned coverage report (PLAN.md 4.4 item 1) and checks capability
 * evidence (PLAN.md 6.3). Exit code 1 if an advertised capability lacks evidence.
 * The release gate being closed is the expected pre-release state and is not a failure;
 * pass --gate to fail when the gate is closed (for release pipelines).
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CAPABILITIES, capabilityProblems, coverageMarkdown, coverageReport } from '@enterarch/conformance';

const root = fileURLToPath(new URL('..', import.meta.url));
const outDir = join(root, 'conformance', 'reports');
mkdirSync(outDir, { recursive: true });

const report = coverageReport('archimate-4');
const problems = capabilityProblems((p) => existsSync(join(root, p)));

writeFileSync(join(outDir, 'coverage-archimate-4.json'), `${JSON.stringify({ ...report, capabilities: CAPABILITIES, capabilityProblems: problems }, null, 2)}\n`);
writeFileSync(join(outDir, 'coverage-archimate-4.md'), coverageMarkdown(report));

const t = report.totals;
console.log(`Coverage ${report.editionName} (${report.revisions.inventory}): ${t.reviewed} reviewed · ${t.provisional} provisional · ${t.unresolved} unresolved`);
console.log(`Release gate: ${report.releaseGate.open ? 'OPEN' : 'CLOSED'} (${report.releaseGate.blockers} blocking records)`);
for (const r of report.releaseGate.reasons) console.log(`  - ${r}`);
console.log(`Wrote conformance/reports/coverage-archimate-4.{json,md}`);

if (problems.length) {
  console.error('Capability evidence problems:');
  for (const p of problems) console.error(`  - ${p}`);
  process.exitCode = 1;
}
if (process.argv.includes('--gate') && !report.releaseGate.open) process.exitCode = 1;
