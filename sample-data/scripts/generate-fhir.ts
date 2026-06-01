// SPDX-License-Identifier: Apache-2.0

/**
 * FHIR R4 Resource Bundle Generator
 *
 * Generates synthetic FHIR R4 resources for the denial appeal pipeline:
 * - 3 Patient resources
 * - 3 Encounter resources
 * - 3 Procedure resources
 * - 3 Condition resources
 * - 2 DiagnosticReport resources
 *
 * All resources maintain cross-referential integrity (patient/encounter
 * references resolve within the bundle) and use identifiers consistent
 * with the EDI 835/277 denial scenarios.
 *
 * Output: sample-data/fhir/*.json
 *
 * Compatible with AWS HealthLake (FHIR R4).
 */

import * as fs from 'fs';
import * as path from 'path';

// ─── Shared Identifiers (consistent with EDI 835/277 scenarios) ─────────────

/**
 * Patient identifiers matching EDI 277 scenarios for cross-reference.
 */
export const PATIENT_IDS = {
  patient1: 'PAT-SAMPLE-001',
  patient2: 'PAT-SAMPLE-002',
  patient3: 'PAT-SAMPLE-003',
} as const;

/**
 * Encounter identifiers linked to each patient's denial scenario.
 */
export const ENCOUNTER_IDS = {
  encounter1: 'ENC-SAMPLE-001',
  encounter2: 'ENC-SAMPLE-002',
  encounter3: 'ENC-SAMPLE-003',
} as const;

/**
 * Procedure identifiers for each denial scenario.
 */
export const PROCEDURE_IDS = {
  procedure1: 'PROC-SAMPLE-001',
  procedure2: 'PROC-SAMPLE-002',
  procedure3: 'PROC-SAMPLE-003',
} as const;

/**
 * Condition identifiers for each denial scenario.
 */
export const CONDITION_IDS = {
  condition1: 'COND-SAMPLE-001',
  condition2: 'COND-SAMPLE-002',
  condition3: 'COND-SAMPLE-003',
} as const;

/**
 * DiagnosticReport identifiers (2 reports for scenarios 1 and 2).
 */
export const DIAGNOSTIC_REPORT_IDS = {
  report1: 'DIAG-SAMPLE-001',
  report2: 'DIAG-SAMPLE-002',
} as const;

// ─── Scenario Configuration ─────────────────────────────────────────────────

interface DenialScenario {
  patientId: string;
  encounterId: string;
  procedureId: string;
  conditionId: string;
  patientFamily: string;
  patientGiven: string;
  gender: 'male' | 'female';
  birthDate: string;
  serviceDate: string;
  procedureCode: string;
  procedureDisplay: string;
  diagnosisCode: string;
  diagnosisDisplay: string;
  denialType: string;
}

const SCENARIOS: DenialScenario[] = [
  {
    patientId: PATIENT_IDS.patient1,
    encounterId: ENCOUNTER_IDS.encounter1,
    procedureId: PROCEDURE_IDS.procedure1,
    conditionId: CONDITION_IDS.condition1,
    patientFamily: 'SAMPLE ONE',
    patientGiven: 'TESTPATIENT',
    gender: 'male',
    birthDate: '1985-03-15',
    serviceDate: '2024-01-15',
    procedureCode: '99213',
    procedureDisplay: 'Office or other outpatient visit, established patient, low complexity',
    diagnosisCode: 'M54.5',
    diagnosisDisplay: 'Low back pain',
    denialType: 'medical-necessity',
  },
  {
    patientId: PATIENT_IDS.patient2,
    encounterId: ENCOUNTER_IDS.encounter2,
    procedureId: PROCEDURE_IDS.procedure2,
    conditionId: CONDITION_IDS.condition2,
    patientFamily: 'SAMPLE TWO',
    patientGiven: 'TESTPATIENT',
    gender: 'female',
    birthDate: '1972-07-22',
    serviceDate: '2024-02-20',
    procedureCode: '99214',
    procedureDisplay: 'Office or other outpatient visit, established patient, moderate complexity',
    diagnosisCode: 'J06.9',
    diagnosisDisplay: 'Acute upper respiratory infection, unspecified',
    denialType: 'coding-error',
  },
  {
    patientId: PATIENT_IDS.patient3,
    encounterId: ENCOUNTER_IDS.encounter3,
    procedureId: PROCEDURE_IDS.procedure3,
    conditionId: CONDITION_IDS.condition3,
    patientFamily: 'SAMPLE THREE',
    patientGiven: 'TESTPATIENT',
    gender: 'male',
    birthDate: '1990-11-08',
    serviceDate: '2024-03-10',
    procedureCode: '99215',
    procedureDisplay: 'Office or other outpatient visit, established patient, high complexity',
    diagnosisCode: 'K21.0',
    diagnosisDisplay: 'Gastro-esophageal reflux disease with esophagitis',
    denialType: 'timely-filing',
  },
];

