<!-- SPDX-License-Identifier: Apache-2.0 -->

# Healthcare Denial Appeal Automation

An open, deployable reference architecture that automates the end-to-end healthcare denial appeal workflow using Amazon Bedrock, AWS Step Functions, and AWS AI/ML services. Deploy in your own AWS account — patient health information never leaves your environment.

## Overview

Healthcare providers lose an estimated $19.7 billion annually fighting denied claims, yet over half of denials are overturned on appeal. The appeal process is manual, time-consuming, and requires deep clinical and regulatory knowledge. Existing commercial solutions are proprietary SaaS platforms where PHI leaves your environment, per-claim fees add up, and customization is limited.

This reference architecture provides a fully automated denial appeal pipeline built entirely on AWS services. It ingests denial documents (PDF, fax, EDI 835/277), classifies denial reasons using Amazon Bedrock, retrieves supporting clinical evidence from AWS HealthLake, assesses appeal viability with a statistical scoring model, and generates payer-specific appeal letters with hallucination prevention via Bedrock Guardrails. The entire workflow is orchestrated by AWS Step Functions with built-in retry logic, observability, and multi-tenant isolation.

Because it deploys in your own AWS account, you maintain full control over PHI, can customize payer templates and scoring models, and pay only for infrastructure consumption rather than per-claim fees.

## Architecture

![High-Level Architecture](diagrams/rendered/high-level-architecture.png)

The solution processes denial documents through six pipeline stages:

1. **Ingestion** — Parses PDF/fax images (Amazon Textract) and EDI 835/277 transactions into standardized denial records
2. **Classification** — Maps denial reasons to CARC/RARC codes using Amazon Bedrock
3. **Evidence Retrieval** — Queries AWS HealthLake (FHIR R4) for patient records, extracts medical entities with Amazon Comprehend Medical
4. **Viability Assessment** — Calculates overturn probability using a weighted scoring model with Wilson confidence intervals
5. **Appeal Generation** — Produces payer-specific appeal letters with Bedrock, grounded citations, and hallucination prevention via Guardrails
6. **Outcome Tracking** — Records results, calculates aggregate metrics, and detects statistical changes in overturn rates

## AWS Services

