import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdtemp, open, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { createTwoFilesPatch } from 'diff';
import { Describe, Package, Test, parse } from 'wollok-ts';

function discoverTests(files) {
  const cases = [];
  function visit(node, file, parents = [], group = null) {
    if (node.is(Test)) {
      cases.push({
        id: [...parents, node.name].join('.'),
        name: node.name.slice(1, -1),
        file, group, only: node.isOnly,
        line: node.sourceMap?.start.line ?? null,
      });
    } else if (node.is(Package) || node.is(Describe)) {
      for (const member of node.members) {
        visit(member, file, [...parents, node.name], node.is(Describe) ? node.name.slice(1, -1) : group);
      }
    }
  }
  for (const [file, source] of files) {
    if (!file.endsWith('.wtest')) continue;
    const parsed = parse.File(file).parse(source);
    if (parsed.status) visit(parsed.value, file);
  }
  return cases.map(test => ({
    ...test,
    runnable: cases.filter(candidate => candidate.file === test.file && candidate.name === test.name &&
      (!test.group || candidate.group === test.group)).length === 1,
  }));
}

export function wollokWorkspace(root, executable = process.env.WOLLOK_BIN || 'wollok') {
  let catalog;
  function testsFor(files, revision) {
    if (catalog?.revision !== revision) catalog = { revision, cases: discoverTests(files) };
    return catalog.cases;
  }
  async function snapshot() {
    const files = new Map();
    async function walk(relative) {
      const folder = path.join(root, relative);
      const entries = await readdir(folder, { withFileTypes: true });
      for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
        if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
        const name = path.join(relative, entry.name);
        if (entry.isDirectory()) await walk(name);
        if (entry.isFile() && /\.(?:wlk|wtest|wpgm)$/.test(name)) {
          const source = path.join(root, name);
          if ((await lstat(source)).size > 1024 * 1024 || files.size >= 500) {
            throw new Error('El proyecto excede el límite del snapshot.');
          }
          files.set(name, await readFile(source, 'utf8'));
        }
      }
    }
    await walk('');
    return files;
  }

  return {
    snapshot,
    async exercise() {
      let file;
      try {
        file = await open(path.join(root, 'enunciado.md'), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
        const info = await file.stat();
        if (!info.isFile() || info.size > 256 * 1024) throw new Error('Enunciado inválido o demasiado grande.');
        return await file.readFile('utf8');
      } catch (error) {
        if (error.code === 'ENOENT') return null;
        throw error;
      } finally {
        await file?.close();
      }
    },
    async listTests() {
      const files = await snapshot();
      return testsFor(files, snapshotId(files));
    },
    async test(testId) {
      const files = await snapshot();
      const revision = snapshotId(files);
      const cases = testsFor(files, revision);
      const selected = testId ? cases.find(test => test.id === testId && test.runnable) : undefined;
      if (testId && !selected) throw new Error('El test ya no está disponible para ejecución individual.');
      const result = await runWollok(root, executable, selected);
      const only = cases.find(test => test.only);
      const targets = selected ? [selected] : only ? [only] : cases;
      const failures = new Map(result.failures?.map(failure => [failure.name, failure.detail]));
      const complete = result.counts &&
        result.counts.passed + result.counts.failed + result.counts.errored === targets.length &&
        failures.size === result.counts.failed + result.counts.errored &&
        [...failures.keys()].every(name => targets.some(test => test.id === name));
      result.cases = cases.map(test => ({
        ...test,
        status: targets.includes(test) ? failures.has(test.id) ? 'failed' : complete ? 'passed' : 'idle' :
          only && !selected ? 'skipped' : 'idle',
      }));
      if (selected) result.selected = selected.id;
      return { ...result, revision, changedWhileRunning: revision !== snapshotId(await snapshot()) };
    },
  };
}

export function snapshotId(files) {
  const hash = createHash('sha256');
  for (const entry of [...files].sort(([a], [b]) => a.localeCompare(b))) {
    hash.update(JSON.stringify(entry));
  }
  return hash.digest('hex');
}

