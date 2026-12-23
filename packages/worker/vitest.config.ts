import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

const migrations = await readD1Migrations("./migrations");

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: {
        bindings: {
          TEST_MIGRATIONS: migrations,
          GITHUB_CLIENT_ID: "test-github-client-id",
          GITHUB_CLIENT_SECRET: "test-github-client-secret",
          OVERLEAF_CREDENTIAL_KEY: "test-credential-key-0123456789abcdef0123456789abcdef",
          SOURCE_REPO_URL: "https://github.com/example/overleaf-mcp",
          // Tests request SELF at http://localhost:8787; the origin guard must
          // accept that even when wrangler.jsonc points MCP_RESOURCE at prod.
          MCP_RESOURCE: "http://localhost:8787/mcp",
          // Existing OAuth/console tests exercise open sign-up; invite.test.ts
          // tests INVITE_ONLY="true" directly.
          INVITE_ONLY: "false",
        },
      },
    }),
  ],
  test: {
    include: ["test/**/*.test.ts"],
    setupFiles: ["./test/setup.ts"],
  },
});