| Service | Purpose |
|---------|---------|
| [Amazon Bedrock](https://aws.amazon.com/bedrock/) | Denial classification, appeal letter generation, and optional conversational agent |
| [Amazon Bedrock Guardrails](https://aws.amazon.com/bedrock/guardrails/) | Hallucination prevention, contextual grounding, PII filtering |
| [Amazon Bedrock Agents](https://aws.amazon.com/bedrock/agents/) | Optional conversational interface with knowledge base |
| [Amazon Textract](https://aws.amazon.com/textract/) | OCR and text extraction from PDF/fax denial letters |
| [Amazon Comprehend Medical](https://aws.amazon.com/comprehend/medical/) | Medical entity extraction (diagnoses, procedures, medications) |
| [AWS HealthLake](https://aws.amazon.com/healthlake/) | FHIR R4 clinical data repository for evidence retrieval |
| [AWS Step Functions](https://aws.amazon.com/step-functions/) | Workflow orchestration with retry, backoff, and timeout handling |
| [AWS Lambda](https://aws.amazon.com/lambda/) | Serverless compute for each pipeline stage |
| [Amazon DynamoDB](https://aws.amazon.com/dynamodb/) | Single-table design for denial records, outcomes, metrics, and tenant config |
| [Amazon S3](https://aws.amazon.com/s3/) | Document storage with lifecycle policies (7-year retention, Glacier tiering) |
| [AWS KMS](https://aws.amazon.com/kms/) | Customer-managed encryption keys (per-tenant) |
| [Amazon SNS](https://aws.amazon.com/sns/) | Notifications for failures, manual review alerts |
| [Amazon EventBridge](https://aws.amazon.com/eventbridge/) | Event routing, scheduled jobs, webhook triggers |
| [Amazon API Gateway](https://aws.amazon.com/api-gateway/) | RESTful API with IAM auth and rate limiting |
| [Amazon CloudWatch](https://aws.amazon.com/cloudwatch/) | Monitoring, dashboards, and alarms |
| [AWS CDK](https://aws.amazon.com/cdk/) | Infrastructure as code (TypeScript) |

## Prerequisites

| Tool | Minimum Version | Installation |
|------|----------------|--------------|
| Node.js | 18+ | [nodejs.org](https://nodejs.org/) |
| AWS CLI | v2 | [AWS CLI Install Guide](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html) |
| AWS CDK CLI | 2.x | `npm install -g aws-cdk` |
| Docker | Latest | [docker.com](https://www.docker.com/get-started/) (for LocalStack testing) |

You also need:

- An AWS account with [Amazon Bedrock model access](https://docs.aws.amazon.com/bedrock/latest/userguide/model-access.html) enabled for Claude 3 Sonnet
- AWS credentials configured locally (`aws configure` or environment variables)
- Sufficient IAM permissions to create CloudFormation stacks, Lambda functions, DynamoDB tables, S3 buckets, Step Functions state machines, and HealthLake data stores

## Quick Start

1. **Clone the repository**

   ```bash
   git clone https://github.com/aws-samples/bedrock-healthcare-denial-appeal-automation.git
   cd bedrock-healthcare-denial-appeal-automation
   ```

2. **Install dependencies**

   ```bash
   npm install
   ```

3. **Run tests to verify setup**

   ```bash
   npm test
   ```

4. **Configure your AWS environment**

   ```bash
   export CDK_DEFAULT_ACCOUNT=<your-aws-account-id>
   export CDK_DEFAULT_REGION=us-east-1
   ```

5. **Bootstrap CDK (first time only)**

   ```bash
   cdk bootstrap aws://$CDK_DEFAULT_ACCOUNT/$CDK_DEFAULT_REGION
   ```

6. **Deploy the stacks**

   ```bash
   cdk deploy --all
   ```

7. **Verify deployment**

   ```bash
   # Upload a sample denial document to trigger the pipeline
   aws s3 cp sample-data/pdf/denial-letter-aetna-format.pdf \
     s3://<ingestion-bucket>/tenants/test-tenant/incoming/

   # Check the Step Functions execution
   aws stepfunctions list-executions \
     --state-machine-arn <state-machine-arn> \
     --max-results 1
   ```

For detailed deployment instructions including IAM permissions, HealthLake setup, and teardown, see the [Deployment Guide](docs/DEPLOYMENT.md).

## Estimated Cost

Estimated monthly cost for a low-volume dev/test deployment:

| Component | Estimated Monthly Cost |
|-----------|----------------------|
| AWS HealthLake | ~$100–150 |
| Amazon Bedrock (usage-based) | $50–200 (varies with volume) |
| Amazon DynamoDB (on-demand) | $5–25 |
| AWS Lambda | $5–20 |
| Amazon S3 | < $5 |
| Other services (Step Functions, SNS, EventBridge, API Gateway, CloudWatch) | $10–30 |
| **Total estimate** | **~$200–500/month** |

Costs scale with claim volume. Bedrock pricing is per-token and varies based on the number of denials processed and appeal letters generated. HealthLake pricing depends on data store size and query volume. See [AWS Pricing](https://aws.amazon.com/pricing/) for current rates.

> **Note:** Pricing is subject to change. The estimates above are based on low-volume usage (tens of claims per day). Production workloads with higher volumes will incur proportionally higher costs.

## Documentation

| Document | Description |
|----------|-------------|
| [Deployment Guide](docs/DEPLOYMENT.md) | Full deployment instructions, prerequisites, and teardown |
| [Architecture Decisions](docs/architecture-decisions.md) | Design rationale and alternatives considered |
| [Operational Guide](docs/operational-guide.md) | Monitoring, troubleshooting, and maintenance |
| [Cost Estimate](docs/COST_ESTIMATE.md) | Detailed cost breakdown by service |
| [Customization Guide](docs/CUSTOMIZATION.md) | Payer templates, scoring models, and configuration |

## Project Structure

```
├── infra/                    # CDK infrastructure stacks
├── src/
│   ├── lambdas/              # Lambda function source code
│   │   ├── ingestion/        # Document parsing (Textract, EDI)
│   │   ├── classifier/       # Denial reason classification
│   │   ├── evidence/         # Clinical evidence retrieval
│   │   ├── viability/        # Appeal viability scoring
│   │   ├── generator/        # Appeal letter generation
│   │   └── outcomes/         # Outcome tracking and metrics
│   └── shared/               # Shared types, validation, utilities
├── test/
│   ├── unit/                 # Unit tests
│   └── property/             # Property-based tests (fast-check)
├── sample-data/              # Synthetic test data (EDI, FHIR, PDF)
├── diagrams/                 # Architecture diagrams (source + rendered)
├── docs/                     # Detailed documentation
└── workshop/                 # Workshop and blog content
```

## Testing

```bash
npm test                # Run all tests
npm run test:unit       # Unit tests only
npm run test:property   # Property-based tests only
```

Unit and property-based tests run without AWS credentials. Integration tests require a deployed environment.

## Security

- **HIPAA-eligible services** — All services processing PHI are covered under the AWS BAA
- **Encryption at rest** — AWS KMS customer-managed keys (per-tenant)
- **Encryption in transit** — TLS 1.2+ enforced
- **Audit logging** — All PHI access logged with identity, timestamp, and action
- **Tenant isolation** — DynamoDB partition keys, S3 prefixes, and per-tenant KMS keys
- **7-year retention** — S3 lifecycle policies with Glacier Deep Archive tiering

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines on submitting issues and pull requests.

## License

This project is licensed under the Apache-2.0 License. See [LICENSE](LICENSE).
