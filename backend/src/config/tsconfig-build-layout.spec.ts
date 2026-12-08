import { readFileSync } from 'fs';
import { join } from 'path';

/**
 * Nest `outDir` layout: if `scripts/*.ts` is part of the compilation set,
 * TypeScript widens rootDir to the package root and emits `dist/src/main.js`.
 * Docker CMD expects `dist/main.js` — excluding scripts keeps the entry stable.
 */
describe('tsconfig.build.json layout', () => {
  it('excludes scripts so nest emit stays at dist/main.js', () => {
    const raw = readFileSync(
      join(process.cwd(), 'tsconfig.build.json'),
      'utf8',
    );
    const cfg = JSON.parse(raw) as { exclude?: string[] };
    const exclude = cfg.exclude ?? [];
    expect(
      exclude.some(
        (entry) =>
          entry === 'scripts' ||
          entry === 'scripts/**' ||
          entry === 'scripts/**/*' ||
          entry.startsWith('scripts/'),
      ),
    ).toBe(true);
  });
});
