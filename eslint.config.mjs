import js from '@eslint/js';
import ts from 'typescript-eslint';

export default [
  { ignores: ['.next/**', 'dist/**', 'node_modules/**', 'drizzle/**'] },
  js.configs.recommended,
  ...ts.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      '@typescript-eslint/explicit-module-boundary-types': 'off',
    },
  },
];
