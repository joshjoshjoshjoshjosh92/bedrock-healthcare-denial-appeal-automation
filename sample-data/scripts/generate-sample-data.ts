// SPDX-License-Identifier: Apache-2.0

/**
 * Sample Data Orchestrator
 *
 * Orchestrates all sample data generators in sequence:
 * 1. EDI 835 (3 denial scenario files)
 * 2. EDI 277 (2 claim status response files)
 * 3. FHIR bundles (5 resource bundle files)
 * 4. PDF denial letters (2 PDF files with distinct layouts)
 *
 * Error handling:
 * - Fails fast on cross-reference violations (FHIR integrity)
 * - Retries PDF generation once on failure
 * - Reports which generator failed and why
 *
 * Usage:
 *   npx ts-node sample-data/scripts/generate-sample-data.ts
 *   npm run generate-sample-data
 */

import * as path from 'path';
import * as fs from 'fs';
import { generateAllEdi835Files } from './generate-edi835';
import { generateAllEDI277Files } from './generate-edi277';
import { generateAllFhirFiles } from './generate-fhir';
import { generateAllPdfLetters } from './generate-pdf-letters';

// ─── Cross-Reference Validation ─────────────────────────────────────────────

/**
 * Validates cross-referential integrity across generated FHIR resources.
 * Ensures all patient and encounter references resolve within the bundles.
 *
 * Fails fast if any reference is orphaned.
 */
function validateFhirCrossReferences(fhirDir: string): void {
  const patientsPath = path.join(fhirDir, 'patients.json');
  const encountersPath = path.join(fhirDir, 'encounters.json');
  const proceduresPath = path.join(fhirDir, 'procedures.json');
  const conditionsPath = path.join(fhirDir, 'conditions.json');
  const diagnosticReportsPath = path.join(fhirDir, 'diagnostic-reports.json');

  // Load all bundles
  const patients = JSON.parse(fs.readFileSync(patientsPath, 'utf-8'));
  const encounters = JSON.parse(fs.readFileSync(encountersPath, 'utf-8'));
  const procedures = JSON.parse(fs.readFileSync(proceduresPath, 'utf-8'));
  const conditions = JSON.parse(fs.readFileSync(conditionsPath, 'utf-8'));
  const diagnosticReports = JSON.parse(fs.readFileSync(diagnosticReportsPath, 'utf-8'));

  // Collect valid patient and encounter IDs
  const patientIds = new Set<string>(
    patients.entry.map((e: { resource: { id: string } }) => e.resource.id)
  );
  const encounterIds = new Set<string>(
    encounters.entry.map((e: { resource: { id: string } }) => e.resource.id)
  );

  const errors: string[] = [];

  // Validate encounter references to patients
  for (const entry of encounters.entry) {
    const resource = entry.resource;
    const patientRef = resource.subject?.reference;
    if (patientRef) {
      const refId = patientRef.replace('Patient/', '');
      if (!patientIds.has(refId)) {
        errors.push(`Encounter/${resource.id} references non-existent ${patientRef}`);
      }
    }
  }

  // Validate procedure references to patients and encounters
  for (const entry of procedures.entry) {
    const resource = entry.resource;
    const patientRef = resource.subject?.reference;
    if (patientRef) {
      const refId = patientRef.replace('Patient/', '');
      if (!patientIds.has(refId)) {
        errors.push(`Procedure/${resource.id} references non-existent ${patientRef}`);
      }
    }
    const encounterRef = resource.encounter?.reference;
    if (encounterRef) {
      const refId = encounterRef.replace('Encounter/', '');
      if (!encounterIds.has(refId)) {
        errors.push(`Procedure/${resource.id} references non-existent ${encounterRef}`);
      }
    }
  }

  // Validate condition references to patients and encounters
  for (const entry of conditions.entry) {
    const resource = entry.resource;
    const patientRef = resource.subject?.reference;
    if (patientRef) {
      const refId = patientRef.replace('Patient/', '');
      if (!patientIds.has(refId)) {
        errors.push(`Condition/${resource.id} references non-existent ${patientRef}`);
      }
    }
    const encounterRef = resource.encounter?.reference;
    if (encounterRef) {
      const refId = encounterRef.replace('Encounter/', '');
      if (!encounterIds.has(refId)) {
        errors.push(`Condition/${resource.id} references non-existent ${encounterRef}`);
      }
    }
  }

  // Validate diagnostic report references to patients and encounters
  for (const entry of diagnosticReports.entry) {
    const resource = entry.resource;
    const patientRef = resource.subject?.reference;
    if (patientRef) {
      const refId = patientRef.replace('Patient/', '');
      if (!patientIds.has(refId)) {
        errors.push(`DiagnosticReport/${resource.id} references non-existent ${patientRef}`);
      }
    }
    const encounterRef = resource.encounter?.reference;
    if (encounterRef) {
      const refId = encounterRef.replace('Encounter/', '');
      if (!encounterIds.has(refId)) {
        errors.push(`DiagnosticReport/${resource.id} references non-existent ${encounterRef}`);
      }
    }
  }

  if (errors.length > 0) {
    throw new Error(
      `FHIR cross-reference integrity violation:\n${errors.map((e) => `  - ${e}`).join('\n')}`
    );
  }
}

// ─── Orchestrator ────────────────────────────────────────────────────────────

interface GenerationResult {
  generator: string;
  files: string[];
  durationMs: number;
}

