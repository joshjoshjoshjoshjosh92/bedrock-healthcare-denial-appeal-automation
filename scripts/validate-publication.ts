// SPDX-License-Identifier: Apache-2.0

/**
 * Pre-publication validation script for the Denial Appeal Agent repository.
 *
 * Scans all repository files for sensitive information patterns and compliance violations.
 * Exit codes:
 *   0 = clean (no violations)
 *   1 = violations found
 *   2 = configuration error
 */

import * as fs from 'fs';
import * as path from 'path';
import { ValidationRule, ValidationRuleDefinition, ViolationEntry, toValidationRule } from './types';
import { checkDependencyVersions } from './check-dependency-versions';

// ─── Default Exclusion Patterns ───────────────────────────────────────────────

const DEFAULT_EXCLUSIONS = [
  'node_modules',
  '.git',
  'cdk.out',
  'dist',
  'package-lock.json',
];

// ─── File Scanner ─────────────────────────────────────────────────────────────

/**
 * Parses a .gitignore file and returns an array of exclusion patterns.
 * Only handles simple patterns (not negation or complex globs).
 */
export function parseGitignore(gitignorePath: string): string[] {
  if (!fs.existsSync(gitignorePath)) {
    return [];
  }
  const content = fs.readFileSync(gitignorePath, 'utf-8');
  return content
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#') && !line.startsWith('!'));
}

/**
 * Checks whether a file path should be excluded based on exclusion patterns.
 */
