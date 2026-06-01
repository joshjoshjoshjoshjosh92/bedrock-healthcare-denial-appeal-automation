#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0

# ═══════════════════════════════════════════════════════════════════════════════
# Sample Data Loader — Revenue Cycle Denial Appeal Agent
# ═══════════════════════════════════════════════════════════════════════════════
#
# Loads synthetic sample data into the deployed solution's target services.
# This script documents the required load order and target services.
#
# LOAD ORDER (dependencies require this sequence):
#   1. FHIR resources → AWS HealthLake (must be loaded first)
#   2. EDI files → S3 ingestion bucket (triggers ingestion pipeline)
#   3. PDF files → S3 ingestion bucket (triggers Textract OCR + ingestion)
#
# FHIR resources must be loaded before EDI/PDF files because the evidence
# retrieval stage queries HealthLake for patient/encounter context. If FHIR
# data is not present, the pipeline will fail at the evidence retrieval stage.
#
# PREREQUISITES:
#   - AWS CLI v2 configured with appropriate credentials
#   - Deployed solution (CDK stacks in CREATE_COMPLETE status)
#   - Environment variables set (see below)
#
# ENVIRONMENT VARIABLES:
#   HEALTHLAKE_DATASTORE_ID  — HealthLake datastore ID for FHIR resources
#   HEALTHLAKE_ENDPOINT      — HealthLake FHIR endpoint URL
#   INGESTION_BUCKET         — S3 bucket name for EDI/PDF ingestion
#   AWS_REGION               — AWS region (default: us-east-1)
#
# USAGE:
#   export HEALTHLAKE_DATASTORE_ID="REPLACE_WITH_YOUR_DATASTORE_ID"
#   export HEALTHLAKE_ENDPOINT="REPLACE_WITH_YOUR_HEALTHLAKE_ENDPOINT"
#   export INGESTION_BUCKET="REPLACE_WITH_YOUR_INGESTION_BUCKET"
#   ./sample-data/scripts/load-sample-data.sh
#
# ═══════════════════════════════════════════════════════════════════════════════

set -euo pipefail

# ─── Configuration ────────────────────────────────────────────────────────────

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SAMPLE_DATA_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
AWS_REGION="${AWS_REGION:-us-east-1}"

# Validate required environment variables
: "${HEALTHLAKE_DATASTORE_ID:?Error: HEALTHLAKE_DATASTORE_ID environment variable is required}"
: "${HEALTHLAKE_ENDPOINT:?Error: HEALTHLAKE_ENDPOINT environment variable is required}"
: "${INGESTION_BUCKET:?Error: INGESTION_BUCKET environment variable is required}"

echo "═══════════════════════════════════════════════════════════════"
echo "  Sample Data Loader — Denial Appeal Pipeline"
echo "═══════════════════════════════════════════════════════════════"
echo "  HealthLake Datastore: ${HEALTHLAKE_DATASTORE_ID}"
echo "  HealthLake Endpoint:  ${HEALTHLAKE_ENDPOINT}"
echo "  Ingestion Bucket:     ${INGESTION_BUCKET}"
echo "  Region:               ${AWS_REGION}"
echo "  Sample Data Dir:      ${SAMPLE_DATA_DIR}"
echo ""

# ─── Step 1: Load FHIR Resources to HealthLake ───────────────────────────────
#
# HealthLake accepts FHIR R4 Bundle resources via its REST API.
# Resources must be loaded in dependency order:
#   1. Patients (no dependencies)
#   2. Encounters (references Patient)
#   3. Conditions (references Patient, Encounter)
#   4. Procedures (references Patient, Encounter)
#   5. DiagnosticReports (references Patient, Encounter)
#
# Each bundle is POSTed as a FHIR transaction bundle.
# ─────────────────────────────────────────────────────────────────────────────

echo "▶ [1/3] Loading FHIR resources to HealthLake..."
echo ""

FHIR_DIR="${SAMPLE_DATA_DIR}/fhir"
FHIR_FILES=(
  "patients.json"
  "encounters.json"
  "conditions.json"
  "procedures.json"
  "diagnostic-reports.json"
)

