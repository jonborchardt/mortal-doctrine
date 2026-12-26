import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { contentAssets } from '../../scripts/content-assets.ts';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    contentAssets('arena-church', '../../arenas/church', import.meta.url),
    contentAssets('character-bishop', '../../characters/bishop', import.meta.url),
    contentAssets('character-dervish', '../../characters/dervish', import.meta.url),
  ],
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
});
