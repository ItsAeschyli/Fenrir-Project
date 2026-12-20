import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// "npm run build" çıktısı react/dist içine yazılır; aiolus_server.py onu yayımlar.
// Geliştirirken (npm run dev) veri ve istekler çalışan Python sunucusundan gelir.
const py = "http://127.0.0.1:8777";
export default defineConfig({
  plugins: [react()],
  build: { chunkSizeWarningLimit: 700 },
  server: { port: 5173, proxy: { "/data": py, "/api": { target: py, changeOrigin: true } } }
});