// ─── FHIR Resource Generators ───────────────────────────────────────────────

/**
 * Generates a FHIR R4 Patient resource.
 */
export function generatePatient(scenario: DenialScenario): object {
  return {
    resourceType: 'Patient',
    id: scenario.patientId,
    meta: {
      profile: ['http://hl7.org/fhir/us/core/StructureDefinition/us-core-patient'],
    },
    identifier: [
      {
        use: 'usual',
        type: {
          coding: [
            {
              system: 'http://terminology.hl7.org/CodeSystem/v2-0203',
              code: 'MR',
              display: 'Medical Record Number',
            },
          ],
        },
        system: 'http://sample-hospital.example.org/mrn',
        value: scenario.patientId,
      },
    ],
    active: true,
    name: [
      {
        use: 'official',
        family: scenario.patientFamily,
        given: [scenario.patientGiven],
      },
    ],
    gender: scenario.gender,
    birthDate: scenario.birthDate,
    address: [
      {
        use: 'home',
        line: ['123 Sample Street'],
        city: 'Testville',
        state: 'TS',
        postalCode: '00000',
        country: 'US',
      },
    ],
    telecom: [
      {
        system: 'phone',
        value: '555-000-0000',
        use: 'home',
      },
    ],
  };
}

/**
 * Generates a FHIR R4 Encounter resource linked to a patient.
 */
export function generateEncounter(scenario: DenialScenario): object {
  return {
    resourceType: 'Encounter',
    id: scenario.encounterId,
    meta: {
      profile: ['http://hl7.org/fhir/us/core/StructureDefinition/us-core-encounter'],
    },
    identifier: [
      {
        use: 'official',
        system: 'http://sample-hospital.example.org/encounter',
        value: scenario.encounterId,
      },
    ],
    status: 'finished',
    class: {
      system: 'http://terminology.hl7.org/CodeSystem/v3-ActCode',
      code: 'AMB',
      display: 'ambulatory',
    },
    type: [
      {
        coding: [
          {
            system: 'http://www.ama-assn.org/go/cpt',
            code: scenario.procedureCode,
            display: scenario.procedureDisplay,
          },
        ],
        text: scenario.procedureDisplay,
      },
    ],
    subject: {
      reference: `Patient/${scenario.patientId}`,
      display: `${scenario.patientGiven} ${scenario.patientFamily}`,
    },
    period: {
      start: `${scenario.serviceDate}T09:00:00Z`,
      end: `${scenario.serviceDate}T09:30:00Z`,
    },
    reasonCode: [
      {
        coding: [
          {
            system: 'http://hl7.org/fhir/sid/icd-10-cm',
            code: scenario.diagnosisCode,
            display: scenario.diagnosisDisplay,
          },
        ],
        text: scenario.diagnosisDisplay,
      },
    ],
    serviceProvider: {
      reference: 'Organization/SAMPLE-ORG-001',
      display: 'Sample Medical Group',
    },
  };
}

/**
 * Generates a FHIR R4 Procedure resource linked to a patient and encounter.
 */
export function generateProcedure(scenario: DenialScenario): object {
  return {
    resourceType: 'Procedure',
    id: scenario.procedureId,
    meta: {
      profile: ['http://hl7.org/fhir/us/core/StructureDefinition/us-core-procedure'],
    },
    identifier: [
      {
        use: 'official',
        system: 'http://sample-hospital.example.org/procedure',
        value: scenario.procedureId,
      },
    ],
    status: 'completed',
    code: {
      coding: [
        {
          system: 'http://www.ama-assn.org/go/cpt',
          code: scenario.procedureCode,
          display: scenario.procedureDisplay,
        },
      ],
      text: scenario.procedureDisplay,
    },
    subject: {
      reference: `Patient/${scenario.patientId}`,
      display: `${scenario.patientGiven} ${scenario.patientFamily}`,
    },
    encounter: {
      reference: `Encounter/${scenario.encounterId}`,
    },
    performedDateTime: `${scenario.serviceDate}T09:15:00Z`,
    reasonCode: [
      {
        coding: [
          {
            system: 'http://hl7.org/fhir/sid/icd-10-cm',
            code: scenario.diagnosisCode,
            display: scenario.diagnosisDisplay,
          },
        ],
        text: scenario.diagnosisDisplay,
      },
    ],
    performer: [
      {
        actor: {
          reference: 'Practitioner/SAMPLE-PRACT-001',
          display: 'Dr. Sample Provider',
        },
      },
    ],
  };
}

