import js from '@eslint/js'
import { defineConfig, globalIgnores } from 'eslint/config'
import prettier from 'eslint-config-prettier'
import reactHooks from 'eslint-plugin-react-hooks'
import globals from 'globals'
import tseslint from 'typescript-eslint'

export default defineConfig([
  globalIgnores(['dist', '.next', 'next-env.d.ts']),
  {
    files: ['**/*.{js,jsx,ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
    ],
    languageOptions: {
      ecmaVersion: 'latest',
      globals: globals.browser,
      parserOptions: {
        ecmaFeatures: { jsx: true },
        sourceType: 'module',
      },
    },
  },
  // 빌드 설정 파일은 Node에서 돌아간다 (process 등 Node 전역 사용)
  {
    files: ['next.config.js', 'eslint.config.js'],
    languageOptions: {
      globals: globals.node,
    },
  },
  // 서식 규칙은 Prettier가 맡는다. ESLint 서식 규칙과 충돌하지 않게 마지막에 둔다.
  prettier,
])
