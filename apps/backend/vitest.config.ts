import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    // The database suites migrate a fresh Postgres and start the server before their first test: slow on a cold
    // run with every suite going at once.
    hookTimeout: 30_000,
    // env.ts validates process.env on import. Unit tests never reach a real database, RPC or mail service:
    // the URLs below are placeholders, and anything that would be called is mocked in the test.
    env: {
      NODE_ENV: 'test',
      LOG_LEVEL: 'fatal',
      DATABASE_URL: 'postgres://test:test@127.0.0.1:1/stokd_test',
      JWT_SECRET: 'test-secret-test-secret-test-secret-0123456789',
      SIWE_DOMAIN: 'test.stokdapp.xyz',
      API_PUBLIC_URL: 'https://api.test.stokdapp.xyz',
      APP_URL: 'https://test.stokdapp.xyz',
      REDIS_URL: '',
      RESEND_API_KEY: '',
      ANTHROPIC_API_KEY: '',
      AGENT_SPENDER_KEY: '',
    },
  },
});
