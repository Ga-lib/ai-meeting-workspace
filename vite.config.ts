import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      // The API checks that Origin matches its own address, so the proxy sends the matching one.
      "/api": { target: "http://localhost:8787", headers: { origin: "http://localhost:8787" } },
    },
  },
});
