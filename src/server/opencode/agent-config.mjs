import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const references = [
  'asistencia-estudiante.md',
  'proceso-de-desarrollo.md',
  'wollok.md',
  'registro-automatico.md',
  'registro-manual.md',
];
export const appAgentHeading = '# Agente estudiante de Wollok.ia';
const agentDirectory = new URL('../../../agent/', import.meta.url);

export async function appAgentPrompt() {
  const adapter = await readFile(new URL('estudiante.md', agentDirectory), 'utf8');
  const registrar = fileURLToPath(new URL('scripts/registrar-interaccion.sh', agentDirectory));
  const quotedRegistrar = "'" + registrar.replaceAll("'", "'\\''") + "'";
  const sections = await Promise.all(references.map(async name => {
    const text = await readFile(new URL(`instructions/${name}`, agentDirectory), 'utf8');
    return text.replaceAll('sh scripts/registrar-interaccion.sh', `sh ${quotedRegistrar}`).trim();
  }));
  return [adapter.trim(), ...sections].join('\n\n---\n\n');
}

export async function appAgentEnvironment(stateDirectory, inherited = process.env) {
  const configHome = path.resolve(stateDirectory, 'opencode-config');
  await mkdir(configHome, { recursive: true, mode: 0o700 });
  const env = { ...inherited };
  delete env.OPENCODE_CONFIG;
  delete env.OPENCODE_CONFIG_DIR;
  return {
    ...env,
    XDG_CONFIG_HOME: configHome,
    OPENCODE_DISABLE_PROJECT_CONFIG: '1',
    OPENCODE_DISABLE_CLAUDE_CODE: '1',
    OPENCODE_DISABLE_EXTERNAL_SKILLS: '1',
    OPENCODE_PURE: '1',
    OPENCODE_ENABLE_QUESTION_TOOL: '1',
    OPENCODE_CONFIG_CONTENT: JSON.stringify({
      default_agent: 'estudiante',
      agent: {
        build: { disable: true },
        plan: { disable: true },
        estudiante: {
          description: 'Asistencia al estudiante de Wollok según la política A3.',
          mode: 'primary',
          prompt: await appAgentPrompt(),
          permission: { question: 'allow', task: 'deny' },
        },
      },
    }),
  };
}
