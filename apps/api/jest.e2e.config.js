/** @type {import('jest').Config} */
module.exports = {
  preset: "ts-jest",
  testEnvironment: "node",
  rootDir: "src",
  testRegex: ".*\\.e2e-spec\\.ts$",
  moduleFileExtensions: ["ts", "js", "json"],
  transform: {
    "^.+\\.ts$": [
      "ts-jest",
      {
        tsconfig: {
          module: "commonjs",
          target: "es2022",
          esModuleInterop: true,
          experimentalDecorators: true,
          emitDecoratorMetadata: true,
          strictNullChecks: true,
          skipLibCheck: true,
          // Transpile only: `pnpm typecheck` covers the specs, and type-checking here takes the one process past 2 GB in CI.
          isolatedModules: true,
        },
      },
    ],
  },
  globalSetup: "<rootDir>/e2e-global-setup.ts",
  testTimeout: 30000,
};
