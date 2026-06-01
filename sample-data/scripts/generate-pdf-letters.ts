// SPDX-License-Identifier: Apache-2.0

/**
 * PDF Denial Letter Generator using pdf-lib.
 *
 * Generates synthetic PDF denial letters with distinct payer format layouts:
 * 1. denial-letter-medical-necessity.pdf — formal letter format from SAMPLE HEALTH PLAN
 * 2. denial-letter-coding-error.pdf — tabular/form format from TEST INSURANCE CO
 *
 * All data is synthetic with obviously fictitious names, placeholder identifiers,
 * dates within 2024-01-01 to 2024-06-30, and round dollar amounts.
 */

import { PDFDocument, StandardFonts, rgb, PDFPage, PDFFont } from 'pdf-lib';
import * as fs from 'fs';
import * as path from 'path';

/**
 * Configuration for a denial letter scenario.
 */
export interface DenialLetterScenario {
  payerName: string;
  payerAddress: string;
  payerCity: string;
  payerPhone: string;
  patientName: string;
  patientId: string;
  claimId: string;
  claimNumber: string;
  serviceDate: string;
  denialDate: string;
  deniedAmount: string;
  procedureCode: string;
  diagnosisCode: string;
  denialReasonCode: string;
  denialReasonText: string;
  providerName: string;
  providerNpi: string;
  appealDeadline: string;
  appealInstructions: string;
}

/**
 * Creates the medical necessity denial scenario.
 */
export function createMedicalNecessityScenario(): DenialLetterScenario {
  return {
    payerName: 'SAMPLE HEALTH PLAN',
    payerAddress: '1234 Test Boulevard, Suite 100',
    payerCity: 'Anytown, ST 00000',
    payerPhone: '(555) 000-0001',
    patientName: 'TESTPATIENT SAMPLE ONE',
    patientId: 'MEM-SAMPLE-001-2024',
    claimId: 'CLM-2024-MN-001',
    claimNumber: 'CLM-2024-MN-001',
    serviceDate: '01/15/2024',
    denialDate: '02/19/2024',
    deniedAmount: '$1,500.00',
    procedureCode: '99213',
    diagnosisCode: 'M54.5',
    denialReasonCode: 'CO-50',
    denialReasonText:
      'These are non-covered services because they are not deemed medically necessary ' +
      'based on the clinical information provided. The documentation submitted does not ' +
      'support the medical necessity for the requested service. The clinical records do ' +
      'not demonstrate that the service was required for the diagnosis and treatment of ' +
      'the patient\'s condition.',
    providerName: 'SAMPLE MEDICAL GROUP',
    providerNpi: '9900000001',
    appealDeadline: '08/19/2024',
    appealInstructions:
      'You have the right to appeal this decision within 180 days of the date of this ' +
      'notice. To file an appeal, submit a written request along with any supporting ' +
      'clinical documentation to the address above. Include the claim number and member ' +
      'ID on all correspondence.',
  };
}

/**
 * Creates the coding error denial scenario.
 */
export function createCodingErrorScenario(): DenialLetterScenario {
  return {
    payerName: 'TEST INSURANCE CO',
    payerAddress: '5678 Placeholder Avenue',
    payerCity: 'Fakeville, ST 00000',
    payerPhone: '(555) 000-0002',
    patientName: 'TESTPATIENT SAMPLE TWO',
    patientId: 'MEM-SAMPLE-002-2024',
    claimId: 'CLM-2024-CE-002',
    claimNumber: 'CLM-2024-CE-002',
    serviceDate: '02/20/2024',
    denialDate: '03/26/2024',
    deniedAmount: '$3,200.00',
    procedureCode: '99214',
    diagnosisCode: 'J06.9',
    denialReasonCode: 'CO-4',
    denialReasonText:
      'The procedure code is inconsistent with the modifier used, or a required modifier ' +
      'is missing. The submitted procedure code does not match the diagnosis code provided. ' +
      'Please review the coding and resubmit with the correct procedure and diagnosis ' +
      'code combination.',
    providerName: 'SAMPLE MEDICAL GROUP',
    providerNpi: '9900000002',
    appealDeadline: '09/26/2024',
    appealInstructions:
      'To appeal this determination, submit a corrected claim or written appeal with ' +
      'supporting documentation within 180 days. Include the claim reference number ' +
      'and member ID. Appeals may be submitted by mail or fax to (555) 000-0099.',
  };
}