/**
 * Generates a FHIR R4 Condition resource linked to a patient and encounter.
 */
export function generateCondition(scenario: DenialScenario): object {
  return {
    resourceType: 'Condition',
    id: scenario.conditionId,
    meta: {
      profile: ['http://hl7.org/fhir/us/core/StructureDefinition/us-core-condition'],
    },
    identifier: [
      {
        use: 'official',
        system: 'http://sample-hospital.example.org/condition',
        value: scenario.conditionId,
      },
    ],
    clinicalStatus: {
      coding: [
        {
          system: 'http://terminology.hl7.org/CodeSystem/condition-clinical',
          code: 'active',
          display: 'Active',
        },
      ],
    },
    verificationStatus: {
      coding: [
        {
          system: 'http://terminology.hl7.org/CodeSystem/condition-ver-status',
          code: 'confirmed',
          display: 'Confirmed',
        },
      ],
    },
    category: [
      {
        coding: [
          {
            system: 'http://terminology.hl7.org/CodeSystem/condition-category',
            code: 'encounter-diagnosis',
            display: 'Encounter Diagnosis',
          },
        ],
      },
    ],
    code: {
      coding: [
        {
          system: 'http://hl7.org/fhir/sid/icd-10-cm',
          code: scenario.diagnosisCode,
          display: scenario.diagnosisDisplay,
        },
      ],
      text: scenario.diagnosisDisplay,
    },
    subject: {
      reference: `Patient/${scenario.patientId}`,
      display: `${scenario.patientGiven} ${scenario.patientFamily}`,
    },
    encounter: {
      reference: `Encounter/${scenario.encounterId}`,
    },
    onsetDateTime: `${scenario.serviceDate}T09:00:00Z`,
    recordedDate: scenario.serviceDate,
  };
}

/**
 * Generates a FHIR R4 DiagnosticReport resource linked to a patient and encounter.
 * Only generated for scenarios 1 and 2 (medical-necessity and coding-error).
 */
export function generateDiagnosticReport(
  scenario: DenialScenario,
  reportId: string
): object {
  return {
    resourceType: 'DiagnosticReport',
    id: reportId,
    meta: {
      profile: ['http://hl7.org/fhir/us/core/StructureDefinition/us-core-diagnosticreport-note'],
    },
    identifier: [
      {
        use: 'official',
        system: 'http://sample-hospital.example.org/diagnostic-report',
        value: reportId,
      },
    ],
    status: 'final',
    category: [
      {
        coding: [
          {
            system: 'http://terminology.hl7.org/CodeSystem/v2-0074',
            code: 'LAB',
            display: 'Laboratory',
          },
        ],
      },
    ],
    code: {
      coding: [
        {
          system: 'http://loinc.org',
          code: scenario.denialType === 'medical-necessity' ? '58410-2' : '11502-2',
          display:
            scenario.denialType === 'medical-necessity'
              ? 'Complete blood count (CBC) panel'
              : 'Laboratory report',
        },
      ],
      text:
        scenario.denialType === 'medical-necessity'
          ? 'Complete blood count (CBC) panel'
          : 'Laboratory report',
    },
    subject: {
      reference: `Patient/${scenario.patientId}`,
      display: `${scenario.patientGiven} ${scenario.patientFamily}`,
    },
    encounter: {
      reference: `Encounter/${scenario.encounterId}`,
    },
    effectiveDateTime: `${scenario.serviceDate}T09:00:00Z`,
    issued: `${scenario.serviceDate}T10:30:00Z`,
    performer: [
      {
        reference: 'Practitioner/SAMPLE-PRACT-001',
        display: 'Dr. Sample Provider',
      },
    ],
    conclusion:
      scenario.denialType === 'medical-necessity'
        ? 'Results within normal limits. Clinical correlation recommended for low back pain evaluation.'
        : 'Respiratory panel negative. Supportive care recommended.',
  };
}