export function accumulateTestResult(previous, current) {
  if (!current.selected || previous?.revision !== current.revision ||
      previous.changedWhileRunning || current.changedWhileRunning || !previous.cases?.length) return current;

  const selected = current.cases.find(test => test.id === current.selected);
  if (!selected || selected.status === 'idle' || current.status === 'error') {
    return current.message ? { ...previous, message: current.message } : previous;
  }

  const priorCases = new Map(previous.cases.map(test => [test.id, test]));
  const cases = current.cases.map(test => test.id === selected.id ? test : {
    ...test, status: priorCases.get(test.id)?.status ?? test.status,
  });
  const failures = [...(previous.failures ?? []).filter(failure => failure.name !== selected.id),
    ...(current.failures ?? [])];
  const errored = failures.filter(failure => failure.kind === 'errored' ||
    (failure.kind === undefined && !/Assertion(?:Exception|Error)/.test(failure.detail))).length;
  return {
    ...current, cases, failures,
    counts: { passed: cases.filter(test => test.status === 'passed').length, failed: failures.length - errored, errored },
    status: failures.length ? 'failed' : 'passed',
    code: failures.length ? 2 : 0,
  };
}

export function changesBetween(before, after) {
  return [...new Set([...before.keys(), ...after.keys()])].sort().flatMap(file => {
    if (before.get(file) === after.get(file)) return [];
    return [{
      file,
      patch: createTwoFilesPatch(
        before.has(file) ? `a/${file}` : '/dev/null',
        after.has(file) ? `b/${file}` : '/dev/null',
        before.get(file) ?? '',
        after.get(file) ?? '',
      ),
    }];
  });
}

async function runWollok(root, executable, selected) {
  // Wollok writes its JSON log relative to cwd. Give every run a fresh report.
  const directory = await mkdtemp(path.join(tmpdir(), 'wollokia-tests-'));
  try {
    const { error, stderr } = await new Promise(resolve => {
      const options = selected ? [`--file=${selected.file}`, `--test=${selected.name}`,
        ...(selected.group ? [`--describe=${selected.group}`] : [])] : [];
      execFile(executable, ['test', '--skipValidations', '-p', root, ...options], {
        cwd: directory, encoding: 'utf8', timeout: 60_000, maxBuffer: 256 * 1024,
      }, (error, _stdout, stderr) => resolve({ error, stderr }));
    });
    const code = error ? (typeof error.code === 'number' ? error.code : null) : 0;
    const report = await readReport(directory);
    if (report && (code === 0 || code === 2)) {
      const { ok, failed, errored } = report.result;
      return {
        status: failed || errored ? 'failed' : ok ? 'passed' : 'empty',
        code, counts: { passed: ok, failed, errored },
        failures: (report.testsFailed ?? []).map(({ test, error }) => {
          const detail = stripVTControlCharacters(typeof error === 'string' ? error :
            error?.message ?? JSON.stringify(error ?? '')).trim();
          return {
            name: test, detail,
            kind: !failed || (errored && !/Assertion(?:Exception|Error)/.test(detail)) ? 'errored' : 'failed',
          };
        }),
      };
    }
    const message = error?.code === 'ENOENT' ? 'Wollok CLI no está disponible.' :
      error?.killed ? 'Wollok CLI no terminó dentro del límite de ejecución.' :
      stripVTControlCharacters(stderr ?? '').trim() ||
        'Wollok no produjo un reporte de tests. Revisá la configuración y el código del ejercicio.';
    return { status: 'error', code, message };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function readReport(directory) {
  let log;
  try {
    log = await readFile(path.join(directory, 'log', 'wollok.log'), 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  }
  for (const line of log.trimEnd().split('\n').reverse()) {
    let event;
    try { event = JSON.parse(line); } catch { continue; }
    if (['ok', 'failed', 'errored'].every(key => Number.isInteger(event?.result?.[key]))) return event;
  }
}
