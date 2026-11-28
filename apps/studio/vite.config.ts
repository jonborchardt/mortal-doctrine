import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5174,
    strictPort: true,
    // Labs are lazy routes: transform each lab component and its imports at start, not on the
    // first visit (ticket 0215: a cold server spent a test's assertion budget on it).
    warmup: { clientFiles: ['./src/labs/*/*Lab.tsx'] },
  },
  preview: { port: 4174, strictPort: true },
});
