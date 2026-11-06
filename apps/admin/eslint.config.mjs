import { defineConfig } from 'eslint/config';
import base from '@gymbros/config/eslint-next';

export default defineConfig([
  ...base,
  {
    // break-glass.ts no usa la secret key: solo descifra un teléfono que la RPC ya
    // autorizó y auditó. La acción de /emergencia tiene que poder llamarlo.
    files: ['src/server/actions/emergency.ts'],
    rules: { 'no-restricted-imports': 'off' },
  },
]);