/**
 * Draws wrapped text on a PDF page and returns the new Y position.
 */
function drawWrappedText(
  page: PDFPage,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  font: PDFFont,
  fontSize: number,
  lineHeight: number
): number {
  const words = text.split(' ');
  let currentLine = '';
  let currentY = y;

  for (const word of words) {
    const testLine = currentLine ? `${currentLine} ${word}` : word;
    const testWidth = font.widthOfTextAtSize(testLine, fontSize);

    if (testWidth > maxWidth && currentLine) {
      page.drawText(currentLine, { x, y: currentY, size: fontSize, font, color: rgb(0, 0, 0) });
      currentY -= lineHeight;
      currentLine = word;
    } else {
      currentLine = testLine;
    }
  }

  if (currentLine) {
    page.drawText(currentLine, { x, y: currentY, size: fontSize, font, color: rgb(0, 0, 0) });
    currentY -= lineHeight;
  }

  return currentY;
}

/**
 * Draws a horizontal line on the page.
 */
function drawHorizontalLine(
  page: PDFPage,
  x: number,
  y: number,
  width: number,
  thickness: number = 1
): void {
  page.drawLine({
    start: { x, y },
    end: { x: x + width, y },
    thickness,
    color: rgb(0, 0, 0),
  });
}

/**
 * Generates a formal letter-style denial PDF (SAMPLE HEALTH PLAN format).
 *
 * Layout: Traditional business letter with letterhead, date, recipient address,
 * salutation, body paragraphs, and signature block.
 */
export async function generateFormalLetterPdf(scenario: DenialLetterScenario): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([612, 792]); // US Letter size

  const helveticaBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const helvetica = await pdfDoc.embedFont(StandardFonts.Helvetica);

  const margin = 60;
  const pageWidth = 612 - 2 * margin;
  let y = 740;

  // --- Letterhead ---
  page.drawText(scenario.payerName, {
    x: margin,
    y,
    size: 16,
    font: helveticaBold,
    color: rgb(0, 0, 0.5),
  });
  y -= 18;
  page.drawText(scenario.payerAddress, { x: margin, y, size: 9, font: helvetica, color: rgb(0.3, 0.3, 0.3) });
  y -= 12;
  page.drawText(scenario.payerCity, { x: margin, y, size: 9, font: helvetica, color: rgb(0.3, 0.3, 0.3) });
  y -= 12;
  page.drawText(`Phone: ${scenario.payerPhone}`, { x: margin, y, size: 9, font: helvetica, color: rgb(0.3, 0.3, 0.3) });
  y -= 8;

  // Horizontal rule under letterhead
  drawHorizontalLine(page, margin, y, pageWidth, 1.5);
  y -= 30;

  // --- Date ---
  page.drawText(`Date: ${scenario.denialDate}`, { x: margin, y, size: 10, font: helvetica, color: rgb(0, 0, 0) });
  y -= 30;

  // --- Recipient ---
  page.drawText(scenario.patientName, { x: margin, y, size: 10, font: helveticaBold, color: rgb(0, 0, 0) });
  y -= 14;
  page.drawText(`Member ID: ${scenario.patientId}`, { x: margin, y, size: 10, font: helvetica, color: rgb(0, 0, 0) });
  y -= 30;

  // --- Subject line ---
  page.drawText('RE: NOTICE OF CLAIM DENIAL', { x: margin, y, size: 11, font: helveticaBold, color: rgb(0, 0, 0) });
  y -= 14;
  page.drawText(`Claim Number: ${scenario.claimNumber}`, { x: margin, y, size: 10, font: helvetica, color: rgb(0, 0, 0) });
  y -= 30;

  // --- Salutation ---
  page.drawText(`Dear ${scenario.patientName},`, { x: margin, y, size: 10, font: helvetica, color: rgb(0, 0, 0) });
  y -= 24;

  // --- Body paragraph 1 ---
  const bodyText1 =
    `This letter is to inform you that your claim (${scenario.claimNumber}) for services ` +
    `rendered on ${scenario.serviceDate} by ${scenario.providerName} has been denied. ` +
    `The total denied amount is ${scenario.deniedAmount}.`;
  y = drawWrappedText(page, bodyText1, margin, y, pageWidth, helvetica, 10, 14);
  y -= 10;

  // --- Denial details ---
  page.drawText('Denial Details:', { x: margin, y, size: 10, font: helveticaBold, color: rgb(0, 0, 0) });
  y -= 16;
  page.drawText(`  Procedure Code: ${scenario.procedureCode}`, { x: margin, y, size: 10, font: helvetica, color: rgb(0, 0, 0) });
  y -= 14;
  page.drawText(`  Diagnosis Code: ${scenario.diagnosisCode}`, { x: margin, y, size: 10, font: helvetica, color: rgb(0, 0, 0) });
  y -= 14;
  page.drawText(`  Denial Reason Code: ${scenario.denialReasonCode}`, { x: margin, y, size: 10, font: helvetica, color: rgb(0, 0, 0) });
  y -= 14;
  page.drawText(`  Amount Denied: ${scenario.deniedAmount}`, { x: margin, y, size: 10, font: helvetica, color: rgb(0, 0, 0) });
  y -= 20;

  // --- Denial reason explanation ---
  page.drawText('Reason for Denial:', { x: margin, y, size: 10, font: helveticaBold, color: rgb(0, 0, 0) });
  y -= 16;
  y = drawWrappedText(page, scenario.denialReasonText, margin, y, pageWidth, helvetica, 10, 14);
  y -= 20;

  // --- Appeal instructions ---
  page.drawText('Your Right to Appeal:', { x: margin, y, size: 10, font: helveticaBold, color: rgb(0, 0, 0) });
  y -= 16;
  y = drawWrappedText(page, scenario.appealInstructions, margin, y, pageWidth, helvetica, 10, 14);
  y -= 10;
  page.drawText(`Appeal Deadline: ${scenario.appealDeadline}`, { x: margin, y, size: 10, font: helveticaBold, color: rgb(0, 0, 0) });
  y -= 40;

  // --- Signature ---
  page.drawText('Sincerely,', { x: margin, y, size: 10, font: helvetica, color: rgb(0, 0, 0) });
  y -= 24;
  page.drawText('Claims Review Department', { x: margin, y, size: 10, font: helveticaBold, color: rgb(0, 0, 0) });
  y -= 14;
  page.drawText(scenario.payerName, { x: margin, y, size: 10, font: helvetica, color: rgb(0, 0, 0) });

  // --- Footer ---
  drawHorizontalLine(page, margin, 50, pageWidth, 0.5);
  page.drawText(
    'THIS IS A SYNTHETIC DOCUMENT FOR TESTING PURPOSES ONLY — NOT A REAL DENIAL LETTER',
    { x: margin, y: 38, size: 7, font: helvetica, color: rgb(0.5, 0.5, 0.5) }
  );

  return pdfDoc.save();
}

