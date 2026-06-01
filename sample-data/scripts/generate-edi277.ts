// SPDX-License-Identifier: Apache-2.0

/**
 * EDI 277 Claim Status Response Generator
 *
 * Generates synthetic EDI 277 (Health Care Claim Status Response) files
 * for denial scenarios. These files exercise the ingestion pipeline's
 * EDI 277 parsing path without containing any real patient data.
 *
 * Output: sample-data/edi/277-medical-necessity-denial.edi
 *         sample-data/edi/277-coding-error-denial.edi
 *
 * Identifiers are consistent with the EDI 835 scenarios for cross-reference.
 */

import * as fs from 'fs';
import * as path from 'path';

// ─── Shared Identifiers (consistent with EDI 835 scenarios) ─────────────────

/**
 * These identifiers match those used in the EDI 835 generator to enable
 * cross-referencing between claim payment/advice and claim status responses.
 */
const SCENARIOS = {
  medicalNecessity: {
    claimId: 'CLM-2024-MN-001',
    patientId: 'PAT-SAMPLE-001',
    patientLastName: 'TESTPATIENT',
    patientFirstName: 'SAMPLE ONE',
    payerId: 'SMPL-PAYER-01',
    payerName: 'SAMPLE HEALTH PLAN ALPHA',
    providerNpi: '1234567890',
    providerName: 'SAMPLE MEDICAL GROUP',
    statusCategoryCode: 'A3',  // Acknowledgement/Rejected
    statusCode: '4',           // Denied
    entityCode: 'PR',          // Payer
    chargedAmount: '1500.00',
    serviceDate: '20240115',
    statusDate: '20240201',
    traceNumber: 'TRC-2024-MN-001',
    referenceId: 'REF-2024-MN-001',
  },
  codingError: {
    claimId: 'CLM-2024-CE-002',
    patientId: 'PAT-SAMPLE-002',
    patientLastName: 'TESTPATIENT',
    patientFirstName: 'SAMPLE TWO',
    payerId: 'SMPL-PAYER-02',
    payerName: 'SAMPLE HEALTH PLAN BETA',
    providerNpi: '9876543210',
    providerName: 'SAMPLE CLINIC SERVICES',
    statusCategoryCode: 'A7',  // Acknowledgement/Not Found
    statusCode: '21',          // Missing Information
    entityCode: 'PR',          // Payer
    chargedAmount: '3200.00',
    serviceDate: '20240301',
    statusDate: '20240320',
    traceNumber: 'TRC-2024-CE-002',
    referenceId: 'REF-2024-CE-002',
  },
} as const;

// ─── EDI 277 Template Builder ───────────────────────────────────────────────

interface EDI277Scenario {
  claimId: string;
  patientId: string;
  patientLastName: string;
  patientFirstName: string;
  payerId: string;
  payerName: string;
  providerNpi: string;
  providerName: string;
  statusCategoryCode: string;
  statusCode: string;
  entityCode: string;
  chargedAmount: string;
  serviceDate: string;
  statusDate: string;
  traceNumber: string;
  referenceId: string;
}

/**
 * Generates a valid EDI 277 (Claim Status Response) transaction.
 *
 * Segment structure follows X12 005010X212 implementation guide:
 * - ISA: Interchange Control Header
 * - GS: Functional Group Header
 * - ST: Transaction Set Header (277)
 * - BHT: Beginning of Hierarchical Transaction
 * - HL: Hierarchical Level (Information Source, Information Receiver, Patient)
 * - NM1: Entity Name (Payer, Provider, Patient)
 * - TRN: Trace Number
 * - STC: Status Information (category:code:entity)
 * - REF: Reference Identification
 * - DTP: Date/Time Period
 * - SE: Transaction Set Trailer
 * - GE: Functional Group Trailer
 * - IEA: Interchange Control Trailer
 */
