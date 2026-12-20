import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);

function runNode(args) {
  const run = spawnSync(process.execPath, args, { stdio: 'inherit' });
  if (run.error) throw run.error;
  if (run.status !== 0) process.exit(run.status ?? 1);
}

function verifyArtifacts() {
  const files = ['README.md', 'AGENTS.md', 'docs/PRD.md', 'docs/handoff.md', 'docs/state.json'];
  const { features } = JSON.parse(readFileSync('docs/state.json', 'utf8'));
  for (const [id, feature] of Object.entries(features)) {
    for (const document of ['SPEC', 'PLAN', 'CONTRACT']) {
      files.push(`docs/features/${id}/${document}.md`);
    }
    if (feature.latestReport) files.push(feature.latestReport);
  }
  for (const file of files) {
    if (!existsSync(file)) throw new Error(`Artefato ausente: ${file}`);
  }
}

const sources = ['scripts', 'src', 'test'].flatMap(directory =>
  readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith('.mjs'))
    .map(entry => join(entry.parentPath, entry.name))
).sort();

verifyArtifacts();
console.log('Artefatos e sintaxe');
for (const source of sources) runNode(['--check', source]);

console.log('Testes automatizados');
const tests = sources.filter(source => source.endsWith('.test.mjs'));
if (tests.length === 0) throw new Error('Nenhum teste automatizado encontrado');
runNode(['--test', ...tests]);
