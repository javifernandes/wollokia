import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

export async function localState(directory) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const file = path.join(directory, 'conversation.json');
  let data = {};
  try {
    data = JSON.parse(await readFile(file, 'utf8'));
    if (data.version !== 1) throw new Error('Versión de estado local desconocida.');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  let queued = Promise.resolve();
  return {
    data,
    save(value) {
      const bytes = JSON.stringify({ ...value, version: 1 });
      const write = queued.catch(() => {}).then(async () => {
        const temp = `${file}.${randomUUID()}.tmp`;
        await writeFile(temp, bytes, { mode: 0o600, flag: 'wx' });
        await rename(temp, file);
      });
      queued = write;
      return write;
    },
  };
}
