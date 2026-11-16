import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  if (process.env.VERCEL === "1") {
    const apiUrl = env.VITE_API_URL;
    const socketUrl = env.VITE_SOCKET_URL || apiUrl?.replace(/\/api\/?$/, "");
    for (const [name, value] of [["VITE_API_URL", apiUrl], ["VITE_SOCKET_URL", socketUrl]]) {
      if (!value) throw new Error(`${name} must be configured for a Vercel deployment.`);
      const url = new URL(value);
      if (url.protocol !== "https:" || ["localhost", "127.0.0.1"].includes(url.hostname)) {
        throw new Error(`${name} must use the deployed HTTPS API origin.`);
      }
      if (name === "VITE_API_URL" && url.pathname.replace(/\/$/, "") !== "/api") {
        throw new Error("VITE_API_URL must end in /api.");
      }
      if (name === "VITE_SOCKET_URL" && url.pathname !== "/") {
        throw new Error("VITE_SOCKET_URL must be the API origin without a path.");
      }
    }
  }
  return {
    plugins: [react()],
    server: { port: 5173, strictPort: true }
  };
});
