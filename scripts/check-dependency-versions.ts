// SPDX-License-Identifier: Apache-2.0

/**
 * Dependency version format validation for package.json files.
 *
 * Checks that all dependency entries use exact versions (no caret, tilde,
 * range operators, or wildcards) and that no non-public registry URLs are referenced.
 *
 * Validates: Requirements 2.5
 */

import * as fs from 'fs';
import { ViolationEntry } from './types';

/**
 * Patterns that indicate a non-exact (non-compliant) version string.
 */
const NON_EXACT_VERSION_PATTERNS: { pattern: RegExp; description: string }[] = [
  { pattern: /^\^/, description: 'caret (^) range operator' },
  { pattern: /^~/, description: 'tilde (~) range operator' },
  { pattern: />=/, description: 'greater-than-or-equal (>=) range operator' },
  { pattern: /<=/, description: 'less-than-or-equal (<=) range operator' },
  { pattern: /(?<!=)>(?!=)/, description: 'greater-than (>) range operator' },
  { pattern: /(?<!=)<(?!=)/, description: 'less-than (<) range operator' },
  { pattern: /\|\|/, description: 'OR (||) range operator' },
  { pattern: /\*/, description: 'wildcard (*) version' },
  { pattern: /(?:^|\.)x(?:\.|$)/i, description: 'wildcard (x) version' },
];

/**
 * Known public npm registry URLs. Any registry URL not matching these
 * is considered non-public.
 */
const PUBLIC_REGISTRY_PATTERNS = [
  'registry.npmjs.org',
  'registry.yarnpkg.com',
];

/**
 * Checks if a version string is non-compliant (uses range operators or wildcards).
 * Returns the description of the first non-compliant pattern found, or null if compliant.
 */
export function checkVersionCompliance(version: string): string | null {
  for (const { pattern, description } of NON_EXACT_VERSION_PATTERNS) {
    if (pattern.test(version)) {
      return description;
    }
  }
  return null;
}

/**
 * Checks if a registry URL is non-public.
 * Returns true if the URL does not reference a known public registry.
 */
export function isNonPublicRegistry(url: string): boolean {
  return !PUBLIC_REGISTRY_PATTERNS.some((publicPattern) => url.includes(publicPattern));
}

export interface DependencyCheckResult {
  violations: ViolationEntry[];
}

/**
 * Checks all dependency entries in a package.json file for version compliance
 * and non-public registry references.
 *
 * @param packageJsonPath - Path to the package.json file to check
 * @returns An object containing an array of ViolationEntry for non-compliant entries
 */
export function checkDependencyVersions(packageJsonPath: string): DependencyCheckResult {
  const violations: ViolationEntry[] = [];

  if (!fs.existsSync(packageJsonPath)) {
    return { violations };
  }

  let content: string;
  try {
    content = fs.readFileSync(packageJsonPath, 'utf-8');
  } catch {
    return { violations };
  }

  let packageJson: Record<string, unknown>;
  try {
    packageJson = JSON.parse(content);
  } catch {
    return { violations };
  }

  const lines = content.split('\n');

  // Check dependencies and devDependencies
  const depSections = ['dependencies', 'devDependencies'] as const;

  for (const section of depSections) {
    const deps = packageJson[section];
    if (!deps || typeof deps !== 'object') {
      continue;
    }

    for (const [packageName, version] of Object.entries(deps as Record<string, string>)) {
      if (typeof version !== 'string') {
        continue;
      }

      const nonCompliance = checkVersionCompliance(version);
      if (nonCompliance) {
        // Find the line number where this dependency is declared
        const lineNumber = findDependencyLine(lines, packageName, version);

        violations.push({
          filePath: packageJsonPath,
          lineNumber,
          column: 1,
          category: 'dependency-version',
          matchedText: `${packageName}: ${version}`,
          ruleId: 'dep-version-exact',
          severity: 'error',
        });
      }
    }
  }

  // Check for non-public registry URLs
  checkRegistryUrls(packageJson, lines, packageJsonPath, violations);

  return { violations };
}

/**
 * Finds the line number where a specific dependency is declared in the package.json content.
 */
function findDependencyLine(lines: string[], packageName: string, version: string): number {
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // Match patterns like: "package-name": "^1.0.0"
    if (line.includes(`"${packageName}"`) && line.includes(version)) {
      return i + 1; // 1-indexed
    }
  }
  return 1; // Default to line 1 if not found
}

/**
 * Checks for non-public registry URLs in the package.json.
 * Looks at publishConfig.registry, and any resolved URLs in dependencies.
 */
function checkRegistryUrls(
  packageJson: Record<string, unknown>,
  lines: string[],
  filePath: string,
  violations: ViolationEntry[]
): void {
  // Check publishConfig.registry
  const publishConfig = packageJson['publishConfig'] as Record<string, string> | undefined;
  if (publishConfig?.registry && isNonPublicRegistry(publishConfig.registry)) {
    const lineNumber = findRegistryLine(lines, publishConfig.registry);
    violations.push({
      filePath,
      lineNumber,
      column: 1,
      category: 'internal-package',
      matchedText: `publishConfig.registry: ${publishConfig.registry}`,
      ruleId: 'dep-registry-public',
      severity: 'error',
    });
  }

  // Check top-level registry field (used by some package managers)
  const topRegistry = packageJson['registry'] as string | undefined;
  if (topRegistry && isNonPublicRegistry(topRegistry)) {
    const lineNumber = findRegistryLine(lines, topRegistry);
    violations.push({
      filePath,
      lineNumber,
      column: 1,
      category: 'internal-package',
      matchedText: `registry: ${topRegistry}`,
      ruleId: 'dep-registry-public',
      severity: 'error',
    });
  }

  // Check for resolution/overrides that reference non-public registries
  const resolutions = packageJson['resolutions'] as Record<string, string> | undefined;
  if (resolutions) {
    for (const [pkg, url] of Object.entries(resolutions)) {
      if (typeof url === 'string' && url.startsWith('http') && isNonPublicRegistry(url)) {
        const lineNumber = findRegistryLine(lines, url);
        violations.push({
          filePath,
          lineNumber,
          column: 1,
          category: 'internal-package',
          matchedText: `resolutions.${pkg}: ${url}`,
          ruleId: 'dep-registry-public',
          severity: 'error',
        });
      }
    }
  }
}

/**
 * Finds the line number where a registry URL appears in the file content.
 */
function findRegistryLine(lines: string[], registryUrl: string): number {
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].includes(registryUrl)) {
      return i + 1;
    }
  }
  return 1;
}
