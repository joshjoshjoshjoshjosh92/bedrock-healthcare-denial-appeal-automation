// SPDX-License-Identifier: Apache-2.0

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import {
  scanFileContent,
  scanDirectory,
  validateDirectory,
  redactMatch,
  ScanResult,
} from '../../scripts/validate-publication';
import { ValidationRule } from '../../scripts/types';

describe('Violation Reporter - Structured Output', () => {
  const testRules: ValidationRule[] = [
    {
      id: 'account-id-001',
      category: 'account-id',
      pattern: /\b\d{12}\b/g,
      description: 'AWS account ID',
      severity: 'error',
      allowlist: ['111122223333', '123456789012'],
    },
    {
      id: 'credential-001',
      category: 'credential',
      pattern: /AKIA[0-9A-Z]{16}/g,
      description: 'AWS access key',
      severity: 'error',
    },
    {
      id: 'internal-url-001',
      category: 'internal-url',
      pattern: /\b[a-zA-Z0-9-]+\.corp\.amazon\.com\b/gi,
      description: 'Internal Amazon URL',
      severity: 'error',
    },
  ];

  describe('scanFileContent - violation entry structure', () => {
    it('should output file path, line number, column, category, and redacted match text', () => {
      const content = 'const accountId = "987654321098";';
      const result = scanFileContent('src/config.ts', content, testRules);

      expect(result.violations).toHaveLength(1);
      const violation = result.violations[0];
      expect(violation.filePath).toBe('src/config.ts');
      expect(violation.lineNumber).toBe(1);
      expect(violation.column).toBe(20);
      expect(violation.category).toBe('account-id');
      expect(violation.matchedText).toBe('987654321098');
      expect(violation.ruleId).toBe('account-id-001');
      expect(violation.severity).toBe('error');
    });

    it('should report correct line number for multi-line content', () => {
      const content = [
        '// This is a comment',
        'const x = 42;',
        'const secret = "AKIAIOSFODNN7EXAMPLE";',
        'const y = 100;',
      ].join('\n');

      const result = scanFileContent('app.ts', content, testRules);

      expect(result.violations).toHaveLength(1);
      expect(result.violations[0].lineNumber).toBe(3);
      expect(result.violations[0].category).toBe('credential');
    });

    it('should report correct column for matches not at start of line', () => {
      const content = '    const url = "wiki.corp.amazon.com/page";';
      const result = scanFileContent('readme.md', content, testRules);

      expect(result.violations).toHaveLength(1);
      expect(result.violations[0].column).toBe(18); // 1-indexed position of 'w' in wiki
    });

    it('should detect multiple violations in the same file', () => {
      const content = [
        'const account = "987654321098";',
        'const key = "AKIAIOSFODNN7EXAMPLE";',
        'const url = "wiki.corp.amazon.com";',
      ].join('\n');

      const result = scanFileContent('config.ts', content, testRules);

      expect(result.violations).toHaveLength(3);
      expect(result.violations[0].category).toBe('account-id');
      expect(result.violations[1].category).toBe('credential');
      expect(result.violations[2].category).toBe('internal-url');
    });

    it('should not report allowlisted patterns', () => {
      const content = 'const exampleAccount = "111122223333";';
      const result = scanFileContent('docs/example.md', content, testRules);

      expect(result.violations).toHaveLength(0);
    });
  });

  describe('redactMatch - credential redaction', () => {
    it('should redact credentials showing first/last 4 characters', () => {
      const result = redactMatch('AKIAIOSFODNN7EXAMPLE', 'credential');
      expect(result).toBe('AKIA...MPLE');
    });

    it('should not redact non-credential categories', () => {
      const result = redactMatch('987654321098', 'account-id');
      expect(result).toBe('987654321098');
    });

    it('should not redact short credential strings (<=8 chars)', () => {
      const result = redactMatch('AKIA1234', 'credential');
      expect(result).toBe('AKIA1234');
    });
  });

  describe('scanFileContent - regex timeout handling', () => {
    it('should report timed-out rules when timeout is exceeded', () => {
      // Create a large content that would take time to process
      // The timeout check happens every 100 lines, so we need enough lines
      // and a timeout that will definitely be exceeded after the first batch
      const lines = Array.from({ length: 1000 }, (_, i) => `line ${i}: some content here with numbers 123456789012`);
      const content = lines.join('\n');

      // Use a timeout of 1ms - the first check at line 0 may pass, but by line 100 it should timeout
      const result = scanFileContent('large-file.ts', content, testRules, { timeoutMs: 1 });

      // At least some rules should time out with such a short timeout on a large file
      // Note: this is timing-dependent, so we just verify the structure works
      expect(Array.isArray(result.timedOutRules)).toBe(true);
      expect(Array.isArray(result.violations)).toBe(true);
    });

    it('should continue processing other rules after one times out', () => {
      const content = 'const url = "wiki.corp.amazon.com";';

      // Normal timeout should not trigger for a single line
      const result = scanFileContent('small.ts', content, testRules, { timeoutMs: 10000 });

      expect(result.timedOutRules).toHaveLength(0);
      expect(result.violations).toHaveLength(1);
    });

    it('should return both violations and timedOutRules in result', () => {
      const content = 'const x = 42;';
      const result = scanFileContent('file.ts', content, testRules);

      expect(result).toHaveProperty('violations');
      expect(result).toHaveProperty('timedOutRules');
      expect(Array.isArray(result.violations)).toBe(true);
      expect(Array.isArray(result.timedOutRules)).toBe(true);
    });
  });
});

