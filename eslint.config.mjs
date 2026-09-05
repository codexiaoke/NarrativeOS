import eslint from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/.vite/**',
      '**/coverage/**',
      '**/node_modules/**',
      '**/out/**',
      'resources/search/runtime/**',
      '.cache/**',
    ],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { fixStyle: 'inline-type-imports', prefer: 'type-imports' },
      ],
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@narrativeos/*/src', '@narrativeos/*/src/**'],
              message: '跨包导入必须使用包的公开入口。',
            },
          ],
        },
      ],
    },
  },
  {
    files: [
      'apps/desktop/forge.config.ts',
      'apps/desktop/scripts/**/*.mjs',
      'scripts/**/*.mjs',
      'resources/dsh/plugins/**/*.mjs',
      'apps/desktop/vite.*.config.ts',
      'apps/desktop/vite.*.config.mts',
      'apps/desktop/src/main/**/*.ts',
      'apps/desktop/src/preload/**/*.ts',
      'apps/kernel/**/*.ts',
      'packages/diagnostics/**/*.ts',
      'packages/kernel-client/**/*.ts',
    ],
    languageOptions: {
      globals: globals.node,
    },
  },
  {
    files: ['apps/desktop/src/renderer/**/*.{ts,tsx}', 'packages/ui/**/*.{ts,tsx}'],
    languageOptions: {
      globals: globals.browser,
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'electron',
              message: 'Renderer 和 UI 包不得直接访问 Electron。',
            },
          ],
          patterns: [
            {
              group: ['node:*'],
              message: 'Renderer 和 UI 包不得访问 Node.js。',
            },
            {
              group: [
                '@narrativeos/*/src',
                '@narrativeos/*/src/**',
                '@narrativeos/command-bus',
                '@narrativeos/diagnostics',
                '@narrativeos/kernel-client',
              ],
              message: 'Renderer 只能依赖公开 UI 与 Contract 能力。',
            },
          ],
        },
      ],
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
    },
  },
  {
    files: ['packages/diagnostics/src/console-logger.ts'],
    rules: {
      'no-console': 'off',
    },
  },
);