export function shouldExclude(filePath: string, exclusions: string[]): boolean {
  const normalizedPath = filePath.replace(/\\/g, '/');
  for (const pattern of exclusions) {
    const cleanPattern = pattern.replace(/\/$/, '');
    // Check if any path segment matches the pattern exactly
    const segments = normalizedPath.split('/');
    if (segments.some((seg) => seg === cleanPattern)) {
      return true;
    }
    // Check if the filename matches (for file-specific exclusions like package-lock.json)
    const basename = path.basename(normalizedPath);
    if (basename === cleanPattern) {
      return true;
    }
    // Check glob-like patterns (e.g., *.js, *.d.ts)
    if (cleanPattern.startsWith('*')) {
      const suffix = cleanPattern.slice(1);
      if (basename.endsWith(suffix)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Detects if a file is binary by checking for null bytes in the first 8KB.
 */
export function isBinaryFile(filePath: string): boolean {
  const BUFFER_SIZE = 8192;
  let fd: number | undefined;
  try {
    fd = fs.openSync(filePath, 'r');
    const buffer = Buffer.alloc(BUFFER_SIZE);
    const bytesRead = fs.readSync(fd, buffer, 0, BUFFER_SIZE, 0);
    for (let i = 0; i < bytesRead; i++) {
      if (buffer[i] === 0) {
        return true;
      }
    }
    return false;
  } catch {
    // If we can't read the file, treat it as binary (skip it)
    return true;
  } finally {
    if (fd !== undefined) {
      fs.closeSync(fd);
    }
  }
}

export interface ScanDirectoryResult {
  files: string[];
  skippedPaths: string[];
}

/**
 * Recursively traverses a directory and returns all file paths that should be scanned.
 * Respects exclusion patterns and skips binary files.
 * Tracks paths that were skipped due to permission errors.
 */
export function scanDirectory(rootDir: string, exclusions: string[]): ScanDirectoryResult {
  const files: string[] = [];
  const skippedPaths: string[] = [];

  function walk(dir: string): void {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      // Permission denied or other read error — skip directory and record it
      skippedPaths.push(path.relative(rootDir, dir));
      return;
    }

    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      const relativePath = path.relative(rootDir, fullPath);

      if (shouldExclude(relativePath, exclusions)) {
        continue;
      }

      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile()) {
        if (!isBinaryFile(fullPath)) {
          files.push(fullPath);
        }
      }
    }
  }

  walk(rootDir);
  return { files, skippedPaths };
}

// ─── Rule Engine ──────────────────────────────────────────────────────────────

/**
 * Loads validation rules from the JSON configuration file.
 * Returns the parsed rules or throws an error if the file is invalid.
 */
export function loadRules(rulesPath: string): ValidationRule[] {
  if (!fs.existsSync(rulesPath)) {
    throw new Error(`Validation rules file not found: ${rulesPath}`);
  }

  let content: string;
  try {
    content = fs.readFileSync(rulesPath, 'utf-8');
  } catch (err) {
    throw new Error(`Failed to read validation rules file: ${rulesPath} - ${err}`);
  }

  let parsed: { rules: ValidationRuleDefinition[] };
  try {
    parsed = JSON.parse(content);
  } catch (err) {
    throw new Error(`Invalid JSON in validation rules file: ${rulesPath} - ${err}`);
  }

  if (!parsed.rules || !Array.isArray(parsed.rules)) {
    throw new Error(`Validation rules file must contain a "rules" array: ${rulesPath}`);
  }

  return parsed.rules.map(toValidationRule);
}

/**
 * Checks if a matched text is in the rule's allowlist.
 */
export function isAllowlisted(matchedText: string, allowlist?: string[]): boolean {
  if (!allowlist || allowlist.length === 0) {
    return false;
  }
  return allowlist.some((allowed) => matchedText.includes(allowed) || allowed.includes(matchedText));
}

/**
 * Checks if a line contains a placeholder pattern that should be excluded.
 * Placeholder patterns like REPLACE_WITH_YOUR_* are intentional and not violations.
 */
export function isPlaceholderContext(line: string, matchedText: string): boolean {
  // Check for REPLACE_WITH_YOUR_ placeholder pattern
  const placeholderPattern = /REPLACE_WITH_YOUR_/i;
  if (placeholderPattern.test(line)) {
    return true;
  }

  // Check if the match is inside a placeholder value
  const placeholderValuePattern = /['"]?REPLACE_WITH_YOUR_[A-Z_]+['"]?/i;
  const placeholderMatch = line.match(placeholderValuePattern);
  if (placeholderMatch && placeholderMatch.index !== undefined) {
    const placeholderStart = placeholderMatch.index;
    const placeholderEnd = placeholderStart + placeholderMatch[0].length;
    const matchIndex = line.indexOf(matchedText);
    if (matchIndex >= placeholderStart && matchIndex < placeholderEnd) {
      return true;
    }
  }

  return false;
}

/** Default timeout for regex execution per file (in milliseconds). */
const REGEX_TIMEOUT_MS = 5000;

/**
 * Scans a single file's content against all validation rules.
 * Returns an array of violations found.
 * Implements per-rule timeout: if a rule takes too long on a file, it is aborted for that file.
 */
export function scanFileContent(
  filePath: string,
  content: string,
  rules: ValidationRule[],
  options?: { timeoutMs?: number }
): { violations: ViolationEntry[]; timedOutRules: string[] } {
  const violations: ViolationEntry[] = [];
  const timedOutRules: string[] = [];
  const lines = content.split('\n');
  const timeoutMs = options?.timeoutMs ?? REGEX_TIMEOUT_MS;

  for (const rule of rules) {
    const ruleStartTime = Date.now();
    let timedOut = false;

    for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
      // Check for timeout every 100 lines to avoid excessive Date.now() calls
      if (lineIndex % 100 === 0 && Date.now() - ruleStartTime > timeoutMs) {
        timedOut = true;
        timedOutRules.push(rule.id);
        break;
      }

      const line = lines[lineIndex];
      // Reset regex lastIndex for global patterns
      const regex = new RegExp(rule.pattern.source, rule.pattern.flags);
      let match: RegExpExecArray | null;

      while ((match = regex.exec(line)) !== null) {
        const matchedText = match[0];

        // Skip if allowlisted
        if (isAllowlisted(matchedText, rule.allowlist)) {
          // Prevent infinite loop for zero-length matches
          if (match[0].length === 0) {
            regex.lastIndex++;
          }
          continue;
        }

        // Skip if in placeholder context
        if (isPlaceholderContext(line, matchedText)) {
          // Prevent infinite loop for zero-length matches
          if (match[0].length === 0) {
            regex.lastIndex++;
          }
          continue;
        }

        violations.push({
          filePath,
          lineNumber: lineIndex + 1,
          column: match.index + 1,
          category: rule.category,
          matchedText: redactMatch(matchedText, rule.category),
          ruleId: rule.id,
          severity: rule.severity,
        });

        // Prevent infinite loop for zero-length matches
        if (match[0].length === 0) {
          regex.lastIndex++;
        }
      }
    }

    if (timedOut) {
      continue; // Move to next rule
    }
  }

  return { violations, timedOutRules };
}

/**
 * Redacts sensitive matched text, showing only first/last 2 characters for credentials.
 */
export function redactMatch(text: string, category: string): string {
  if (category === 'credential' && text.length > 8) {
    return `${text.slice(0, 4)}...${text.slice(-4)}`;
  }
  return text;
}

// ─── Main Orchestrator ────────────────────────────────────────────────────────

export interface ScanResult {
  violations: ViolationEntry[];
  filesScanned: number;
  filesSkipped: number;
  skippedPaths: string[];
  timedOutRules: Map<string, string[]>; // filePath -> ruleIds that timed out
}

/**
 * Runs the full validation scan on a directory.
 */
export function validateDirectory(
  rootDir: string,
  rulesPath?: string
): ScanResult {
  const resolvedRulesPath = rulesPath ?? path.join(__dirname, 'validation-rules.json');

  // Load rules (throws on config error)
  const rules = loadRules(resolvedRulesPath);

  // Build exclusion list
  const gitignorePath = path.join(rootDir, '.gitignore');
  const gitignorePatterns = parseGitignore(gitignorePath);
  const exclusions = [...DEFAULT_EXCLUSIONS, ...gitignorePatterns];

  // Scan directory for files
  const { files, skippedPaths } = scanDirectory(rootDir, exclusions);

  const allViolations: ViolationEntry[] = [];
  let filesSkipped = 0;
  const timedOutRules = new Map<string, string[]>();

  for (const filePath of files) {
    let content: string;
    try {
      content = fs.readFileSync(filePath, 'utf-8');
    } catch {
      // Permission denied or read error — skip file and record
      filesSkipped++;
      skippedPaths.push(path.relative(rootDir, filePath));
      continue;
    }

    const relativePath = path.relative(rootDir, filePath);
    const result = scanFileContent(relativePath, content, rules);
    allViolations.push(...result.violations);

    if (result.timedOutRules.length > 0) {
      timedOutRules.set(relativePath, result.timedOutRules);
    }
  }

  // Check dependency versions in package.json
  const packageJsonPath = path.join(rootDir, 'package.json');
  if (fs.existsSync(packageJsonPath)) {
    const depResult = checkDependencyVersions(packageJsonPath);
    // Normalize file paths to be relative
    for (const violation of depResult.violations) {
      violation.filePath = path.relative(rootDir, violation.filePath);
    }
    allViolations.push(...depResult.violations);
  }

  return {
    violations: allViolations,
    filesScanned: files.length - filesSkipped,
    filesSkipped,
    skippedPaths,
    timedOutRules,
  };
}

// ─── CLI Entry Point ──────────────────────────────────────────────────────────

function main(): void {
  const args = process.argv.slice(2);
  const targetDir = args[0] ? path.resolve(args[0]) : process.cwd();

  if (!fs.existsSync(targetDir)) {
    console.error(`Error: Directory not found: ${targetDir}`);
    process.exit(2);
  }

  if (!fs.statSync(targetDir).isDirectory()) {
    console.error(`Error: Path is not a directory: ${targetDir}`);
    process.exit(2);
  }

  let result: ScanResult;
  try {
    result = validateDirectory(targetDir);
  } catch (err) {
    console.error(`Configuration error: ${err instanceof Error ? err.message : err}`);
    process.exit(2);
  }

  // Report permission-denied warnings
  if (result.skippedPaths.length > 0) {
    for (const skipped of result.skippedPaths) {
      console.warn(`  Warning: Permission denied, skipping: ${skipped}`);
    }
  }

  // Report regex timeout warnings
  if (result.timedOutRules.size > 0) {
    for (const [filePath, ruleIds] of result.timedOutRules) {
      for (const ruleId of ruleIds) {
        console.warn(`  Warning: Regex timeout for rule '${ruleId}' on file: ${filePath}`);
      }
    }
  }

  // Output results
  if (result.violations.length === 0) {
    console.log(`✓ No violations found. Scanned ${result.filesScanned} files.`);
    if (result.filesScanned === 0) {
      console.warn('  Warning: No files were scanned (empty repository).');
    }
    process.exit(0);
  }

  // Report violations
  console.error(`✗ Found ${result.violations.length} violation(s) in ${result.filesScanned} files:\n`);
  for (const v of result.violations) {
    console.error(
      `  ${v.filePath}:${v.lineNumber}:${v.column} [${v.severity}] ${v.category} (${v.ruleId}): ${v.matchedText}`
    );
  }

  process.exit(1);
}

// Only run main when executed directly (not when imported as a module)
if (require.main === module) {
  main();
}
