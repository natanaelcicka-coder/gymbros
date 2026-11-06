// Igual que ./eslint.config.mjs, más las reglas de Next.js y React.
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';
import { globalIgnores } from 'eslint/config';
import base from './eslint.config.mjs';

export default [
  ...base,
  ...nextVitals,
  ...nextTs,
  globalIgnores(['**/.next/**', '**/next-env.d.ts', '**/coverage/**', '**/playwright-report/**']),
];
