import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default [
  { ignores: ['dist/**', '.angular/**', 'coverage/**'] },
  { ...js.configs.recommended, files: ['src/**/*.ts'] },
  ...tseslint.configs.recommended,
];
