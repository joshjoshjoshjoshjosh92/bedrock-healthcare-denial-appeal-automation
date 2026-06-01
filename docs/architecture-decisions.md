<!-- SPDX-License-Identifier: Apache-2.0 -->

# Architecture Decisions

## Table of Contents

- [Component Overview](#component-overview)
- [Design Decisions](#design-decisions)
  - [1. Single-Table DynamoDB Design](#1-single-table-dynamodb-design)
  - [2. Step Functions Orchestration](#2-step-functions-orchestration)
  - [3. Bedrock Claude Model Selection](#3-bedrock-claude-model-selection)
  - [4. HealthLake for FHIR Data](#4-healthlake-for-fhir-data)
  - [5. Property-Based Testing with fast-check](#5-property-based-testing-with-fast-check)
  - [6. Multi-Tenancy Isolation Model](#6-multi-tenancy-isolation-model)
- [Customer Qualification](#customer-qualification)

---

## Component Overview

The Revenue Cycle Denial Appeal Agent consists of seven core components, each implemented as an independent service within a Step Functions orchestration pipeline.

| Component | Responsibility | AWS Services | Integration Points |
|-----------|---------------|--------------|-------------------|
| **Denial_Ingestion_Service** | Receives and parses denial notifications from EDI 835/277 transactions and PDF denial letters. Normalizes raw input into a structured `Denial_Record`. | S3, Lambda, Amazon Textract, EventBridge | Upstream: S3 upload trigger via EventBridge. Downstream: emits `Denial_Record` (JSON) to Denial_Classifier. |
| **Denial_Classifier** | Classifies denial reason codes (CARC/RARC) and determines denial category (medical necessity, coding error, timely filing, authorization). Enriches the record with payer-specific context. | Lambda, Amazon Bedrock (Claude), DynamoDB | Upstream: receives `Denial_Record` from Ingestion. Downstream: emits `Classified_Denial` with category, confidence score, and mapped codes to Evidence_Retrieval_Service. |
| **Evidence_Retrieval_Service** | Retrieves clinical evidence from the patient's medical record to support the appeal. Queries FHIR resources and extracts relevant encounters, procedures, conditions, and diagnostic reports. | Lambda, Amazon HealthLake, Amazon Comprehend Medical | Upstream: receives `Classified_Denial` with patient/encounter identifiers. Downstream: emits `Evidence_Package` (structured clinical references) to Viability_Assessor. |
| **Viability_Assessor** | Scores the likelihood of a successful appeal based on denial category, available evidence strength, payer historical outcomes, and regulatory context. Recommends pursue or do-not-pursue. | Lambda, DynamoDB, Amazon Bedrock (Claude) | Upstream: receives `Evidence_Package` and `Classified_Denial`. Downstream: emits `Viability_Assessment` (score, recommendation, reasoning) to Appeal_Generator. |
| **Appeal_Generator** | Generates a structured appeal letter using clinical evidence, regulatory references, and payer-specific templates. Applies Bedrock Guardrails to ensure factual grounding and compliance. | Lambda, Amazon Bedrock (Claude), Bedrock Guardrails, S3 | Upstream: receives `Viability_Assessment` and `Evidence_Package`. Downstream: emits `Appeal_Letter` (PDF/text) stored in S3, metadata to Outcome_Tracker. |
| **Outcome_Tracker** | Records appeal submission status, tracks payer responses, and feeds outcome data back into viability scoring for continuous improvement. Detects statistical shifts in approval rates. | Lambda, DynamoDB, EventBridge, CloudWatch | Upstream: receives appeal submission confirmations and payer response webhooks. Downstream: updates `Appeal_Outcome` records, emits metrics to CloudWatch, triggers re-scoring alerts. |
| **Orchestration_Pipeline** | Coordinates the end-to-end workflow from ingestion through outcome tracking. Manages state transitions, retry logic, error handling, and parallel execution paths. | AWS Step Functions, EventBridge, CloudWatch | Upstream: triggered by S3 upload events via EventBridge. Downstream: invokes each component Lambda in sequence with state passing, emits execution metrics. |

### Data Formats Exchanged

```
Raw Document (EDI/PDF)
    → Denial_Record (JSON: claim_id, patient_id, payer_id, denial_codes, amounts)
        → Classified_Denial (JSON: + category, confidence, mapped_codes, payer_context)
            → Evidence_Package (JSON: + clinical_references[], encounter_summaries[])
                → Viability_Assessment (JSON: + score, recommendation, reasoning)
                    → Appeal_Letter (PDF + metadata JSON: letter_id, version, template_used)
                        → Appeal_Outcome (JSON: submission_status, payer_response, outcome_type)
```

---

## Design Decisions

### 1. Single-Table DynamoDB Design

**Decision**: Use a single DynamoDB table with composite keys (`PK: TENANT#<id>`, `SK: ENTITY#<claim_id>`) and Global Secondary Indexes for all data access patterns.

**Rationale**:
- All access patterns in the denial appeal workflow are known at design time and follow a tenant-scoped, claim-centric pattern
- Single-table design reduces the number of AWS resources to manage, monitor, and pay for
- Composite sort keys enable efficient range queries (e.g., all entities for a claim, all claims for a tenant within a date range)
- GSIs support cross-cutting queries (outcome analytics by payer, workflow monitoring by status) without table scans
- Provisioned capacity and auto-scaling are simpler to configure for one table vs. six separate tables

**Alternative Considered: Multi-Table Design** (one table per entity type)
- Pros: Simpler mental model per table, independent scaling per entity, easier IAM scoping per table
- Cons: More CloudFormation resources, cross-table transactions required for consistency, higher operational overhead (6 tables × alarms, backups, capacity planning), more complex deployment and teardown
- Rejected because: The access patterns are well-defined and tenant-scoped, making single-table design more efficient. The operational simplicity of one table with GSIs outweighs the conceptual simplicity of separate tables.

**Configuration**:
- Table name: `DenialAppeals`
- Billing mode: PAY_PER_REQUEST (on-demand) for unpredictable workloads during initial deployment; switch to provisioned with auto-scaling at steady state
- Point-in-time recovery: enabled
- Encryption: per-tenant KMS keys via DynamoDB encryption at rest

---

### 2. Step Functions Orchestration

**Decision**: Use AWS Step Functions (Standard Workflows) to orchestrate the five-stage denial appeal pipeline.

**Rationale**:
- Visual workflow representation in the Step Functions console provides immediate observability into pipeline state, making debugging straightforward for operations teams
- Built-in retry with exponential backoff (configured at 3 retries, 1s/2s/4s intervals) eliminates custom retry logic in application code
- Native error handling with Catch states enables graceful degradation — failed claims are quarantined with full state preserved for manual review
- Execution history provides an audit trail of every state transition, satisfying healthcare compliance requirements
- State passing between steps eliminates the need for intermediate storage or message queues between pipeline stages
- Standard Workflows support executions up to one year, accommodating long-running appeal processes that await payer responses

**Alternative Considered: EventBridge Pipes with Lambda orchestration**
- Pros: Lower per-execution cost for high-volume simple event routing, fully event-driven with no central orchestrator, easier to add new consumers without modifying the pipeline
- Cons: No visual workflow representation, retry logic must be implemented in each Lambda, no built-in state management between steps, debugging requires correlating events across multiple services, no native "wait for callback" pattern for payer responses
- Rejected because: The denial appeal pipeline requires stateful orchestration with complex error handling, human review gates, and long-running waits for payer responses. Step Functions' built-in state management and visual debugging justify the higher per-execution cost.

**Configuration**:
- Workflow type: Standard (not Express) — executions can last days/weeks awaiting payer response
- Timeout per step: 120 seconds
- Retry: 3 attempts with exponential backoff (IntervalSeconds: 1, BackoffRate: 2, MaxAttempts: 3)
- CloudWatch metrics: execution count, success/failure rate, latency percentiles (p50, p90, p99)

---

### 3. Bedrock Claude Model Selection

**Decision**: Use Amazon Bedrock with Anthropic Claude (Claude 3 Sonnet) for denial classification, viability assessment, and appeal letter generation.

**Rationale**:
- Fully managed service with no model training, fine-tuning, or infrastructure management required
- Claude demonstrates strong performance on medical document understanding and structured reasoning tasks without domain-specific training data
- Bedrock Guardrails provide built-in content filtering, PII masking, denied topic enforcement, and contextual grounding checks — critical for healthcare compliance
- No data leaves the customer's AWS account (Bedrock processes within the same region)
- Model versioning and A/B testing are supported natively, enabling controlled rollout of model updates
- Pay-per-token pricing aligns costs with actual claim volume rather than fixed infrastructure

**Alternative Considered: SageMaker with custom-trained model**
- Pros: Full control over model architecture and training data, potentially higher accuracy on domain-specific tasks after fine-tuning, no per-token costs at scale (fixed endpoint pricing)
- Cons: Requires labeled training data (thousands of denial/appeal pairs), 4-8 weeks of model development and validation, ongoing model retraining as payer policies change, infrastructure management (endpoints, auto-scaling, model artifacts), no built-in guardrails (must implement separately), higher fixed cost regardless of volume
- Rejected because: The solution targets customers who need rapid deployment (4-6 weeks total) without providing training data. Claude's zero-shot capabilities on medical documents eliminate the cold-start problem. Bedrock Guardrails provide compliance controls that would require significant custom development on SageMaker.

**Configuration**:
- Model: `anthropic.claude-3-sonnet-20240229-v1:0`
- Max tokens: 4096 (appeal letters), 1024 (classification/viability)
- Temperature: 0.1 (low creativity, high consistency for medical documents)
- Guardrail: content filters (HIGH threshold), denied topics (financial/legal/treatment advice), PII masking, contextual grounding (0.7 grounding, 0.6 relevance)

---

### 4. HealthLake for FHIR Data

**Decision**: Use Amazon HealthLake as the FHIR R4 data store for clinical evidence retrieval.

**Rationale**:
- Managed FHIR R4-compliant data store with no server provisioning, patching, or capacity planning
- Built-in access controls integrate with IAM and support fine-grained authorization at the resource level
- Native FHIR search API supports complex clinical queries (patient encounters by date range, conditions by code, procedures by encounter)
- Automatic data indexing eliminates the need to design and maintain custom search indexes
- HIPAA-eligible service with encryption at rest and in transit, BAA-covered
- Integrated with Amazon Comprehend Medical for NLP enrichment of unstructured clinical notes

**Alternative Considered: Custom FHIR server on ECS (HAPI FHIR)**
- Pros: Full control over FHIR server configuration and extensions, no HealthLake regional availability constraints, open-source with active community, supports FHIR R4 and R5, lower per-query cost at very high volumes
- Cons: Operational burden (ECS cluster management, database provisioning, patching, scaling), must implement access controls and audit logging separately, requires RDS or DocumentDB backend (additional cost and management), 2-3 weeks additional implementation time for production-grade deployment, must handle HIPAA compliance controls manually
- Rejected because: The operational overhead of running a custom FHIR server contradicts the solution's design principle of minimizing customer ops burden. HealthLake provides FHIR compliance, access controls, and HIPAA eligibility out of the box. The regional availability limitation is acceptable given the target customer profile (US-based healthcare providers in regions where HealthLake is available).

**Configuration**:
- Data store type: FHIR R4
- Encryption: Customer-managed KMS key (per-tenant)
- Preload: US Core FHIR profiles
- Access: IAM-based with resource-level policies scoped to tenant

---

### 5. Property-Based Testing with fast-check

**Decision**: Use property-based testing (fast-check library) alongside traditional example-based unit tests for validation tooling, sample data generation, and pipeline logic.

**Rationale**:
- Property-based tests generate hundreds of random inputs per test run, discovering edge cases that hand-written examples miss (e.g., Unicode in patient names, boundary values in dollar amounts, malformed EDI segments)
- Invariant verification ensures universal properties hold across all inputs — critical for security-sensitive validation (no PHI leakage, no credential exposure)
- Shrinking automatically reduces failing inputs to minimal reproducible examples, accelerating debugging
- Complements example-based tests: properties verify "what should always be true" while examples verify "what should happen in this specific case"
- fast-check integrates natively with Vitest (the project's test runner) with no additional configuration
- Particularly valuable for the validation script (must detect ALL sensitive patterns) and sample data generator (must NEVER produce real PHI)

**Alternative Considered: Example-based testing only (Vitest without fast-check)**
- Pros: Simpler test code, faster execution (no random generation), deterministic by default, easier for developers unfamiliar with property-based testing to maintain
- Cons: Limited to cases the developer thinks to write, cannot exhaustively cover input spaces, misses edge cases in pattern matching (e.g., account IDs adjacent to other numbers, credentials split across lines), provides false confidence in validation completeness
- Rejected because: The validation script and sample data generator have correctness requirements that span infinite input spaces ("no sensitive pattern goes undetected", "no generated data contains real PHI"). Property-based testing is the only practical approach to gain confidence in these universal properties without exhaustive enumeration.

**Configuration**:
- Library: `fast-check` (version 3.22.0)
- Test runner: Vitest
- Minimum iterations: 100 per property test
- Seed: configurable for reproducibility (`fc.configureGlobal({ seed: ... })`)
- Properties tested: pattern detection, violation report accuracy, license header detection, dependency version validation, FHIR referential integrity, PHI-free invariant, release packager preconditions

---

### 6. Multi-Tenancy Isolation Model

**Decision**: Implement multi-tenancy using partition key prefixes (DynamoDB), S3 path prefixes, and per-tenant KMS keys within a single shared infrastructure deployment.

**Rationale**:
- Cost-efficient: shared Lambda functions, Step Functions, and API Gateway across tenants eliminates per-tenant infrastructure duplication
- Simpler operations: one deployment to update, one set of alarms to monitor, one CI/CD pipeline
- Isolation enforced at three layers:
  - **Data layer**: DynamoDB partition key prefix (`TENANT#<id>`) ensures queries never cross tenant boundaries
  - **Storage layer**: S3 prefix (`tenants/<id>/`) with bucket policies restricting access to tenant-scoped paths
  - **Encryption layer**: Per-tenant KMS keys ensure one tenant's data cannot be decrypted with another tenant's key, even in the event of a data-layer access control failure
- Application-layer enforcement via auth middleware validates tenant scope on every Lambda invocation, providing defense-in-depth
- Scales linearly with tenant count without infrastructure changes (add tenant config to DynamoDB, create KMS key, create S3 prefix)

**Alternative Considered: Separate AWS accounts per tenant (AWS Organizations)**
- Pros: Strongest possible isolation (blast radius limited to single account), simplifies compliance auditing per tenant, independent resource limits per tenant, no risk of noisy-neighbor effects
- Cons: Significantly higher operational complexity (N accounts × deployments, monitoring, patching), higher base cost (per-account fixed costs, cross-account networking), slower tenant onboarding (account provisioning takes minutes to hours), cross-tenant analytics requires data aggregation across accounts, deployment pipeline complexity increases linearly with tenant count
- Rejected because: The target customer profile (healthcare providers with 10,000+ annual denials) typically has 1-5 tenants (departments or facilities) rather than hundreds. The operational overhead of multi-account management is disproportionate to the isolation benefit for this scale. The three-layer isolation model (partition keys + S3 prefixes + per-tenant KMS) provides sufficient security boundaries for HIPAA compliance while keeping operations manageable.

**Configuration**:
- DynamoDB PK format: `TENANT#<tenant_id>`
- S3 prefix format: `tenants/<tenant_id>/`
- KMS: one CMK per tenant, key policy restricts usage to tenant-scoped IAM roles
- Auth middleware: validates `x-tenant-id` header against authenticated principal's allowed tenants
- HealthLake: separate data store per tenant (HealthLake does not support multi-tenant partitioning within a single store)

---

## Customer Qualification

### Ideal Customer Profile

| Attribute | Requirement |
|-----------|-------------|
| **Industry vertical** | Healthcare providers (hospitals, health systems, large physician groups) with revenue cycle management operations |
| **Annual denial volume** | 10,000+ claim denials per year (sufficient volume to justify automation investment and generate meaningful outcome data for model improvement) |
| **Existing EHR system** | Electronic Health Record system with FHIR R4 capability (Epic, Cerner/Oracle Health, or other FHIR-enabled EHR) for clinical evidence retrieval |
| **EDI transaction feeds** | Active EDI 835 (payment/remittance) and EDI 277 (claim status) transaction feeds from payers, either direct or via clearinghouse |
| **AWS presence** | Existing AWS account with BAA in place, or willingness to establish one. Familiarity with AWS services is beneficial but not required. |
| **Compliance posture** | HIPAA-covered entity with existing compliance program and willingness to deploy AI-assisted (not AI-autonomous) appeal generation |

### Minimum Data Requirements

1. **HealthLake with FHIR data**: Patient, Encounter, Procedure, Condition, and DiagnosticReport resources loaded and current. Minimum 6 months of historical clinical data for evidence retrieval effectiveness.
2. **EDI transaction feeds**: Real-time or daily batch EDI 835 and/or EDI 277 feeds. Must include CARC/RARC reason codes and claim identifiers that can be correlated to clinical records.
3. **Denial letter access**: Ability to route PDF denial letters to an S3 bucket (via email integration, clearinghouse export, or manual upload during pilot phase).
4. **Payer contract information**: Access to payer-specific appeal requirements (timely filing limits, required documentation, submission formats) for template configuration.

### Estimated Implementation Timeline

| Phase | Duration | Activities |
|-------|----------|------------|
| **Discovery & Configuration** | 1-2 weeks | Tenant setup, KMS key provisioning, HealthLake data store creation, EDI feed configuration, payer template customization |
| **Core Deployment** | 2-3 weeks | CDK deployment, Step Functions pipeline configuration, Bedrock guardrail tuning, integration testing with sample data |
| **Data Integration** | 1-2 weeks | HealthLake data loading, EDI feed connection, denial letter routing, end-to-end pipeline validation with real (de-identified) data |
| **Testing & Validation** | 2 weeks | UAT with revenue cycle staff, appeal letter quality review, outcome tracking validation, performance testing at expected volume |
| **Go-Live & Stabilization** | 2 weeks | Production cutover, monitoring setup, staff training, first-week support, outcome baseline establishment |
| **Total** | **8-11 weeks** | From kickoff to production steady-state |

### Known Limitations

1. **Regional availability**: Amazon HealthLake is not available in all AWS regions. Deployment is limited to regions where both HealthLake and Bedrock (with Claude models) are available. As of 2024, this includes us-east-1, us-west-2, and select additional regions.

2. **Bedrock model availability**: The solution depends on Anthropic Claude models via Amazon Bedrock. Model availability, token limits, and pricing are subject to AWS service updates. Customers must have Bedrock model access enabled in their account.

3. **Language support**: Appeal letter generation currently supports English only. Denial letters in other languages require translation before ingestion, or the addition of multilingual prompt templates (not included in the base deployment).

4. **Payer-specific formatting**: Each payer has unique appeal submission requirements (format, attachments, deadlines). The solution ships with templates for major national payers but requires configuration for regional or specialized payers.

5. **Human-in-the-loop requirement**: Generated appeal letters are recommendations, not autonomous submissions. A qualified revenue cycle specialist must review and approve each letter before submission. The system does not auto-submit appeals.

6. **Historical outcome data**: Viability scoring improves with outcome feedback. Initial deployments without historical outcome data will use baseline scoring until sufficient outcomes (approximately 200+ per denial category) accumulate for statistical significance.

---

*Content owner: Joshua Walther*
*Last updated: 2025*
