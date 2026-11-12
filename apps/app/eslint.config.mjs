import { defineConfig } from "eslint/config";
import base from "@gymbros/config/eslint-next";

export default defineConfig([
  ...base,
  {
    // medical-storage.ts solo borra el apto que esta misma acción acaba de subir cuando la RPC falla;
    // la secret key sigue viviendo en src/server/privileged (AGENTS.md §2.3).
    files: ["src/server/actions/medical.ts"],
    rules: { "no-restricted-imports": "off" },
  },
]);
