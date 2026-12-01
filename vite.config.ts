import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { athenaApi } from './apps/desktop/server/api.ts';

export default defineConfig({
  plugins: [react(), tailwindcss(), athenaApi(fileURLToPath(new URL('./packages/mcp/src/main.ts', import.meta.url)))],
  server: {
    watch: { ignored: ['**/.athena-workspaces/**', '**/.athena/**'] },
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.athena-workspaces/**', '**/.athena/**'] },
  },
  resolve: { alias: { '@': fileURLToPath(new URL('./apps/desktop/src', import.meta.url)) } },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'markdown-model', test: /\/node_modules\/(?:yaml|zod)\// },
            { name: 'react-runtime', test: /\/node_modules\/(?:react|react-dom|scheduler)\// },
          ],
        },
      },
    },
  },
});