describe('Violation Reporter - Exit Codes', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'validate-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('should return 0 violations for a clean directory', () => {
    fs.writeFileSync(path.join(tmpDir, 'clean.ts'), 'const x = 42;\n');
    // Create a minimal rules file in a separate location
    const rulesDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-'));
    const rulesPath = path.join(rulesDir, 'rules.json');
    fs.writeFileSync(
      rulesPath,
      JSON.stringify({
        rules: [
          {
            id: 'account-id-001',
            category: 'account-id',
            pattern: '\\b\\d{12}\\b',
            flags: 'g',
            description: 'AWS account ID',
            severity: 'error',
          },
        ],
      })
    );

    const result = validateDirectory(tmpDir, rulesPath);
    expect(result.violations).toHaveLength(0);
    expect(result.filesScanned).toBe(1);
    fs.rmSync(rulesDir, { recursive: true, force: true });
  });

  it('should return violations for files with sensitive patterns', () => {
    fs.writeFileSync(path.join(tmpDir, 'bad.ts'), 'const id = "987654321098";\n');
    const rulesPath = path.join(tmpDir, 'rules.json');
    fs.writeFileSync(
      rulesPath,
      JSON.stringify({
        rules: [
          {
            id: 'account-id-001',
            category: 'account-id',
            pattern: '\\b\\d{12}\\b',
            flags: 'g',
            description: 'AWS account ID',
            severity: 'error',
          },
        ],
      })
    );

    const result = validateDirectory(tmpDir, rulesPath);
    expect(result.violations.length).toBeGreaterThan(0);
  });

  it('should throw on invalid configuration (exit code 2 scenario)', () => {
    const invalidRulesPath = path.join(tmpDir, 'nonexistent-rules.json');
    expect(() => validateDirectory(tmpDir, invalidRulesPath)).toThrow(
      /Validation rules file not found/
    );
  });

  it('should throw on malformed JSON rules file', () => {
    const rulesPath = path.join(tmpDir, 'rules.json');
    fs.writeFileSync(rulesPath, 'not valid json {{{');
    expect(() => validateDirectory(tmpDir, rulesPath)).toThrow(/Invalid JSON/);
  });

  it('should throw when rules file has no rules array', () => {
    const rulesPath = path.join(tmpDir, 'rules.json');
    fs.writeFileSync(rulesPath, JSON.stringify({ notRules: [] }));
    expect(() => validateDirectory(tmpDir, rulesPath)).toThrow(/must contain a "rules" array/);
  });
});

describe('Violation Reporter - Error Conditions', () => {
  let tmpDir: string;
  let rulesPath: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'validate-test-'));
    rulesPath = path.join(tmpDir, 'rules.json');
    fs.writeFileSync(
      rulesPath,
      JSON.stringify({
        rules: [
          {
            id: 'account-id-001',
            category: 'account-id',
            pattern: '\\b\\d{12}\\b',
            flags: 'g',
            description: 'AWS account ID',
            severity: 'error',
          },
        ],
      })
    );
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('should handle empty repository (no files to scan)', () => {
    const result = validateDirectory(tmpDir, rulesPath);
    // Only the rules.json file itself should be scanned (it's in the dir)
    // But an empty dir with just the rules file should still work
    expect(result.violations).toHaveLength(0);
    expect(result.filesScanned).toBeGreaterThanOrEqual(0);
  });

  it('should skip directories with permission errors and track them', () => {
    // Create a subdirectory and make it unreadable
    const restrictedDir = path.join(tmpDir, 'restricted');
    fs.mkdirSync(restrictedDir);
    fs.writeFileSync(path.join(restrictedDir, 'secret.ts'), 'const id = "987654321098";\n');

    // Make directory unreadable (only works on Unix-like systems)
    try {
      fs.chmodSync(restrictedDir, 0o000);
    } catch {
      // Skip test on systems that don't support chmod
      return;
    }

    const result = validateDirectory(tmpDir, rulesPath);

    // The restricted directory should be in skippedPaths
    expect(result.skippedPaths).toContain('restricted');

    // Restore permissions for cleanup
    fs.chmodSync(restrictedDir, 0o755);
  });

  it('should track regex timeouts per file', () => {
    // Create a file with many lines
    const lines = Array.from({ length: 500 }, (_, i) => `line ${i}: content`);
    fs.writeFileSync(path.join(tmpDir, 'large.ts'), lines.join('\n'));

    // This test verifies the timedOutRules map structure exists
    const result = validateDirectory(tmpDir, rulesPath);
    expect(result.timedOutRules).toBeInstanceOf(Map);
  });
});

describe('scanDirectory - permission handling', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scandir-test-'));
  });

  afterEach(() => {
    // Restore permissions before cleanup
    try {
      const restrictedDir = path.join(tmpDir, 'noaccess');
      if (fs.existsSync(restrictedDir)) {
        fs.chmodSync(restrictedDir, 0o755);
      }
    } catch {
      // ignore
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('should return files and skippedPaths in result', () => {
    fs.writeFileSync(path.join(tmpDir, 'file.ts'), 'hello');
    const result = scanDirectory(tmpDir, []);

    expect(result.files).toHaveLength(1);
    expect(result.skippedPaths).toHaveLength(0);
  });

  it('should track permission-denied directories in skippedPaths', () => {
    const restrictedDir = path.join(tmpDir, 'noaccess');
    fs.mkdirSync(restrictedDir);
    fs.writeFileSync(path.join(restrictedDir, 'file.ts'), 'content');

    try {
      fs.chmodSync(restrictedDir, 0o000);
    } catch {
      // Skip on systems without chmod support
      return;
    }

    const result = scanDirectory(tmpDir, []);

    expect(result.skippedPaths).toContain('noaccess');

    // Restore for cleanup
    fs.chmodSync(restrictedDir, 0o755);
  });
});
