// SPDX-License-Identifier: Apache-2.0

/**
 * EDI 835 (Health Care Claim Payment/Advice) generator for denial scenarios.
 *
 * Generates synthetic EDI 835 files for 3 denial types:
 * - Medical necessity (CARC CO-50)
 * - Coding error (CARC CO-4)
 * - Timely filing (CARC CO-29)
 *
 * All data is synthetic with obviously fictitious names, UUID identifiers,
 * dates within 2024-01-01 to 2024-06-30, and round dollar amounts.
 */

import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';

/**
 * Denial scenario configuration for EDI 835 generation.
 */
export interface Edi835Scenario {
  denialType: 'medical-necessity' | 'coding-error' | 'timely-filing';
  patientLastName: string;
  patientFirstName: string;
  claimId: string;
  payerName: string;
  payerId: string;
  providerNpi: string;
  providerTaxId: string;
  chargeAmount: number;
  paidAmount: number;
  adjustmentAmount: number;
  carcCode: string;
  carcGroupCode: string;
  rarcCode: string;
  serviceDate: string;
  claimReceivedDate: string;
  paymentDate: string;
  procedureCode: string;
  diagnosisCode: string;
  controlNumber: string;
  traceNumber: string;
}

/**
 * Formats a date as YYYYMMDD for EDI segments. Uses UTC to avoid timezone shifts.
 */
