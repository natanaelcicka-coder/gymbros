import { defineConfig } from 'vitest/config';

// Los tests de componentes (*.test.tsx) piden jsdom con `// @vitest-environment jsdom`; el resto sigue en node.
export default defineConfig({ resolve: { tsconfigPaths: true } });
