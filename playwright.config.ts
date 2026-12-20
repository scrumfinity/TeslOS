import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests",
  workers: 1,
  timeout: 30000,
  use: { baseURL: "http://localhost:3100" },
  webServer: {
    command: "npm start -- -p 3100 -H localhost",
    url: "http://localhost:3100",
    env: { TESLOS_E2E: "1" },
    reuseExistingServer: false,
  },
});
