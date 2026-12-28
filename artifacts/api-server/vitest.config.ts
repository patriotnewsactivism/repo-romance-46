import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    env: {
      // Importing @workspace/db throws when DATABASE_URL is unset. Tests mock
      // the data client, so a dummy URL is enough for the suite to load.
      DATABASE_URL:
        process.env.DATABASE_URL ||
        "postgres://repofinisher:repofinisher@127.0.0.1:5432/repofinisher",
    },
  },
});
