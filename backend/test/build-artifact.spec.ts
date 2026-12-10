import * as fs from 'fs';
import * as path from 'path';

describe('Backend build configuration (LL-N01)', () => {
  const rootDir = path.resolve(__dirname, '..');

  it('has tsconfig.build.json scoped to src/ and excluding test/', () => {
    const raw = fs.readFileSync(path.join(rootDir, 'tsconfig.build.json'), 'utf8');
    const cfg = JSON.parse(raw);
    expect(cfg.compilerOptions?.rootDir).toBe('src');
    expect(cfg.include).toEqual(['src/**/*']);
    expect(cfg.exclude).toEqual(expect.arrayContaining(['test', '**/*.spec.ts']));
  });

  it('package.json build uses tsconfig.build.json and start scripts target dist/main.js and dist/worker.js', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
    expect(pkg.scripts.build).toContain('tsconfig.build.json');
    expect(pkg.scripts.start).toBe('node dist/main.js');
    expect(pkg.scripts['start:worker']).toBe('node dist/worker.js');
  });

  it('Dockerfile copies tsconfig.build.json and runs dist/main.js', () => {
    const dockerfile = fs.readFileSync(path.join(rootDir, 'Dockerfile'), 'utf8');
    expect(dockerfile).toContain('tsconfig.build.json');
    expect(dockerfile).toContain('CMD ["node", "dist/main.js"]');
  });
});
