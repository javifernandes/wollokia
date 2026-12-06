import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { createServer } from 'vite';

export function watchFrontend(server) {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  return createServer({
    root,
    configFile: false,
    plugins: [react()],
    server: {
      middlewareMode: true,
      hmr: { server },
      fs: {
        allow: ['index.html', 'src/client', 'public', 'node_modules'].map(entry => path.join(root, entry)),
        deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.local-state/**'],
      },
    },
  });
}
