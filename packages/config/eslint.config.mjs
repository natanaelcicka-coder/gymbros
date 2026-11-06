// Reglas compartidas. AGENTS.md §2.3 y §6: nadie fuera de src/server/privileged
// o src/app/api/internal puede importar la secret key, y nadie puede saltear el RLS.
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import { globalIgnores } from 'eslint/config';

const prohibited = [
  {
    group: ['**/server/privileged/**', '**/server/privileged'],
    message: 'Solo src/server/privileged y src/app/api/internal pueden usar la secret key.',
  },
  {
    group: ['drizzle-orm', 'prisma', '@prisma/*', 'pg', 'postgres', 'postgresql'],
    message: 'Prohibido: saltea el RLS (AGENTS.md §6).',
  },
];

export default tseslint.config(
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      'no-restricted-imports': ['error', { patterns: prohibited }],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/consistent-type-imports': 'error',
      'no-console': ['warn', { allow: ['warn', 'error'] }],
    },
  },
  {
    // Única excepción: los archivos que existen para usar la secret key.
    files: ['**/src/server/privileged/**', '**/src/app/api/internal/**'],
    rules: { 'no-restricted-imports': ['error', { patterns: prohibited.slice(1) }] },
  },
  globalIgnores(['**/.next/**', '**/dist/**', '**/node_modules/**', '**/next-env.d.ts', '**/coverage/**']),
);