// ─── Bundle Generators ──────────────────────────────────────────────────────

/**
 * Generates a FHIR Bundle (type: collection) containing all Patient resources.
 */
export function generatePatientBundle(): object {
  return {
    resourceType: 'Bundle',
    type: 'collection',
    entry: SCENARIOS.map((scenario) => ({
      fullUrl: `urn:uuid:${scenario.patientId}`,
      resource: generatePatient(scenario),
    })),
  };
}

/**
 * Generates a FHIR Bundle (type: collection) containing all Encounter resources.
 */
export function generateEncounterBundle(): object {
  return {
    resourceType: 'Bundle',
    type: 'collection',
    entry: SCENARIOS.map((scenario) => ({
      fullUrl: `urn:uuid:${scenario.encounterId}`,
      resource: generateEncounter(scenario),
    })),
  };
}

/**
 * Generates a FHIR Bundle (type: collection) containing all Procedure resources.
 */
export function generateProcedureBundle(): object {
  return {
    resourceType: 'Bundle',
    type: 'collection',
    entry: SCENARIOS.map((scenario) => ({
      fullUrl: `urn:uuid:${scenario.procedureId}`,
      resource: generateProcedure(scenario),
    })),
  };
}

/**
 * Generates a FHIR Bundle (type: collection) containing all Condition resources.
 */
export function generateConditionBundle(): object {
  return {
    resourceType: 'Bundle',
    type: 'collection',
    entry: SCENARIOS.map((scenario) => ({
      fullUrl: `urn:uuid:${scenario.conditionId}`,
      resource: generateCondition(scenario),
    })),
  };
}

/**
 * Generates a FHIR Bundle (type: collection) containing DiagnosticReport resources.
 * Only 2 reports are generated (for medical-necessity and coding-error scenarios).
 */
export function generateDiagnosticReportBundle(): object {
  const reportScenarios = [
    { scenario: SCENARIOS[0], reportId: DIAGNOSTIC_REPORT_IDS.report1 },
    { scenario: SCENARIOS[1], reportId: DIAGNOSTIC_REPORT_IDS.report2 },
  ];

  return {
    resourceType: 'Bundle',
    type: 'collection',
    entry: reportScenarios.map(({ scenario, reportId }) => ({
      fullUrl: `urn:uuid:${reportId}`,
      resource: generateDiagnosticReport(scenario, reportId),
    })),
  };
}

// ─── File Output ────────────────────────────────────────────────────────────

/**
 * Generates all FHIR resource files and writes them to the output directory.
 *
 * Output files:
 * - patients.json: Bundle of 3 Patient resources
 * - encounters.json: Bundle of 3 Encounter resources
 * - procedures.json: Bundle of 3 Procedure resources
 * - conditions.json: Bundle of 3 Condition resources
 * - diagnostic-reports.json: Bundle of 2 DiagnosticReport resources
 */
export function generateAllFhirFiles(outputDir: string): string[] {
  // Ensure output directory exists
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  const bundles: Array<{ filename: string; bundle: object }> = [
    { filename: 'patients.json', bundle: generatePatientBundle() },
    { filename: 'encounters.json', bundle: generateEncounterBundle() },
    { filename: 'procedures.json', bundle: generateProcedureBundle() },
    { filename: 'conditions.json', bundle: generateConditionBundle() },
    { filename: 'diagnostic-reports.json', bundle: generateDiagnosticReportBundle() },
  ];

  const generatedFiles: string[] = [];

  for (const { filename, bundle } of bundles) {
    const filePath = path.join(outputDir, filename);
    fs.writeFileSync(filePath, JSON.stringify(bundle, null, 2), 'utf-8');
    generatedFiles.push(filePath);
  }

  return generatedFiles;
}

// ─── CLI Entry Point ────────────────────────────────────────────────────────

if (require.main === module) {
  const outputDir = path.resolve(__dirname, '..', 'fhir');
  console.log(`Generating FHIR R4 resource bundles to: ${outputDir}`);

  const files = generateAllFhirFiles(outputDir);

  console.log(`\nGenerated ${files.length} FHIR resource files:`);
  for (const file of files) {
    console.log(`  - ${path.basename(file)}`);
  }
  console.log('\nAll resources use cross-referential Patient/Encounter IDs.');
  console.log('Compatible with AWS HealthLake (FHIR R4).');
}
