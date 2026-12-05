import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdtemp, open, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { createTwoFilesPatch } from 'diff';

export function wollokWorkspace(root, executable = process.env.WOLLOK_BIN || 'wollok') {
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
    async test() {
      const revision = snapshotId(await snapshot());
      const result = await runWollok(root, executable);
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

async function runWollok(root, executable) {
  // Wollok writes its JSON log relative to cwd. Give every run a fresh report.
  const directory = await mkdtemp(path.join(tmpdir(), 'wollokia-tests-'));
  try {
    const { error, stderr } = await new Promise(resolve => {
      execFile(executable, ['test', '--skipValidations', '-p', root], {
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
        failures: (report.testsFailed ?? []).map(({ test, error: detail }) => ({
          name: test,
          detail: stripVTControlCharacters(typeof detail === 'string' ? detail :
            detail?.message ?? JSON.stringify(detail ?? '')).trim(),
        })),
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
