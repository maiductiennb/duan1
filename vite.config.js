import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { searchMiddleware } from "./server/search.js";
import { playbackMiddleware } from "./server/playback.js";

export default defineConfig({
  plugins: [
    react(),
    {
      name: "soundcloud-search",
      configureServer(server) {
        server.middlewares.use(playbackMiddleware);
        server.middlewares.use(searchMiddleware);
      },
    },
  ],
});
