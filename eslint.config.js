import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';
import globals from 'globals';

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/dist-lab/**',
      '**/node_modules/**',
      '**/coverage/**',
      '**/playwright-report/**',
      '**/test-results/**',
      '**/.worktrees/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.ts'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
    },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports' },
      ],
      eqeqeq: ['error', 'always'],
      'no-console': ['warn', { allow: ['warn', 'error', 'info'] }],
      'prefer-const': 'error',
      'object-shorthand': ['error', 'properties'],
    },
  },
  {
    // File-size ceiling (ARCHITECTURE.md): ~400 LOC target, 450 hard trigger.
    // Scoped to package sources; tests are exempt, and the grandfathered MVP
    // cores (GameSession.ts, Playbook.ts) carry a file-local eslint-disable.
    files: ['packages/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'max-lines': ['error', { max: 450, skipBlankLines: true, skipComments: true }],
    },
  },
  {
    files: ['apps/arcade-hub/**/*.ts', 'packages/**/*.ts'],
    languageOptions: {
      globals: { ...globals.browser },
    },
  },
  {
    // With site data blocked, naming localStorage already throws: one place does it safely.
    files: ['apps/arcade-hub/**/*.ts', 'packages/**/*.ts'],
    ignores: ['**/*.test.ts', 'packages/shared-core/src/storage.ts'],
    rules: {
      'no-restricted-globals': [
        'error',
        { name: 'localStorage', message: 'Use safeStorage from @monster-league/shared-core.' },
      ],
      'no-restricted-properties': [
        'error',
        { property: 'localStorage', message: 'Use safeStorage from @monster-league/shared-core.' },
      ],
    },
  },
  {
    files: ['**/*.test.ts', 'e2e/**/*.ts', 'vitest.config.ts', 'playwright.config.ts'],
    languageOptions: {
      globals: { ...globals.node, ...globals.browser },
    },
    rules: {
      'no-console': 'off',
    },
  },
  {
    files: ['**/*.js', '**/*.mjs'],
    languageOptions: {
      globals: { ...globals.node },
    },
  },
  prettier,
);
