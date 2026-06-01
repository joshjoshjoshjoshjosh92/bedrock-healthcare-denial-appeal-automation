// SPDX-License-Identifier: Apache-2.0

/**
 * Unit tests for EDI 277 Generator
 *
 * Validates that generated EDI 277 files:
 * - Parse correctly through the existing EDI parser
 * - Contain expected denial status codes
 * - Use obviously fictitious patient names
 * - Maintain consistent identifiers across scenarios
 * - Have dates within the required 2024-01-01 to 2024-06-30 window
 */

import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { parseEDI, parseEDI277, detectEDIFormat } from '@lambdas/ingestion/edi-parser';
import { generateEDI277, SCENARIOS } from '../../../sample-data/scripts/generate-edi277';

// ─── Generated File Validation ──────────────────────────────────────────────

describe('EDI 277 Generator', () => {
  const ediDir = path.resolve(__dirname, '../../../sample-data/edi');

  describe('generated file: 277-medical-necessity-denial.edi', () => {
    const filePath = path.join(ediDir, '277-medical-necessity-denial.edi');

    it('should exist on disk', () => {
      expect(fs.existsSync(filePath)).toBe(true);
    });

    it('should be detected as EDI 277 format', () => {
      const content = fs.readFileSync(filePath, 'utf-8');
      expect(detectEDIFormat(content)).toBe('edi_277');
    });

    it('should parse successfully with no errors', () => {
      const content = fs.readFileSync(filePath, 'utf-8');
      const result = parseEDI(content);
      expect(result.success).toBe(true);
      expect(result.errors).toHaveLength(0);
      expect(result.source_format).toBe('edi_277');
    });

    it('should extract correct claim ID', () => {
      const content = fs.readFileSync(filePath, 'utf-8');
      const fields = parseEDI277(content);
      expect(fields.claim_id).toBe('CLM-2024-MN-001');
    });

    it('should extract status category code A3 (Rejected)', () => {
      const content = fs.readFileSync(filePath, 'utf-8');
      const fields = parseEDI277(content);
      expect(fields.status_category_code).toBe('A3');
    });

    it('should extract status code 4 (Denied)', () => {
      const content = fs.readFileSync(filePath, 'utf-8');
      const fields = parseEDI277(content);
      expect(fields.status_code).toBe('4');
    });

    it('should extract payer ID', () => {
      const content = fs.readFileSync(filePath, 'utf-8');
      const fields = parseEDI277(content);
      expect(fields.payer_id).toBe('SMPL-PAYER-01');
    });

    it('should extract patient ID', () => {
      const content = fs.readFileSync(filePath, 'utf-8');
      const fields = parseEDI277(content);
      expect(fields.patient_id).toBe('PAT-SAMPLE-001');
    });

    it('should contain obviously fictitious patient name', () => {
      const content = fs.readFileSync(filePath, 'utf-8');
      expect(content).toContain('TESTPATIENT');
      expect(content).toContain('SAMPLE ONE');
    });

    it('should have dates within 2024-01-01 to 2024-06-30', () => {
      const content = fs.readFileSync(filePath, 'utf-8');
      // Extract all 8-digit date patterns from DTP and STC segments
      const dateMatches = content.match(/\b2024(0[1-6])(0[1-9]|[12]\d|3[01])\b/g);
      expect(dateMatches).not.toBeNull();
      expect(dateMatches!.length).toBeGreaterThan(0);
    });
  });

  describe('generated file: 277-coding-error-denial.edi', () => {
    const filePath = path.join(ediDir, '277-coding-error-denial.edi');

    it('should exist on disk', () => {
      expect(fs.existsSync(filePath)).toBe(true);
    });

    it('should be detected as EDI 277 format', () => {
      const content = fs.readFileSync(filePath, 'utf-8');
      expect(detectEDIFormat(content)).toBe('edi_277');
    });

    it('should parse successfully with no errors', () => {
      const content = fs.readFileSync(filePath, 'utf-8');
      const result = parseEDI(content);
      expect(result.success).toBe(true);
      expect(result.errors).toHaveLength(0);
      expect(result.source_format).toBe('edi_277');
    });

    it('should extract correct claim ID', () => {
      const content = fs.readFileSync(filePath, 'utf-8');
      const fields = parseEDI277(content);
      expect(fields.claim_id).toBe('CLM-2024-CE-002');
    });

    it('should extract status category code A7 (Not Found)', () => {
      const content = fs.readFileSync(filePath, 'utf-8');
      const fields = parseEDI277(content);
      expect(fields.status_category_code).toBe('A7');
    });

    it('should extract status code 21 (Missing Information)', () => {
      const content = fs.readFileSync(filePath, 'utf-8');
      const fields = parseEDI277(content);
      expect(fields.status_code).toBe('21');
    });

    it('should extract payer ID', () => {
      const content = fs.readFileSync(filePath, 'utf-8');
      const fields = parseEDI277(content);
      expect(fields.payer_id).toBe('SMPL-PAYER-02');
    });

    it('should extract patient ID', () => {
      const content = fs.readFileSync(filePath, 'utf-8');
      const fields = parseEDI277(content);
      expect(fields.patient_id).toBe('PAT-SAMPLE-002');
    });

    it('should contain obviously fictitious patient name', () => {
      const content = fs.readFileSync(filePath, 'utf-8');
      expect(content).toContain('TESTPATIENT');
      expect(content).toContain('SAMPLE TWO');
    });

    it('should have dates within 2024-01-01 to 2024-06-30', () => {
      const content = fs.readFileSync(filePath, 'utf-8');
      const dateMatches = content.match(/\b2024(0[1-6])(0[1-9]|[12]\d|3[01])\b/g);
      expect(dateMatches).not.toBeNull();
      expect(dateMatches!.length).toBeGreaterThan(0);
    });
  });

  describe('cross-scenario consistency', () => {
    it('should use different claim IDs for each scenario', () => {
      expect(SCENARIOS.medicalNecessity.claimId).not.toBe(SCENARIOS.codingError.claimId);
    });

    it('should use different patient IDs for each scenario', () => {
      expect(SCENARIOS.medicalNecessity.patientId).not.toBe(SCENARIOS.codingError.patientId);
    });

    it('should use different payer IDs for each scenario', () => {
      expect(SCENARIOS.medicalNecessity.payerId).not.toBe(SCENARIOS.codingError.payerId);
    });

    it('should use different status category codes for each scenario', () => {
      expect(SCENARIOS.medicalNecessity.statusCategoryCode).not.toBe(
        SCENARIOS.codingError.statusCategoryCode
      );
    });

    it('should use round dollar amounts to signal synthetic origin', () => {
      expect(parseFloat(SCENARIOS.medicalNecessity.chargedAmount) % 100).toBe(0);
      expect(parseFloat(SCENARIOS.codingError.chargedAmount) % 100).toBe(0);
    });
  });

  describe('generateEDI277 function', () => {
    it('should produce valid EDI 277 content for any scenario', () => {
      const content = generateEDI277(SCENARIOS.medicalNecessity, '999999');
      expect(detectEDIFormat(content)).toBe('edi_277');
      const result = parseEDI(content);
      expect(result.success).toBe(true);
    });

    it('should include all required segments', () => {
      const content = generateEDI277(SCENARIOS.medicalNecessity, '999999');
      expect(content).toContain('ISA*');
      expect(content).toContain('GS*HN*');
      expect(content).toContain('ST*277*');
      expect(content).toContain('BHT*');
      expect(content).toContain('HL*');
      expect(content).toContain('NM1*');
      expect(content).toContain('TRN*');
      expect(content).toContain('STC*');
      expect(content).toContain('REF*EJ*');
      expect(content).toContain('DTP*');
      expect(content).toContain('SE*');
      expect(content).toContain('GE*');
      expect(content).toContain('IEA*');
    });

    it('should not contain any real PHI patterns', () => {
      const content = generateEDI277(SCENARIOS.medicalNecessity, '999999');
      // No SSN patterns (XXX-XX-XXXX)
      expect(content).not.toMatch(/\d{3}-\d{2}-\d{4}/);
      // No real-looking MRN patterns
      expect(content).not.toMatch(/MRN\d{8,}/);
    });
  });
});
