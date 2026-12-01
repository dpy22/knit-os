import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, normalizePath } from 'vite';

const root = fileURLToPath(new URL('../../', import.meta.url));
const customDb = process.env.KNITOS_DB_PATH ? normalizePath(resolve(root, process.env.KNITOS_DB_PATH)) : undefined;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  publicDir: false,
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    cors: false,
    headers: { 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer' },
    fs: {
      allow: [
        resolve(root, 'apps/desktop'),
        resolve(root, 'node_modules'),
        resolve(root, 'packages/graph-vfs/src/types.ts'),
        resolve(root, 'packages/kernel/src/types.ts'),
        resolve(root, 'site/assets/favicon.png'),
        resolve(root, 'site/assets/space-grotesk-latin.woff2'),
      ],
      deny: [
        '.env', '.env.*', '*.{crt,pem,key,p12}', '**/.git/**', '**/.knitos/**',
        '*.{db,sqlite,sqlite3}', '*.{db,sqlite,sqlite3}-{journal,shm,wal}',
        ...(customDb ? ['', '-journal', '-shm', '-wal'].map(suffix => `${customDb}${suffix}`) : []),
      ],
    },
    proxy: { '/api': { target: 'http://127.0.0.1:4317', changeOrigin: false } },
  },
});
