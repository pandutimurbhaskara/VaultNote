/** @type {import('jest').Config} */
module.exports = {
  preset: 'jest-expo',
  testMatch: ['<rootDir>/tests/**/*.test.(ts|tsx)'],
  // pnpm layout: allow the .pnpm store segment, then filter on the real package
  // name at the second node_modules/ segment.
  transformIgnorePatterns: [
    'node_modules/(?!(\\.pnpm|(jest-)?react-native|@react-native(-community)?|expo(nent)?|@expo(nent)?|@expo-google-fonts|react-navigation|@react-navigation|react-native-executorch|@op-engineering|react-native-enriched-markdown|react-native-audio-api|victory-native|@shopify/react-native-skia|react-native-svg|zustand|yaml))',
  ],
  moduleNameMapper: {
    // CSS stub must precede the @/ alias so `@/global.css` resolves to the mock
    '\\.css$': '<rootDir>/tests/mocks/style-mock.js',
    // Native modules → Node-backed test doubles (real SQLite via better-sqlite3)
    '^expo-crypto$': '<rootDir>/tests/mocks/expo-crypto.ts',
    '^expo-file-system$': '<rootDir>/tests/mocks/expo-file-system.ts',
    '^@op-engineering/op-sqlite$': '<rootDir>/tests/mocks/op-sqlite.ts',
    '^@/(.*)$': '<rootDir>/src/$1',
  },
  clearMocks: true,
};
