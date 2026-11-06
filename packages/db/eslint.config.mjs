import { globalIgnores } from "eslint/config";
import base from "@gymbros/config/eslint";

// database.types.ts lo genera tools/db/gen-types.mjs: no se lintéa ni se edita a mano.
export default [...base, globalIgnores(["src/database.types.ts"])];
