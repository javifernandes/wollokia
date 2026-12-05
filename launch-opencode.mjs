import { spawn } from 'node:child_process';
import { appAgentEnvironment } from './agent-config.mjs';

if (!process.env.WOLLOKIA_STATE_DIR) throw new Error('Falta WOLLOKIA_STATE_DIR.');
const env = await appAgentEnvironment(process.env.WOLLOKIA_STATE_DIR);
const child = spawn('opencode', [
  'serve', '--hostname', '127.0.0.1', '--port', process.argv[2],
], { cwd: process.env.WOLLOKIA_REPO, env, stdio: 'inherit' });

child.once('error', error => {
  console.error(error.message);
  process.exitCode = 1;
});
child.once('exit', code => { process.exitCode = code ?? 1; });
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => child.kill(signal));
}
