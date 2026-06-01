# Sample Data — Data Dictionary

Synthetic, non-PHI test data for the Revenue Cycle Denial Appeal Agent pipeline. This data exercises all pipeline stages (ingestion, classification, evidence retrieval, viability assessment, and appeal generation) without containing any real patient health information.

## Quick Start

```bash
# Generate all sample data files
npm run generate-sample-data

# Or run directly
npx ts-node sample-data/scripts/generate-sample-data.ts
```

## Denial Scenarios

| # | Scenario | CARC Code | Denial Type | Patient Name | Claim Amount |
|---|----------|-----------|-------------|--------------|--------------|
| 1 | Medical Necessity | CO-50 | Services not deemed medically necessary | TESTPATIENT SAMPLE ONE | $1,500.00 |
| 2 | Coding Error | CO-4 | Procedure code inconsistent with modifier/diagnosis | TESTPATIENT SAMPLE TWO | $3,200.00 |
| 3 | Timely Filing | CO-29 | Claim not filed within required timeframe | TESTPATIENT SAMPLE THREE | $2,800.00 |

## File Inventory

### EDI 835 — Health Care Claim Payment/Advice

| Filename | Purpose | Pipeline Stages | Expected Output | Denial Scenario |
|----------|---------|-----------------|-----------------|-----------------|
| `edi/835-medical-necessity.edi` | Remittance advice showing full denial for medical necessity | Ingestion → Classification → Evidence Retrieval → Viability → Appeal | Appeal letter citing clinical documentation supporting necessity | Medical Necessity (CO-50) |
| `edi/835-coding-error.edi` | Remittance advice showing denial for coding mismatch | Ingestion → Classification → Evidence Retrieval → Viability → Appeal | Appeal letter with corrected coding justification | Coding Error (CO-4) |
| `edi/835-timely-filing.edi` | Remittance advice showing denial for late submission | Ingestion → Classification → Evidence Retrieval → Viability → Appeal | Appeal letter with proof of timely filing or good cause exception | Timely Filing (CO-29) |

### EDI 277 — Claim Status Response

| Filename | Purpose | Pipeline Stages | Expected Output | Denial Scenario |
|----------|---------|-----------------|-----------------|-----------------|
| `edi/277-medical-necessity-denial.edi` | Claim status response confirming denial (A3/4 — Rejected/Denied) | Ingestion → Classification | Denial record with status category A3, status code 4 | Medical Necessity |
| `edi/277-coding-error-denial.edi` | Claim status response with missing info (A7/21 — Not Found/Missing) | Ingestion → Classification | Denial record with status category A7, status code 21 | Coding Error |

### FHIR R4 Resource Bundles

| Filename | Purpose | Pipeline Stages | Expected Output | Resources |
|----------|---------|-----------------|-----------------|-----------|
| `fhir/patients.json` | Patient demographics for all 3 denial scenarios | Evidence Retrieval (loaded to HealthLake) | Patient context for appeal letter personalization | 3 Patient resources |
| `fhir/encounters.json` | Clinical encounters corresponding to denied claims | Evidence Retrieval (loaded to HealthLake) | Encounter details supporting medical necessity | 3 Encounter resources |
| `fhir/procedures.json` | Procedures performed during denied encounters | Evidence Retrieval (loaded to HealthLake) | Procedure evidence for appeal justification | 3 Procedure resources |
| `fhir/conditions.json` | Diagnoses associated with denied claims | Evidence Retrieval (loaded to HealthLake) | Clinical conditions supporting treatment necessity | 3 Condition resources |
| `fhir/diagnostic-reports.json` | Lab/diagnostic results for scenarios 1 and 2 | Evidence Retrieval (loaded to HealthLake) | Diagnostic evidence strengthening appeal arguments | 2 DiagnosticReport resources |

### PDF Denial Letters

| Filename | Purpose | Pipeline Stages | Expected Output | Denial Scenario |
|----------|---------|-----------------|-----------------|-----------------|
| `pdf/denial-letter-medical-necessity.pdf` | Formal letter-style denial from SAMPLE HEALTH PLAN | Ingestion (Textract OCR) → Classification → Evidence Retrieval → Viability → Appeal | Parsed denial details, appeal letter addressing medical necessity | Medical Necessity (CO-50) |
| `pdf/denial-letter-coding-error.pdf` | Tabular/form-style denial from TEST INSURANCE CO | Ingestion (Textract OCR) → Classification → Evidence Retrieval → Viability → Appeal | Parsed denial details, appeal letter with corrected coding | Coding Error (CO-4) |

## Cross-Reference Map

All identifiers are consistent across file types to enable end-to-end pipeline testing:

```
Scenario 1 (Medical Necessity):
  Patient:   PAT-SAMPLE-001 → patients.json, encounters.json, procedures.json, conditions.json, diagnostic-reports.json
  Encounter: ENC-SAMPLE-001 → encounters.json, procedures.json, conditions.json, diagnostic-reports.json
  Claim:     CLM-2024-MN-001 → 277-medical-necessity-denial.edi, denial-letter-medical-necessity.pdf
  EDI 835:   835-medical-necessity.edi (CARC CO-50, RARC N115)

Scenario 2 (Coding Error):
  Patient:   PAT-SAMPLE-002 → patients.json, encounters.json, procedures.json, conditions.json, diagnostic-reports.json
  Encounter: ENC-SAMPLE-002 → encounters.json, procedures.json, conditions.json, diagnostic-reports.json
  Claim:     CLM-2024-CE-002 → 277-coding-error-denial.edi, denial-letter-coding-error.pdf
  EDI 835:   835-coding-error.edi (CARC CO-4, RARC N386)

Scenario 3 (Timely Filing):
  Patient:   PAT-SAMPLE-003 → patients.json, encounters.json, procedures.json, conditions.json
  Encounter: ENC-SAMPLE-003 → encounters.json, procedures.json, conditions.json
  EDI 835:   835-timely-filing.edi (CARC CO-29, RARC MA130)
```

## Synthetic Data Conventions

All sample data follows these rules to prevent confusion with real records:

- **Patient names**: Always use `TESTPATIENT` as given name and `SAMPLE ONE/TWO/THREE` as family name
- **Identifiers**: Use prefixed IDs (`PAT-SAMPLE-*`, `ENC-SAMPLE-*`, `CLM-2024-*`) — never real MRNs or SSNs
- **NPI numbers**: Start with `99` (obviously synthetic, real NPIs never start with 99)
- **Tax IDs**: Start with `00` (obviously synthetic)
- **Dates**: Fixed window of 2024-01-01 to 2024-06-30
- **Dollar amounts**: Round numbers ($1,500.00, $3,200.00, $2,800.00) to signal synthetic origin
- **Addresses**: Use placeholder values (123 Sample Street, Testville, ST 00000)
- **Phone numbers**: Use 555-000-0000 prefix (reserved for fictitious use)
- **PDF footers**: Include "THIS IS A SYNTHETIC DOCUMENT FOR TESTING PURPOSES ONLY" disclaimer

## Loading Sample Data

See `scripts/load-sample-data.sh` for the documented load procedure. Summary:

1. **FHIR resources → HealthLake** (load first — other pipeline stages reference these)
2. **EDI files → S3 ingestion bucket** (triggers ingestion pipeline)
3. **PDF files → S3 ingestion bucket** (triggers Textract OCR + ingestion)

## Regenerating Data

To regenerate all sample data from scratch:

```bash
npm run generate-sample-data
```

The orchestrator validates FHIR cross-referential integrity after generation and retries PDF generation once on failure. If generation fails, the error message identifies which generator failed and why.