for fhir_file in "${FHIR_FILES[@]}"; do
  file_path="${FHIR_DIR}/${fhir_file}"

  if [[ ! -f "${file_path}" ]]; then
    echo "  ✗ Error: File not found: ${file_path}"
    echo "    Run 'npm run generate-sample-data' first."
    exit 1
  fi

  echo "  Loading ${fhir_file}..."

  # POST the bundle to HealthLake
  # HealthLake accepts FHIR R4 bundles at the datastore endpoint
  aws healthlake start-fhir-import-job \
    --datastore-id "${HEALTHLAKE_DATASTORE_ID}" \
    --input-data-config "S3Uri=s3://${INGESTION_BUCKET}/fhir-import/${fhir_file}" \
    --job-output-data-config "S3Configuration={S3Uri=s3://${INGESTION_BUCKET}/fhir-import-output/}" \
    --data-access-role-arn "REPLACE_WITH_YOUR_HEALTHLAKE_ROLE_ARN" \
    --region "${AWS_REGION}" \
    2>/dev/null || {
      # Fallback: Use direct FHIR REST API if import job is not available
      echo "    (Using direct FHIR REST API)"
      curl -s -X POST "${HEALTHLAKE_ENDPOINT}" \
        -H "Content-Type: application/fhir+json" \
        -d @"${file_path}" \
        --aws-sigv4 "aws:amz:${AWS_REGION}:healthlake" \
        > /dev/null
    }

  echo "  ✓ ${fhir_file} loaded"
done

echo ""
echo "  ✓ All FHIR resources loaded to HealthLake"
echo ""

# ─── Step 2: Upload EDI Files to S3 Ingestion Bucket ─────────────────────────
#
# EDI files are uploaded to the S3 ingestion bucket under the edi/ prefix.
# The ingestion pipeline's S3 event trigger will automatically process them.
#
# Target path: s3://{INGESTION_BUCKET}/incoming/edi/
# ─────────────────────────────────────────────────────────────────────────────

echo "▶ [2/3] Uploading EDI files to S3 ingestion bucket..."
echo ""

EDI_DIR="${SAMPLE_DATA_DIR}/edi"
EDI_PREFIX="incoming/edi"

for edi_file in "${EDI_DIR}"/*.edi; do
  if [[ ! -f "${edi_file}" ]]; then
    echo "  ✗ Error: No EDI files found in ${EDI_DIR}"
    echo "    Run 'npm run generate-sample-data' first."
    exit 1
  fi

  filename="$(basename "${edi_file}")"
  echo "  Uploading ${filename}..."

  aws s3 cp "${edi_file}" "s3://${INGESTION_BUCKET}/${EDI_PREFIX}/${filename}" \
    --region "${AWS_REGION}" \
    --content-type "application/edi-x12" \
    > /dev/null

  echo "  ✓ ${filename} → s3://${INGESTION_BUCKET}/${EDI_PREFIX}/${filename}"
done

echo ""
echo "  ✓ All EDI files uploaded"
echo ""

# ─── Step 3: Upload PDF Files to S3 Ingestion Bucket ─────────────────────────
#
# PDF denial letters are uploaded to the S3 ingestion bucket under the pdf/ prefix.
# The ingestion pipeline's S3 event trigger will invoke Textract for OCR
# before routing through the classification stage.
#
# Target path: s3://{INGESTION_BUCKET}/incoming/pdf/
# ─────────────────────────────────────────────────────────────────────────────

echo "▶ [3/3] Uploading PDF denial letters to S3 ingestion bucket..."
echo ""

PDF_DIR="${SAMPLE_DATA_DIR}/pdf"
PDF_PREFIX="incoming/pdf"

for pdf_file in "${PDF_DIR}"/*.pdf; do
  if [[ ! -f "${pdf_file}" ]]; then
    echo "  ✗ Error: No PDF files found in ${PDF_DIR}"
    echo "    Run 'npm run generate-sample-data' first."
    exit 1
  fi

  filename="$(basename "${pdf_file}")"
  echo "  Uploading ${filename}..."

  aws s3 cp "${pdf_file}" "s3://${INGESTION_BUCKET}/${PDF_PREFIX}/${filename}" \
    --region "${AWS_REGION}" \
    --content-type "application/pdf" \
    > /dev/null

  echo "  ✓ ${filename} → s3://${INGESTION_BUCKET}/${PDF_PREFIX}/${filename}"
done

echo ""
echo "  ✓ All PDF files uploaded"
echo ""

# ─── Summary ──────────────────────────────────────────────────────────────────

echo "═══════════════════════════════════════════════════════════════"
echo "  ✓ Sample data loading complete"
echo ""
echo "  Next steps:"
echo "    1. Monitor the Step Functions execution in the AWS Console"
echo "    2. Check CloudWatch logs for pipeline processing status"
echo "    3. Verify appeal letters are generated in the output bucket"
echo ""
echo "  Expected pipeline processing time: ~5-10 minutes per scenario"
echo "═══════════════════════════════════════════════════════════════"
