import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstat, readdir, readFile } from 'node:fs/promises';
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

function runWollok(root, executable) {
  return new Promise(resolve => {
    execFile(executable, ['test', '--skipValidations', '-p', './'], {
      cwd: root, encoding: 'utf8', timeout: 60_000, maxBuffer: 256 * 1024,
    }, (error, stdout, stderr) => {
      const errorText = error?.code === 'ENOENT' ? 'Wollok CLI no está disponible.' :
        error?.killed ? 'Wollok CLI superó el tiempo máximo de 60 segundos.' :
        error && typeof error.code !== 'number' ? error.message : '';
      const output = stripVTControlCharacters([stdout, stderr, errorText].filter(Boolean).join('\n')).trim();
      resolve({
        status: errorText ? 'error' : error ? 'failed' :
          /^Running 0 tests\.\.\./m.test(output) ? 'empty' : 'passed',
        code: error ? (typeof error.code === 'number' ? error.code : null) : 0,
        output,
      });
    });
  });
}