/**
 * Generates a tabular/form-style denial PDF (TEST INSURANCE CO format).
 *
 * Layout: Structured form with header, claim information table, denial details
 * in a grid format, and appeal section with checkboxes.
 */
export async function generateTabularFormPdf(scenario: DenialLetterScenario): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([612, 792]); // US Letter size

  const helveticaBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const helvetica = await pdfDoc.embedFont(StandardFonts.Helvetica);

  const margin = 50;
  const pageWidth = 612 - 2 * margin;
  let y = 750;

  // --- Header banner ---
  page.drawRectangle({
    x: margin,
    y: y - 5,
    width: pageWidth,
    height: 30,
    color: rgb(0.1, 0.1, 0.4),
  });
  page.drawText(scenario.payerName, {
    x: margin + 10,
    y: y + 3,
    size: 14,
    font: helveticaBold,
    color: rgb(1, 1, 1),
  });
  y -= 45;

  // --- Form title ---
  page.drawText('EXPLANATION OF BENEFITS — CLAIM DENIAL NOTICE', {
    x: margin,
    y,
    size: 12,
    font: helveticaBold,
    color: rgb(0, 0, 0),
  });
  y -= 8;
  drawHorizontalLine(page, margin, y, pageWidth, 2);
  y -= 25;

  // --- Member Information Section ---
  page.drawText('MEMBER INFORMATION', { x: margin, y, size: 9, font: helveticaBold, color: rgb(0.2, 0.2, 0.2) });
  y -= 5;
  drawHorizontalLine(page, margin, y, pageWidth, 0.5);
  y -= 16;

  // Two-column layout for member info
  const col1X = margin;
  const col2X = margin + pageWidth / 2;

  page.drawText('Member Name:', { x: col1X, y, size: 9, font: helveticaBold, color: rgb(0, 0, 0) });
  page.drawText(scenario.patientName, { x: col1X + 85, y, size: 9, font: helvetica, color: rgb(0, 0, 0) });
  page.drawText('Member ID:', { x: col2X, y, size: 9, font: helveticaBold, color: rgb(0, 0, 0) });
  page.drawText(scenario.patientId, { x: col2X + 70, y, size: 9, font: helvetica, color: rgb(0, 0, 0) });
  y -= 14;

  page.drawText('Provider:', { x: col1X, y, size: 9, font: helveticaBold, color: rgb(0, 0, 0) });
  page.drawText(scenario.providerName, { x: col1X + 85, y, size: 9, font: helvetica, color: rgb(0, 0, 0) });
  page.drawText('Provider NPI:', { x: col2X, y, size: 9, font: helveticaBold, color: rgb(0, 0, 0) });
  page.drawText(scenario.providerNpi, { x: col2X + 70, y, size: 9, font: helvetica, color: rgb(0, 0, 0) });
  y -= 30;

  // --- Claim Details Section ---
  page.drawText('CLAIM DETAILS', { x: margin, y, size: 9, font: helveticaBold, color: rgb(0.2, 0.2, 0.2) });
  y -= 5;
  drawHorizontalLine(page, margin, y, pageWidth, 0.5);
  y -= 18;

  // Table header
  const tableHeaders = ['Claim #', 'Service Date', 'Procedure', 'Diagnosis', 'Billed Amount', 'Status'];
  const colWidths = [100, 80, 70, 70, 80, 80];
  let tableX = margin;

  // Draw header row background
  page.drawRectangle({
    x: margin,
    y: y - 3,
    width: pageWidth,
    height: 16,
    color: rgb(0.9, 0.9, 0.9),
  });

  for (let i = 0; i < tableHeaders.length; i++) {
    page.drawText(tableHeaders[i], { x: tableX + 3, y, size: 8, font: helveticaBold, color: rgb(0, 0, 0) });
    tableX += colWidths[i];
  }
  y -= 18;

  // Draw data row
  tableX = margin;
  const rowData = [
    scenario.claimNumber,
    scenario.serviceDate,
    scenario.procedureCode,
    scenario.diagnosisCode,
    scenario.deniedAmount,
    'DENIED',
  ];

  for (let i = 0; i < rowData.length; i++) {
    const color = i === 5 ? rgb(0.7, 0, 0) : rgb(0, 0, 0);
    const font = i === 5 ? helveticaBold : helvetica;
    page.drawText(rowData[i], { x: tableX + 3, y, size: 8, font, color });
    tableX += colWidths[i];
  }
  y -= 5;
  drawHorizontalLine(page, margin, y, pageWidth, 0.5);
  y -= 30;

  // --- Denial Reason Section ---
  page.drawText('DENIAL INFORMATION', { x: margin, y, size: 9, font: helveticaBold, color: rgb(0.2, 0.2, 0.2) });
  y -= 5;
  drawHorizontalLine(page, margin, y, pageWidth, 0.5);
  y -= 18;

  page.drawText('Denial Reason Code:', { x: margin, y, size: 9, font: helveticaBold, color: rgb(0, 0, 0) });
  page.drawText(scenario.denialReasonCode, { x: margin + 120, y, size: 9, font: helvetica, color: rgb(0, 0, 0) });
  y -= 14;

  page.drawText('Denial Date:', { x: margin, y, size: 9, font: helveticaBold, color: rgb(0, 0, 0) });
  page.drawText(scenario.denialDate, { x: margin + 120, y, size: 9, font: helvetica, color: rgb(0, 0, 0) });
  y -= 14;

  page.drawText('Amount Denied:', { x: margin, y, size: 9, font: helveticaBold, color: rgb(0, 0, 0) });
  page.drawText(scenario.deniedAmount, { x: margin + 120, y, size: 9, font: helveticaBold, color: rgb(0.7, 0, 0) });
  y -= 20;

  page.drawText('Explanation:', { x: margin, y, size: 9, font: helveticaBold, color: rgb(0, 0, 0) });
  y -= 14;
  y = drawWrappedText(page, scenario.denialReasonText, margin, y, pageWidth, helvetica, 9, 13);
  y -= 30;

  // --- Appeal Section ---
  page.drawText('APPEAL RIGHTS AND INSTRUCTIONS', { x: margin, y, size: 9, font: helveticaBold, color: rgb(0.2, 0.2, 0.2) });
  y -= 5;
  drawHorizontalLine(page, margin, y, pageWidth, 0.5);
  y -= 18;

  page.drawText(`Appeal Deadline: ${scenario.appealDeadline}`, { x: margin, y, size: 9, font: helveticaBold, color: rgb(0, 0, 0) });
  y -= 18;

  y = drawWrappedText(page, scenario.appealInstructions, margin, y, pageWidth, helvetica, 9, 13);
  y -= 20;

  // Appeal checklist
  page.drawText('Required for Appeal Submission:', { x: margin, y, size: 9, font: helveticaBold, color: rgb(0, 0, 0) });
  y -= 16;

  const checklistItems = [
    'Written appeal letter stating reason for disagreement',
    'Copy of this denial notice',
    'Supporting clinical documentation',
    'Corrected claim form (if applicable)',
  ];

  for (const item of checklistItems) {
    // Draw a checkbox square using a rectangle (WinAnsi doesn't support ☐)
    page.drawRectangle({
      x: margin + 10,
      y: y - 2,
      width: 8,
      height: 8,
      borderColor: rgb(0, 0, 0),
      borderWidth: 0.75,
      color: rgb(1, 1, 1),
    });
    page.drawText(item, { x: margin + 24, y, size: 9, font: helvetica, color: rgb(0, 0, 0) });
    y -= 14;
  }

  // --- Footer ---
  y = 60;
  drawHorizontalLine(page, margin, y, pageWidth, 0.5);
  y -= 14;
  page.drawText(`${scenario.payerName}  |  ${scenario.payerAddress}  |  ${scenario.payerCity}  |  ${scenario.payerPhone}`, {
    x: margin,
    y,
    size: 7,
    font: helvetica,
    color: rgb(0.4, 0.4, 0.4),
  });
  y -= 12;
  page.drawText(
    'THIS IS A SYNTHETIC DOCUMENT FOR TESTING PURPOSES ONLY — NOT A REAL DENIAL LETTER',
    { x: margin, y, size: 7, font: helvetica, color: rgb(0.5, 0.5, 0.5) }
  );

  return pdfDoc.save();
}

