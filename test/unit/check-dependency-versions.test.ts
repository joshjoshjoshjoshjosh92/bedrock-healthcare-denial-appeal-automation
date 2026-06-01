// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import {
  checkVersionCompliance,
  isNonPublicRegistry,
  checkDependencyVersions,
} from '../../scripts/check-dependency-versions';

describe('checkVersionCompliance', () => {
  it('returns null for exact version strings', () => {
    expect(checkVersionCompliance('1.2.3')).toBeNull();
    expect(checkVersionCompliance('0.0.1')).toBeNull();
    expect(checkVersionCompliance('10.20.30')).toBeNull();
    expect(checkVersionCompliance('2.254.0')).toBeNull();
  });

  it('detects caret (^) operator', () => {
    const result = checkVersionCompliance('^1.2.3');
    expect(result).toContain('caret');
  });

  it('detects tilde (~) operator', () => {
    const result = checkVersionCompliance('~1.2.3');
    expect(result).toContain('tilde');
  });

  it('detects >= operator', () => {
    const result = checkVersionCompliance('>=1.0.0');
    expect(result).toContain('greater-than-or-equal');
  });

  it('detects <= operator', () => {
    const result = checkVersionCompliance('<=2.0.0');
    expect(result).toContain('less-than-or-equal');
  });

  it('detects > operator', () => {
    const result = checkVersionCompliance('>1.0.0');
    expect(result).toContain('greater-than (>)');
  });

  it('detects < operator', () => {
    const result = checkVersionCompliance('<2.0.0');
    expect(result).toContain('less-than (<)');
  });

  it('detects || operator', () => {
    const result = checkVersionCompliance('1.0.0 || 2.0.0');
    expect(result).toContain('OR (||)');
  });

  it('detects * wildcard', () => {
    const result = checkVersionCompliance('*');
    expect(result).toContain('wildcard (*)');
  });

  it('detects x wildcard in version', () => {
    expect(checkVersionCompliance('1.x')).toContain('wildcard (x)');
    expect(checkVersionCompliance('1.2.x')).toContain('wildcard (x)');
  });

  it('does not flag x in package names that happen to be version-like', () => {
    // "1.2.3" with no x should be fine
    expect(checkVersionCompliance('1.2.3')).toBeNull();
  });
});

describe('isNonPublicRegistry', () => {
  it('returns false for registry.npmjs.org', () => {
    expect(isNonPublicRegistry('https://registry.npmjs.org')).toBe(false);
  });

  it('returns false for registry.yarnpkg.com', () => {
    expect(isNonPublicRegistry('https://registry.yarnpkg.com')).toBe(false);
  });

  it('returns true for internal CodeArtifact registry', () => {
    expect(
      isNonPublicRegistry('https://my-domain-123456789012.d.codeartifact.us-east-1.amazonaws.com/npm/my-repo/')
    ).toBe(true);
  });

  it('returns true for custom private registry', () => {
    expect(isNonPublicRegistry('https://npm.internal.company.com')).toBe(true);
  });

  it('returns true for GitHub packages registry', () => {
    expect(isNonPublicRegistry('https://npm.pkg.github.com')).toBe(true);
  });
});

