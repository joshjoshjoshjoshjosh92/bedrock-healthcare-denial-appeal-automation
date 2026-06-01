// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import {
  hasLicenseHeader,
  isExcluded,
  collectFiles,
  checkLicenseHeaders,
  DEFAULT_CONFIG,
} from '../../scripts/check-license-headers';

describe('check-license-headers', () => {
  let tmpDir: string;

  beforeAll(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'license-header-test-'));
  });

  afterAll(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  describe('hasLicenseHeader', () => {
    it('detects SPDX header on first line', () => {
      const content = '// SPDX-License-Identifier: Apache-2.0\n\nexport const x = 1;';
      expect(hasLicenseHeader(content)).toBe(true);
    });

    it('detects SPDX header within first 5 lines', () => {
      const content = '#!/usr/bin/env node\n// Some comment\n// SPDX-License-Identifier: Apache-2.0\n\nconst x = 1;';
      expect(hasLicenseHeader(content)).toBe(true);
    });

    it('does not detect header after line 5', () => {
      const content = 'line1\nline2\nline3\nline4\nline5\n// SPDX-License-Identifier: Apache-2.0\n';
      expect(hasLicenseHeader(content)).toBe(false);
    });

    it('returns false for empty content', () => {
      expect(hasLicenseHeader('')).toBe(false);
    });

    it('detects header in Python comment style', () => {
      const content = '# SPDX-License-Identifier: Apache-2.0\nimport os\n';
      expect(hasLicenseHeader(content)).toBe(true);
    });

    it('detects header in JSON with comment-like value', () => {
      const content = '{\n  "license": "SPDX-License-Identifier: Apache-2.0"\n}';
      expect(hasLicenseHeader(content)).toBe(true);
    });
  });

  describe('isExcluded', () => {
    it('excludes package-lock.json', () => {
      expect(isExcluded('project/package-lock.json', '{}')).toBe(true);
    });

    it('excludes files in cdk.out directory', () => {
      expect(isExcluded(`project${path.sep}cdk.out${path.sep}manifest.json`, '{}')).toBe(true);
    });

    it('excludes files with AUTO-GENERATED marker', () => {
      const content = '// AUTO-GENERATED - Do not edit\nexport const x = 1;';
      expect(isExcluded('project/generated.ts', content)).toBe(true);
    });

    it('does not exclude normal files', () => {
      const content = '// Normal file\nexport const x = 1;';
      expect(isExcluded('project/src/index.ts', content)).toBe(false);
    });

    it('checks AUTO-GENERATED marker only in first 5 lines', () => {
      const content = 'line1\nline2\nline3\nline4\nline5\nline6\n// AUTO-GENERATED\n';
      expect(isExcluded('project/file.ts', content)).toBe(false);
    });
  });

  describe('collectFiles', () => {
    it('collects files with matching extensions', () => {
      const subDir = path.join(tmpDir, 'collect-test');
      fs.mkdirSync(subDir, { recursive: true });
      fs.writeFileSync(path.join(subDir, 'file.ts'), '');
      fs.writeFileSync(path.join(subDir, 'file.js'), '');
      fs.writeFileSync(path.join(subDir, 'file.md'), '');

      const files = collectFiles(subDir);
      const basenames = files.map((f) => path.basename(f));

      expect(basenames).toContain('file.ts');
      expect(basenames).toContain('file.js');
      expect(basenames).not.toContain('file.md');
    });

    it('skips node_modules directory', () => {
      const subDir = path.join(tmpDir, 'nm-test');
      const nmDir = path.join(subDir, 'node_modules');
      fs.mkdirSync(nmDir, { recursive: true });
      fs.writeFileSync(path.join(nmDir, 'dep.ts'), '');
      fs.writeFileSync(path.join(subDir, 'src.ts'), '');

      const files = collectFiles(subDir);
      const basenames = files.map((f) => path.basename(f));

      expect(basenames).toContain('src.ts');
      expect(basenames).not.toContain('dep.ts');
    });

    it('skips .git directory', () => {
      const subDir = path.join(tmpDir, 'git-test');
      const gitDir = path.join(subDir, '.git');
      fs.mkdirSync(gitDir, { recursive: true });
      fs.writeFileSync(path.join(gitDir, 'config.json'), '{}');
      fs.writeFileSync(path.join(subDir, 'app.ts'), '');

      const files = collectFiles(subDir);
      const basenames = files.map((f) => path.basename(f));

      expect(basenames).toContain('app.ts');
      expect(basenames).not.toContain('config.json');
    });
  });

  describe('checkLicenseHeaders', () => {
    it('returns empty array when all files are compliant', () => {
      const subDir = path.join(tmpDir, 'compliant-test');
      fs.mkdirSync(subDir, { recursive: true });
      fs.writeFileSync(
        path.join(subDir, 'good.ts'),
        '// SPDX-License-Identifier: Apache-2.0\nexport const x = 1;\n'
      );

      const result = checkLicenseHeaders(subDir);
      expect(result).toHaveLength(0);
    });

    it('reports files missing headers', () => {
      const subDir = path.join(tmpDir, 'noncompliant-test');
      fs.mkdirSync(subDir, { recursive: true });
      fs.writeFileSync(path.join(subDir, 'bad.ts'), 'export const x = 1;\n');

      const result = checkLicenseHeaders(subDir);
      expect(result).toHaveLength(1);
      expect(result[0]).toContain('bad.ts');
    });

    it('does not report excluded files', () => {
      const subDir = path.join(tmpDir, 'excluded-test');
      fs.mkdirSync(subDir, { recursive: true });
      fs.writeFileSync(path.join(subDir, 'package-lock.json'), '{}');
      fs.writeFileSync(
        path.join(subDir, 'auto.ts'),
        '// AUTO-GENERATED\nexport const x = 1;\n'
      );

      const result = checkLicenseHeaders(subDir);
      expect(result).toHaveLength(0);
    });

    it('handles mixed compliant and non-compliant files', () => {
      const subDir = path.join(tmpDir, 'mixed-test');
      fs.mkdirSync(subDir, { recursive: true });
      fs.writeFileSync(
        path.join(subDir, 'good.ts'),
        '// SPDX-License-Identifier: Apache-2.0\nexport const x = 1;\n'
      );
      fs.writeFileSync(path.join(subDir, 'bad.ts'), 'export const y = 2;\n');
      fs.writeFileSync(path.join(subDir, 'bad.py'), 'x = 1\n');

      const result = checkLicenseHeaders(subDir);
      expect(result).toHaveLength(2);
      expect(result.some((f) => f.includes('bad.ts'))).toBe(true);
      expect(result.some((f) => f.includes('bad.py'))).toBe(true);
    });
  });
});