/**
 * Runs all sample data generators in sequence and validates cross-references.
 *
 * Generation order:
 * 1. EDI 835 — denial payment/advice transactions
 * 2. EDI 277 — claim status responses
 * 3. FHIR — patient/encounter/procedure/condition/diagnostic-report bundles
 * 4. PDF — denial letters with distinct payer formats
 *
 * After FHIR generation, cross-referential integrity is validated.
 * PDF generation is retried once on failure.
 */
export async function generateAllSampleData(baseDir: string): Promise<GenerationResult[]> {
  const results: GenerationResult[] = [];

  const ediDir = path.join(baseDir, 'edi');
  const fhirDir = path.join(baseDir, 'fhir');
  const pdfDir = path.join(baseDir, 'pdf');

  console.log('═══════════════════════════════════════════════════════════════');
  console.log('  Sample Data Generator — Denial Appeal Pipeline');
  console.log('═══════════════════════════════════════════════════════════════');
  console.log(`  Output directory: ${baseDir}`);
  console.log('');

  // ── Step 1: Generate EDI 835 files ──────────────────────────────────────
  console.log('▶ [1/4] Generating EDI 835 denial scenario files...');
  const edi835Start = Date.now();
  const edi835Files = await generateAllEdi835Files(ediDir);
  const edi835Duration = Date.now() - edi835Start;
  results.push({ generator: 'EDI 835', files: edi835Files, durationMs: edi835Duration });
  console.log(`  ✓ Generated ${edi835Files.length} files (${edi835Duration}ms)`);
  for (const file of edi835Files) {
    console.log(`    - ${path.basename(file)}`);
  }
  console.log('');

  // ── Step 2: Generate EDI 277 files ──────────────────────────────────────
  console.log('▶ [2/4] Generating EDI 277 claim status response files...');
  const edi277Start = Date.now();
  generateAllEDI277Files(ediDir);
  const edi277Duration = Date.now() - edi277Start;
  const edi277Files = [
    path.join(ediDir, '277-medical-necessity-denial.edi'),
    path.join(ediDir, '277-coding-error-denial.edi'),
  ];
  results.push({ generator: 'EDI 277', files: edi277Files, durationMs: edi277Duration });
  console.log(`  ✓ Generated ${edi277Files.length} files (${edi277Duration}ms)`);
  for (const file of edi277Files) {
    console.log(`    - ${path.basename(file)}`);
  }
  console.log('');

  // ── Step 3: Generate FHIR resource bundles ──────────────────────────────
  console.log('▶ [3/4] Generating FHIR R4 resource bundles...');
  const fhirStart = Date.now();
  const fhirFiles = generateAllFhirFiles(fhirDir);
  const fhirDuration = Date.now() - fhirStart;
  results.push({ generator: 'FHIR R4', files: fhirFiles, durationMs: fhirDuration });
  console.log(`  ✓ Generated ${fhirFiles.length} files (${fhirDuration}ms)`);
  for (const file of fhirFiles) {
    console.log(`    - ${path.basename(file)}`);
  }
  console.log('');

  // ── Cross-reference validation (fail fast) ──────────────────────────────
  console.log('  ⟳ Validating FHIR cross-referential integrity...');
  validateFhirCrossReferences(fhirDir);
  console.log('  ✓ All patient/encounter references resolve correctly');
  console.log('');

  // ── Step 4: Generate PDF denial letters (retry once on failure) ─────────
  console.log('▶ [4/4] Generating PDF denial letters...');
  const pdfStart = Date.now();
  let pdfFiles: string[];

  try {
    pdfFiles = await generateAllPdfLetters(pdfDir);
  } catch (firstError) {
    console.warn('  ⚠ PDF generation failed, retrying once...');
    try {
      pdfFiles = await generateAllPdfLetters(pdfDir);
    } catch (retryError) {
      throw new Error(
        `PDF generation failed after retry: ${retryError instanceof Error ? retryError.message : String(retryError)}`
      );
    }
  }

  const pdfDuration = Date.now() - pdfStart;
  results.push({ generator: 'PDF Letters', files: pdfFiles, durationMs: pdfDuration });
  console.log(`  ✓ Generated ${pdfFiles.length} files (${pdfDuration}ms)`);
  for (const file of pdfFiles) {
    console.log(`    - ${path.basename(file)}`);
  }
  console.log('');

  // ── Summary ─────────────────────────────────────────────────────────────
  const totalFiles = results.reduce((sum, r) => sum + r.files.length, 0);
  const totalDuration = results.reduce((sum, r) => sum + r.durationMs, 0);

  console.log('═══════════════════════════════════════════════════════════════');
  console.log(`  ✓ Complete: ${totalFiles} files generated in ${totalDuration}ms`);
  console.log('═══════════════════════════════════════════════════════════════');

  return results;
}

// ─── CLI Entry Point ────────────────────────────────────────────────────────

async function main(): Promise<void> {
  const baseDir = path.resolve(__dirname, '..');

  // Verify output directory is writable
  try {
    fs.accessSync(baseDir, fs.constants.W_OK);
  } catch {
    console.error(`Error: Output directory is not writable: ${baseDir}`);
    process.exit(1);
  }

  try {
    await generateAllSampleData(baseDir);
  } catch (error) {
    console.error('\n✗ Sample data generation failed:');
    console.error(`  ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}

if (require.main === module) {
  main();
}
