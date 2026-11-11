// Tipos de los import de imágenes (.jpg, .png…). Los trae next-env.d.ts, pero ese archivo lo genera
// Next al compilar y no va a git: sin esto, `pnpm typecheck` falla en el CI antes del build.
/// <reference types="next/image-types/global" />
