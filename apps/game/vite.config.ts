import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { contentAssets } from '../../scripts/content-assets';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    contentAssets('arena-training-hall', '../../arenas/training-hall', import.meta.url),
  ],
  // The mannequin skeleton textures are the Studio fixtures, served from this app's own origin
  // without copying them (until a character package exists).
  publicDir: '../studio/public',
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
});