/**
 * Generates all PDF denial letters and writes them to the output directory.
 */
export async function generateAllPdfLetters(outputDir: string): Promise<string[]> {
  // Ensure output directory exists
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  const generatedFiles: string[] = [];

  // Generate formal letter (medical necessity denial)
  const medicalNecessityScenario = createMedicalNecessityScenario();
  const formalPdfBytes = await generateFormalLetterPdf(medicalNecessityScenario);
  const formalPath = path.join(outputDir, 'denial-letter-medical-necessity.pdf');
  fs.writeFileSync(formalPath, formalPdfBytes);
  generatedFiles.push(formalPath);

  // Generate tabular form (coding error denial)
  const codingErrorScenario = createCodingErrorScenario();
  const tabularPdfBytes = await generateTabularFormPdf(codingErrorScenario);
  const tabularPath = path.join(outputDir, 'denial-letter-coding-error.pdf');
  fs.writeFileSync(tabularPath, tabularPdfBytes);
  generatedFiles.push(tabularPath);

  return generatedFiles;
}

/**
 * Main entry point when run directly.
 */
async function main(): Promise<void> {
  const outputDir = path.resolve(__dirname, '..', 'pdf');
  console.log(`Generating PDF denial letters to: ${outputDir}`);

  try {
    const files = await generateAllPdfLetters(outputDir);
    console.log(`Generated ${files.length} PDF denial letters:`);
    for (const file of files) {
      console.log(`  - ${path.basename(file)}`);
    }
  } catch (error) {
    // Retry once on PDF generation failure per error handling spec
    console.warn('PDF generation failed, retrying once...');
    try {
      const files = await generateAllPdfLetters(outputDir);
      console.log(`Generated ${files.length} PDF denial letters (on retry):`);
      for (const file of files) {
        console.log(`  - ${path.basename(file)}`);
      }
    } catch (retryError) {
      console.error('PDF generation failed after retry:', retryError);
      process.exit(1);
    }
  }
}

// Run if executed directly
if (require.main === module) {
  main().catch((err) => {
    console.error('Error generating PDF denial letters:', err);
    process.exit(1);
  });
}
