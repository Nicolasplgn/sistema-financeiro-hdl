import process from 'node:process';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const port = Number(process.env.PORT) || 3000;

export default defineConfig({
  plugins: [react()],
  server: {
    host: true, // abre também pelo endereço de rede da máquina
    port,
    strictPort: true,
    watch: { usePolling: true }, // necessário em algumas instalações do Windows
    hmr: { clientPort: port },
  },
});
