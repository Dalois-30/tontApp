import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Unit tests of the pure logic, the API proxies (fetch mocked: no network) and the components (rendered to
// static HTML with react-dom/server, no browser): **/*.test.ts and **/*.test.tsx.
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./", import.meta.url)) } },
  // tsconfig keeps JSX for Next ("preserve"): the tests compile it themselves.
  oxc: { jsx: { runtime: "automatic" } },
  test: {
    include: ["lib/**/*.test.ts", "app/**/*.test.ts", "components/**/*.test.tsx"],
    environment: "node",
  },
});
