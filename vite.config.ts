import { defineConfig } from "vite";

export default defineConfig({
  // Served from the root of the custom domain (public/CNAME), so no sub-path.
  base: "/",
  server: {
    host: "0.0.0.0",
    port: 5173,
    allowedHosts: ["santa-ride-dev.danmoulson.com"],
    // Bind-mounted Windows folders don't deliver file events into the container.
    watch: { usePolling: true },
  },
});