function generateEDI277(scenario: EDI277Scenario, controlNumber: string): string {
  const padRight = (str: string, len: number): string => str.padEnd(len, ' ').substring(0, len);
  const currentDate = scenario.statusDate.substring(0, 8);
  const currentTime = '0800';

  const segments: string[] = [
    // ISA - Interchange Control Header
    `ISA*00*${padRight('', 10)}*00*${padRight('', 10)}*ZZ*${padRight('SAMPLE-SENDER', 15)}*ZZ*${padRight('SAMPLE-RECVR', 15)}*${currentDate.substring(2, 8)}*${currentTime}*^*00501*${controlNumber.padStart(9, '0')}*0*P*:~`,

    // GS - Functional Group Header
    `GS*HN*SAMPLE-SENDER*SAMPLE-RECVR*${currentDate}*${currentTime}*${controlNumber}*X*005010X212~`,

    // ST - Transaction Set Header (277 = Claim Status Response)
    `ST*277*0001~`,

    // BHT - Beginning of Hierarchical Transaction
    // 0010 = Original, 08 = Status
    `BHT*0010*08*${scenario.referenceId}*${currentDate}*${currentTime}~`,

    // HL - Hierarchical Level 1: Information Source (Payer)
    `HL*1**20*1~`,

    // NM1 - Payer Name
    `NM1*PR*2*${scenario.payerName}*****PI*${scenario.payerId}~`,

    // HL - Hierarchical Level 2: Information Receiver (Provider)
    `HL*2*1*21*1~`,

    // NM1 - Provider Name
    `NM1*41*2*${scenario.providerName}*****XX*${scenario.providerNpi}~`,

    // HL - Hierarchical Level 3: Patient (Subscriber)
    `HL*3*2*22*0~`,

    // NM1 - Patient/Subscriber Name
    `NM1*IL*1*${scenario.patientLastName}*${scenario.patientFirstName}****MI*${scenario.patientId}~`,

    // TRN - Claim-level Trace Number
    `TRN*2*${scenario.claimId}*${scenario.traceNumber}~`,

    // STC - Status Information
    // Composite: status_category_code:status_code:entity_code
    `STC*${scenario.statusCategoryCode}:${scenario.statusCode}:${scenario.entityCode}*${scenario.statusDate}*${scenario.chargedAmount}~`,

    // REF - Claim Reference (Patient Account Number)
    `REF*EJ*${scenario.claimId}~`,

    // DTP - Service Date
    `DTP*472*D8*${scenario.serviceDate}~`,

    // DTP - Status Date
    `DTP*106*D8*${scenario.statusDate}~`,

    // SE - Transaction Set Trailer (segment count includes ST and SE)
    `SE*15*0001~`,

    // GE - Functional Group Trailer
    `GE*1*${controlNumber}~`,

    // IEA - Interchange Control Trailer
    `IEA*1*${controlNumber.padStart(9, '0')}~`,
  ];

  return segments.join('\n');
}

// ─── File Generation ────────────────────────────────────────────────────────

/**
 * Generates all EDI 277 sample files and writes them to the output directory.
 */
export function generateAllEDI277Files(outputDir: string): void {
  // Ensure output directory exists
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  // Generate medical necessity denial (A3/4 - Rejected/Denied)
  const medicalNecessityContent = generateEDI277(SCENARIOS.medicalNecessity, '100001');
  const medicalNecessityPath = path.join(outputDir, '277-medical-necessity-denial.edi');
  fs.writeFileSync(medicalNecessityPath, medicalNecessityContent, 'utf-8');
  console.log(`Generated: ${medicalNecessityPath}`);

  // Generate coding error denial (A7/21 - Not Found/Missing Information)
  const codingErrorContent = generateEDI277(SCENARIOS.codingError, '100002');
  const codingErrorPath = path.join(outputDir, '277-coding-error-denial.edi');
  fs.writeFileSync(codingErrorPath, codingErrorContent, 'utf-8');
  console.log(`Generated: ${codingErrorPath}`);
}

// ─── Exports for testing ────────────────────────────────────────────────────

export { generateEDI277, SCENARIOS, EDI277Scenario };

// ─── CLI Entry Point ────────────────────────────────────────────────────────

if (require.main === module) {
  const outputDir = path.resolve(__dirname, '..', 'edi');
  generateAllEDI277Files(outputDir);
  console.log('\nEDI 277 generation complete.');
}