function formatEdiDate(date: Date): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}${month}${day}`;
}

/**
 * Generates a UUID v4 using Node.js crypto module.
 */
function generateUuid(): string {
  return crypto.randomUUID();
}

/**
 * Generates a random numeric string of specified length.
 */
function randomNumeric(length: number): string {
  let result = '';
  for (let i = 0; i < length; i++) {
    result += Math.floor(Math.random() * 10).toString();
  }
  return result;
}

/**
 * Generates a synthetic NPI-like number (10 digits, starts with 99 to be obviously synthetic).
 */
function generateSyntheticNpi(): string {
  return `99${randomNumeric(8)}`;
}

/**
 * Generates a synthetic Tax ID (EIN format, starts with 00 to be obviously fake).
 */
function generateSyntheticTaxId(): string {
  return `00${randomNumeric(7)}`;
}

/**
 * Creates a scenario configuration for a given denial type.
 */
export function createScenario(denialType: Edi835Scenario['denialType']): Edi835Scenario {
  const scenarioIndex = ['medical-necessity', 'coding-error', 'timely-filing'].indexOf(denialType);

  const patientNames: Array<{ first: string; last: string }> = [
    { first: 'TESTPATIENT', last: 'SAMPLE ONE' },
    { first: 'TESTPATIENT', last: 'SAMPLE TWO' },
    { first: 'TESTPATIENT', last: 'SAMPLE THREE' },
  ];

  const payerNames = [
    { name: 'SAMPLE HEALTH PLAN', id: 'SAMPLEHP001' },
    { name: 'TEST INSURANCE CO', id: 'TESTIC002' },
    { name: 'FICTITIOUS PAYER INC', id: 'FICTPY003' },
  ];

  const chargeAmounts = [1500, 3200, 2800];
  const procedureCodes = ['99213', '99214', '99215'];
  const diagnosisCodes = ['M54.5', 'J06.9', 'K21.0'];

  const carcConfig: Record<string, { groupCode: string; code: string; rarc: string }> = {
    'medical-necessity': { groupCode: 'CO', code: '50', rarc: 'N115' },
    'coding-error': { groupCode: 'CO', code: '4', rarc: 'N386' },
    'timely-filing': { groupCode: 'CO', code: '29', rarc: 'MA130' },
  };

  // Fixed dates within the 2024-01-01 to 2024-06-30 window per scenario
  const serviceDates = [
    new Date('2024-01-15'),
    new Date('2024-02-20'),
    new Date('2024-03-10'),
  ];

  const claimReceivedDates = [
    new Date('2024-01-20'),
    new Date('2024-02-25'),
    new Date('2024-03-15'),
  ];

  const paymentDates = [
    new Date('2024-02-19'),
    new Date('2024-03-26'),
    new Date('2024-04-14'),
  ];

  const carc = carcConfig[denialType];

  return {
    denialType,
    patientLastName: patientNames[scenarioIndex].last,
    patientFirstName: patientNames[scenarioIndex].first,
    claimId: generateUuid(),
    payerName: payerNames[scenarioIndex].name,
    payerId: payerNames[scenarioIndex].id,
    providerNpi: generateSyntheticNpi(),
    providerTaxId: generateSyntheticTaxId(),
    chargeAmount: chargeAmounts[scenarioIndex],
    paidAmount: 0,
    adjustmentAmount: chargeAmounts[scenarioIndex],
    carcCode: carc.code,
    carcGroupCode: carc.groupCode,
    rarcCode: carc.rarc,
    serviceDate: formatEdiDate(serviceDates[scenarioIndex]),
    claimReceivedDate: formatEdiDate(claimReceivedDates[scenarioIndex]),
    paymentDate: formatEdiDate(paymentDates[scenarioIndex]),
    procedureCode: procedureCodes[scenarioIndex],
    diagnosisCode: diagnosisCodes[scenarioIndex],
    controlNumber: generateUuid().replace(/-/g, '').substring(0, 9),
    traceNumber: generateUuid().replace(/-/g, '').substring(0, 15),
  };
}

/**
 * Generates an EDI 835 transaction string from a scenario.
 *
 * The EDI 835 format uses the following segment structure:
 * ISA - Interchange Control Header
 * GS - Functional Group Header
 * ST - Transaction Set Header (835)
 * BPR - Financial Information
 * TRN - Reassociation Trace Number
 * REF - Reference Identification
 * DTM - Date/Time Reference
 * N1 - Payer Identification
 * N1 - Payee Identification
 * CLP - Claim Payment Information
 * CAS - Claim Adjustment (denial reason)
 * NM1 - Patient Name
 * SVC - Service Payment Information
 * DTM - Service Date
 * SE - Transaction Set Trailer
 * GE - Functional Group Trailer
 * IEA - Interchange Control Trailer
 */
export function generateEdi835(scenario: Edi835Scenario): string {
  const segments: string[] = [];
  const elementSeparator = '*';
  const segmentTerminator = '~';

  // ISA - Interchange Control Header
  segments.push(
    [
      'ISA',
      '00', // Authorization Information Qualifier
      '          ', // Authorization Information (10 spaces)
      '00', // Security Information Qualifier
      '          ', // Security Information (10 spaces)
      'ZZ', // Interchange ID Qualifier (Sender)
      padRight(scenario.payerId, 15), // Interchange Sender ID
      'ZZ', // Interchange ID Qualifier (Receiver)
      padRight('SAMPLEPROV001', 15), // Interchange Receiver ID
      scenario.paymentDate.substring(2, 8), // Interchange Date (YYMMDD)
      '1200', // Interchange Time
      '^', // Repetition Separator
      '00501', // Interchange Control Version
      padLeft(scenario.controlNumber, 9, '0'), // Interchange Control Number
      '0', // Acknowledgment Requested
      'T', // Usage Indicator (T=Test)
      ':', // Component Element Separator
    ].join(elementSeparator)
  );

  // GS - Functional Group Header
  segments.push(
    [
      'GS',
      'HP', // Functional Identifier Code (Health Care Claim Payment/Advice)
      scenario.payerId, // Application Sender's Code
      'SAMPLEPROV001', // Application Receiver's Code
      scenario.paymentDate, // Date
      '1200', // Time
      '1', // Group Control Number
      'X', // Responsible Agency Code
      '005010X221A1', // Version/Release/Industry Identifier Code
    ].join(elementSeparator)
  );

  // ST - Transaction Set Header
  segments.push(['ST', '835', '0001', '005010X221A1'].join(elementSeparator));

  // BPR - Financial Information (Beginning of Payment)
  segments.push(
    [
      'BPR',
      'H', // Transaction Handling Code (H=Notification Only, no payment)
      '0.00', // Total Actual Provider Payment Amount
      'C', // Credit/Debit Flag
      'NON', // Payment Method Code (NON = no payment)
      '', // Payment Format Code
      '', // DFI ID Number Qualifier (Sender)
      '', // DFI Identification Number (Sender)
      '', // Account Number Qualifier (Sender)
      '', // Account Number (Sender)
      '', // Originating Company Identifier
      '', // Originating Company Supplemental Code
      '', // DFI ID Number Qualifier (Receiver)
      '', // DFI Identification Number (Receiver)
      '', // Account Number Qualifier (Receiver)
      '', // Account Number (Receiver)
      scenario.paymentDate, // Check Issue or EFT Effective Date
    ].join(elementSeparator)
  );

  // TRN - Reassociation Trace Number
  segments.push(
    [
      'TRN',
      '1', // Trace Type Code
      scenario.traceNumber, // Reference Identification
      '1' + scenario.payerId, // Originating Company Identifier
    ].join(elementSeparator)
  );

  // REF - Receiver Identification
  segments.push(
    ['REF', 'EV', 'SAMPLEPROV001'].join(elementSeparator)
  );

  // DTM - Production Date
  segments.push(['DTM', '405', scenario.paymentDate].join(elementSeparator));

  // N1 - Payer Identification
  segments.push(
    [
      'N1',
      'PR', // Entity Identifier Code (Payer)
      scenario.payerName,
      'XV', // Identification Code Qualifier (CMS Plan ID)
      scenario.payerId,
    ].join(elementSeparator)
  );

  // N1 - Payee Identification
  segments.push(
    [
      'N1',
      'PE', // Entity Identifier Code (Payee)
      'SAMPLE MEDICAL GROUP',
      'XX', // Identification Code Qualifier (NPI)
      scenario.providerNpi,
    ].join(elementSeparator)
  );

  // CLP - Claim Payment Information
  segments.push(
    [
      'CLP',
      scenario.claimId, // Claim Submitter Identifier
      '4', // Claim Status Code (4 = Denied)
      scenario.chargeAmount.toFixed(2), // Total Claim Charge Amount
      scenario.paidAmount.toFixed(2), // Claim Payment Amount
      '', // Patient Responsibility Amount
      '13', // Claim Filing Indicator Code (Point of Service)
      scenario.controlNumber, // Payer Claim Control Number
      '', // Facility Type Code
      '', // Claim Frequency Code
    ].join(elementSeparator)
  );

  // CAS - Claim Adjustment Segment (denial reason)
  segments.push(
    [
      'CAS',
      scenario.carcGroupCode, // Claim Adjustment Group Code
      scenario.carcCode, // Claim Adjustment Reason Code
      scenario.adjustmentAmount.toFixed(2), // Monetary Amount
      '1', // Quantity
    ].join(elementSeparator)
  );

  // NM1 - Patient Name
  segments.push(
    [
      'NM1',
      'QC', // Entity Identifier Code (Patient)
      '1', // Entity Type Qualifier (Person)
      scenario.patientLastName, // Name Last
      scenario.patientFirstName, // Name First
      '', // Name Middle
      '', // Name Prefix
      '', // Name Suffix
      'MI', // Identification Code Qualifier (Member ID)
      generateUuid(), // Identification Code (Member ID)
    ].join(elementSeparator)
  );

  // SVC - Service Payment Information
  segments.push(
    [
      'SVC',
      `HC:${scenario.procedureCode}`, // Composite Medical Procedure Identifier
      scenario.chargeAmount.toFixed(2), // Line Item Charge Amount
      scenario.paidAmount.toFixed(2), // Line Item Provider Payment Amount
      '', // Revenue Code
      '1', // Units of Service Paid Count
    ].join(elementSeparator)
  );

  // DTM - Service Date
  segments.push(['DTM', '472', scenario.serviceDate].join(elementSeparator));

  // CAS - Service Level Adjustment
  segments.push(
    [
      'CAS',
      scenario.carcGroupCode,
      scenario.carcCode,
      scenario.adjustmentAmount.toFixed(2),
      '1',
    ].join(elementSeparator)
  );

  // REF - RARC (Remittance Advice Remark Code)
  segments.push(['REF', 'LU', scenario.rarcCode].join(elementSeparator));

  // SE - Transaction Set Trailer (count segments from ST to SE inclusive)
  const stIndex = 2; // ST is at index 2 (after ISA, GS)
  const segmentCount = segments.length - stIndex + 1; // +1 for SE itself
  segments.push(['SE', String(segmentCount), '0001'].join(elementSeparator));

  // GE - Functional Group Trailer
  segments.push(['GE', '1', '1'].join(elementSeparator));

  // IEA - Interchange Control Trailer
  segments.push(
    ['IEA', '1', padLeft(scenario.controlNumber, 9, '0')].join(elementSeparator)
  );

  return segments.map((seg) => seg + segmentTerminator).join('\n');
}

/**
 * Pads a string on the right to a specified length.
 */
function padRight(str: string, length: number, char = ' '): string {
  return str.padEnd(length, char).substring(0, length);
}

/**
 * Pads a string on the left to a specified length.
 */
function padLeft(str: string, length: number, char = '0'): string {
  return str.padStart(length, char).substring(0, length);
}

/**
 * Generates all 3 EDI 835 denial scenario files and writes them to the output directory.
 */
export async function generateAllEdi835Files(outputDir: string): Promise<string[]> {
  // Ensure output directory exists
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  const denialTypes: Array<Edi835Scenario['denialType']> = [
    'medical-necessity',
    'coding-error',
    'timely-filing',
  ];

  const generatedFiles: string[] = [];

  for (const denialType of denialTypes) {
    const scenario = createScenario(denialType);
    const ediContent = generateEdi835(scenario);
    const filename = `835-${denialType}.edi`;
    const filePath = path.join(outputDir, filename);

    fs.writeFileSync(filePath, ediContent, 'utf-8');
    generatedFiles.push(filePath);
  }

  return generatedFiles;
}

/**
 * Main entry point when run directly.
 */
async function main(): Promise<void> {
  const outputDir = path.resolve(__dirname, '..', 'edi');
  console.log(`Generating EDI 835 denial scenario files to: ${outputDir}`);

  const files = await generateAllEdi835Files(outputDir);

  console.log(`Generated ${files.length} EDI 835 files:`);
  for (const file of files) {
    console.log(`  - ${path.basename(file)}`);
  }
}

// Run if executed directly
if (require.main === module) {
  main().catch((err) => {
    console.error('Error generating EDI 835 files:', err);
    process.exit(1);
  });
}