describe('checkDependencyVersions', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dep-check-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('returns no violations for exact versions', () => {
    const pkgJson = {
      name: 'test-pkg',
      dependencies: {
        lodash: '4.17.21',
        express: '4.18.2',
      },
      devDependencies: {
        vitest: '2.1.9',
      },
    };
    const pkgPath = path.join(tmpDir, 'package.json');
    fs.writeFileSync(pkgPath, JSON.stringify(pkgJson, null, 2));

    const result = checkDependencyVersions(pkgPath);
    expect(result.violations).toHaveLength(0);
  });

  it('flags caret versions in dependencies', () => {
    const pkgJson = {
      name: 'test-pkg',
      dependencies: {
        lodash: '^4.17.21',
        express: '4.18.2',
      },
    };
    const pkgPath = path.join(tmpDir, 'package.json');
    fs.writeFileSync(pkgPath, JSON.stringify(pkgJson, null, 2));

    const result = checkDependencyVersions(pkgPath);
    expect(result.violations).toHaveLength(1);
    expect(result.violations[0].matchedText).toContain('lodash');
    expect(result.violations[0].matchedText).toContain('^4.17.21');
    expect(result.violations[0].category).toBe('dependency-version');
  });

  it('flags tilde versions in devDependencies', () => {
    const pkgJson = {
      name: 'test-pkg',
      devDependencies: {
        vitest: '~2.1.9',
      },
    };
    const pkgPath = path.join(tmpDir, 'package.json');
    fs.writeFileSync(pkgPath, JSON.stringify(pkgJson, null, 2));

    const result = checkDependencyVersions(pkgPath);
    expect(result.violations).toHaveLength(1);
    expect(result.violations[0].matchedText).toContain('vitest');
    expect(result.violations[0].matchedText).toContain('~2.1.9');
  });

  it('flags multiple non-compliant versions', () => {
    const pkgJson = {
      name: 'test-pkg',
      dependencies: {
        lodash: '^4.17.21',
        express: '>=4.0.0',
        react: '*',
      },
      devDependencies: {
        vitest: '~2.1.9',
      },
    };
    const pkgPath = path.join(tmpDir, 'package.json');
    fs.writeFileSync(pkgPath, JSON.stringify(pkgJson, null, 2));

    const result = checkDependencyVersions(pkgPath);
    expect(result.violations).toHaveLength(4);
  });

  it('flags non-public registry in publishConfig', () => {
    const pkgJson = {
      name: 'test-pkg',
      publishConfig: {
        registry: 'https://npm.internal.company.com',
      },
      dependencies: {
        lodash: '4.17.21',
      },
    };
    const pkgPath = path.join(tmpDir, 'package.json');
    fs.writeFileSync(pkgPath, JSON.stringify(pkgJson, null, 2));

    const result = checkDependencyVersions(pkgPath);
    expect(result.violations).toHaveLength(1);
    expect(result.violations[0].category).toBe('internal-package');
    expect(result.violations[0].ruleId).toBe('dep-registry-public');
  });

  it('does not flag public registry in publishConfig', () => {
    const pkgJson = {
      name: 'test-pkg',
      publishConfig: {
        registry: 'https://registry.npmjs.org',
      },
      dependencies: {
        lodash: '4.17.21',
      },
    };
    const pkgPath = path.join(tmpDir, 'package.json');
    fs.writeFileSync(pkgPath, JSON.stringify(pkgJson, null, 2));

    const result = checkDependencyVersions(pkgPath);
    expect(result.violations).toHaveLength(0);
  });

  it('returns empty violations for non-existent file', () => {
    const result = checkDependencyVersions('/nonexistent/package.json');
    expect(result.violations).toHaveLength(0);
  });

  it('returns empty violations for invalid JSON', () => {
    const pkgPath = path.join(tmpDir, 'package.json');
    fs.writeFileSync(pkgPath, 'not valid json {{{');

    const result = checkDependencyVersions(pkgPath);
    expect(result.violations).toHaveLength(0);
  });

  it('handles package.json with no dependencies sections', () => {
    const pkgJson = {
      name: 'test-pkg',
      version: '1.0.0',
    };
    const pkgPath = path.join(tmpDir, 'package.json');
    fs.writeFileSync(pkgPath, JSON.stringify(pkgJson, null, 2));

    const result = checkDependencyVersions(pkgPath);
    expect(result.violations).toHaveLength(0);
  });

  it('reports correct line numbers for violations', () => {
    const pkgJson = {
      name: 'test-pkg',
      dependencies: {
        lodash: '^4.17.21',
      },
    };
    const pkgPath = path.join(tmpDir, 'package.json');
    const content = JSON.stringify(pkgJson, null, 2);
    fs.writeFileSync(pkgPath, content);

    const result = checkDependencyVersions(pkgPath);
    expect(result.violations).toHaveLength(1);

    // Find the actual line number of lodash in the content
    const lines = content.split('\n');
    const lodashLine = lines.findIndex((l) => l.includes('"lodash"')) + 1;
    expect(result.violations[0].lineNumber).toBe(lodashLine);
  });

  it('flags non-public registry in resolutions', () => {
    const pkgJson = {
      name: 'test-pkg',
      dependencies: {
        lodash: '4.17.21',
      },
      resolutions: {
        'some-pkg': 'https://internal-registry.corp.example.com/some-pkg-1.0.0.tgz',
      },
    };
    const pkgPath = path.join(tmpDir, 'package.json');
    fs.writeFileSync(pkgPath, JSON.stringify(pkgJson, null, 2));

    const result = checkDependencyVersions(pkgPath);
    expect(result.violations).toHaveLength(1);
    expect(result.violations[0].category).toBe('internal-package');
  });
});
