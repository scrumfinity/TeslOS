import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests",
  workers: 1,
  timeout: 30000,
  use: { baseURL: "http://localhost:3100" },
  webServer: {
    command: "npm start -- -p 3100 -H localhost",
    url: "http://localhost:3100",
    env: {
      TESLOS_E2E: "1",
      TESLOS_PUBLIC_MEDIA: JSON.stringify({
        demo123film: { video: "https://studio.example/test.webm" },
        tt111: {
          video: "https://studio.example/film.webm",
          audio: "https://studio.example/audio.ogg",
        },
      }),
    },
    reuseExistingServer: false,
  },
});
