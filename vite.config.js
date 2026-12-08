import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { searchMiddleware } from "./server/search.js";

export default defineConfig({
  plugins: [
    react(),
    {
      name: "soundcloud-search",
      configureServer(server) {
        server.middlewares.use(searchMiddleware);
      },
    },
  ],
});
