<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Content owner: Joshua Walther -->

# Deployment Guide

This guide walks you through deploying the Revenue Cycle Denial Appeal Agent from a clean AWS account. The solution deploys as a single CDK stack (`DenialAppealAgentStack`) containing all required infrastructure.

**Estimated deployment time:** 20–30 minutes (HealthLake data store creation takes the longest).

---

## Table of Contents

- [Prerequisites](#prerequisites)
- [IAM Permissions](#iam-permissions)
- [Environment Configuration](#environment-configuration)
- [Deployment Steps](#deployment-steps)
- [Post-Deployment Verification](#post-deployment-verification)
- [Teardown](#teardown)
- [Troubleshooting](#troubleshooting)

---

## Prerequisites

### AWS Account Requirements

| Requirement | Details |
|-------------|---------|
| AWS Account | Active account with no Service Control Policies blocking required services |
| AWS Region | `us-east-1` (recommended) — Bedrock model availability varies by region |
| Bedrock Model Access | Must be enabled before deployment (see below) |
| HealthLake | Available in your target region |
| Service Quotas | Default quotas are sufficient for initial deployment |

### Local Tooling

| Tool | Minimum Version | Installation |
|------|----------------|--------------|
| Node.js | 20.x | [nodejs.org](https://nodejs.org/) |
| npm | 10.x | Included with Node.js |
| AWS CLI | 2.x | [AWS CLI Install Guide](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html) |
| AWS CDK | 2.170+ | `npm install -g aws-cdk` |
| TypeScript | 5.6+ | Installed as project dependency |
| Docker | Latest | Required for CDK asset bundling (Lambda functions) |

### Enable Bedrock Model Access

Before deploying, enable access to the following foundation models in the [Amazon Bedrock console](https://console.aws.amazon.com/bedrock/home#/modelaccess):

1. **Anthropic Claude 3 Sonnet** (`anthropic.claude-3-sonnet-20240229-v1:0`) — used for denial classification and appeal letter generation
2. **Amazon Titan Text Embeddings V2** (`amazon.titan-embed-text-v2:0`) — used for knowledge base embeddings (agentic mode)

> **Note:** Model access requests are typically approved within minutes but may take up to 24 hours.

---

## IAM Permissions

The deploying principal (IAM user or role) requires the following permissions. For initial deployment, we recommend using a role with `AdministratorAccess` or the following scoped policy:

### Required Service Permissions

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "CDKDeployPermissions",
      "Effect": "Allow",
      "Action": [
        "cloudformation:*",
        "s3:*",
        "lambda:*",
        "dynamodb:*",
        "kms:*",
        "sns:*",
        "events:*",
        "states:*",
        "apigateway:*",
        "ec2:*",
        "iam:*",
        "logs:*",
        "textract:*",
        "comprehendmedical:*",
        "bedrock:*",
        "healthlake:*",
        "ssm:GetParameter",
        "sts:AssumeRole"
      ],
      "Resource": "*"
    }
  ]
}
```

### CDK Bootstrap Permissions

The CDK bootstrap process creates an S3 bucket and IAM roles for asset deployment. The deploying principal needs `cloudformation:*`, `s3:*`, `iam:*`, and `ssm:PutParameter` permissions for the bootstrap stack.

---

## Environment Configuration

### Required Environment Variables

Set these before running CDK commands:

```bash
# Your AWS account ID (12-digit number)
export CDK_DEFAULT_ACCOUNT=REPLACE_WITH_YOUR_ACCOUNT_ID

# Target AWS region
export CDK_DEFAULT_REGION=us-east-1
```

### CDK Context Parameters

The CDK stack uses `cdk.json` for context configuration. The default values work for most deployments. To customize, edit `cdk.json` or pass context at deploy time:

```bash
# Example: override region
cdk deploy --context region=us-west-2
```

### Resource Naming

S3 bucket names are automatically generated using your account ID and region to ensure global uniqueness:

- `denial-ingestion-{ACCOUNT_ID}-{REGION}` — incoming denial documents
- `denial-documents-{ACCOUNT_ID}-{REGION}` — processed documents
- `appeal-letters-{ACCOUNT_ID}-{REGION}` — generated appeal letters

---

## Deployment Steps

### Step 1: Clone and Install Dependencies

```bash
git clone https://github.com/aws-samples/bedrock-healthcare-denial-appeal-automation.git
cd bedrock-healthcare-denial-appeal-automation
npm install
```

### Step 2: Verify Build

Confirm the project compiles without errors:

```bash
npm run build
```

### Step 3: Bootstrap CDK (First Time Only)

If this is your first CDK deployment in this account/region, bootstrap the CDK toolkit:

```bash
cdk bootstrap aws://$CDK_DEFAULT_ACCOUNT/$CDK_DEFAULT_REGION
```

**Expected output:** The bootstrap stack (`CDKToolkit`) reaches `CREATE_COMPLETE` status.

### Step 4: Review the Synthesized Template (Optional)

Preview the CloudFormation template before deploying:

```bash
cdk synth DenialAppealAgentStack
```

This outputs the CloudFormation template to `cdk.out/` without making any changes to your account.

### Step 5: Deploy the Stack

```bash
cdk deploy DenialAppealAgentStack
```

CDK will display a summary of IAM and security-related changes and prompt for confirmation. Type `y` to proceed.

**Expected output:** The stack reaches `CREATE_COMPLETE` status. CDK prints stack outputs including:

| Output | Description |
|--------|-------------|
| `EncryptionKeyArn` | KMS CMK ARN for data encryption |
| `DenialAppealsTableName` | DynamoDB table for denial records |
| `AuditLogTableName` | DynamoDB table for audit trail |
| `IngestionBucketName` | S3 bucket for incoming documents |
| `DocumentsBucketName` | S3 bucket for processed documents |
| `AppealLettersBucketName` | S3 bucket for generated appeals |
| `EventBusName` | EventBridge custom event bus |
| `VpcId` | VPC ID for private networking |

> **Note:** Save these output values — you'll need the `IngestionBucketName` for verification.

### Step 6: Create HealthLake Data Store

Create a HealthLake FHIR R4 data store (this is the longest step, ~15–20 minutes):

```bash
aws healthlake create-fhir-datastore \
  --datastore-name "denial-appeal-fhir" \
  --datastore-type-version R4 \
  --region $CDK_DEFAULT_REGION
```

Note the `DatastoreId` and `DatastoreEndpoint` from the output. Wait for the data store status to become `ACTIVE`:

```bash
aws healthlake describe-fhir-datastore \
  --datastore-id REPLACE_WITH_YOUR_DATASTORE_ID \
  --region $CDK_DEFAULT_REGION
```

### Step 7: Configure HealthLake Connection

Update the evidence retrieval Lambda with your HealthLake endpoint:

```bash
aws lambda update-function-configuration \
  --function-name denial-appeal-evidence \
  --environment "Variables={HEALTHLAKE_ENDPOINT=REPLACE_WITH_YOUR_HEALTHLAKE_ENDPOINT,HEALTHLAKE_DATASTORE_ID=REPLACE_WITH_YOUR_DATASTORE_ID}" \
  --region $CDK_DEFAULT_REGION
```

---

## Post-Deployment Verification

Verify the deployment by processing sample data through the pipeline end-to-end.

### Step 1: Generate Sample Data (If Not Already Present)

```bash
npm run generate-sample-data
```

This creates synthetic EDI 835/277 files, FHIR resources, and PDF denial letters in the `sample-data/` directory.

### Step 2: Load FHIR Resources into HealthLake

Set the required environment variables and run the loader script:

```bash
export HEALTHLAKE_DATASTORE_ID=REPLACE_WITH_YOUR_DATASTORE_ID
export HEALTHLAKE_ENDPOINT=REPLACE_WITH_YOUR_HEALTHLAKE_ENDPOINT
export INGESTION_BUCKET=$(aws cloudformation describe-stacks \
  --stack-name DenialAppealAgentStack \
  --query "Stacks[0].Outputs[?OutputKey=='IngestionBucketName'].OutputValue" \
  --output text)
export AWS_REGION=$CDK_DEFAULT_REGION

bash sample-data/scripts/load-sample-data.sh
```

### Step 3: Verify Pipeline Execution

After uploading sample data, the S3 event trigger starts the Step Functions state machine. Monitor execution:

```bash
# Get the state machine ARN
STATE_MACHINE_ARN=$(aws stepfunctions list-state-machines \
  --query "stateMachines[?contains(name, 'DenialAppeal')].stateMachineArn" \
  --output text \
  --region $CDK_DEFAULT_REGION)

# List recent executions
aws stepfunctions list-executions \
  --state-machine-arn $STATE_MACHINE_ARN \
  --status-filter RUNNING \
  --region $CDK_DEFAULT_REGION
```

### Step 4: Confirm Successful Completion

Wait 5–10 minutes for processing, then verify executions completed:

```bash
aws stepfunctions list-executions \
  --state-machine-arn $STATE_MACHINE_ARN \
  --status-filter SUCCEEDED \
  --region $CDK_DEFAULT_REGION
```

**Expected result:** At least one execution with status `SUCCEEDED`.

### Step 5: Verify Output Artifacts

Check that appeal letters were generated in the output bucket:

```bash
APPEAL_BUCKET=$(aws cloudformation describe-stacks \
  --stack-name DenialAppealAgentStack \
  --query "Stacks[0].Outputs[?OutputKey=='AppealLettersBucketName'].OutputValue" \
  --output text)

aws s3 ls s3://$APPEAL_BUCKET/ --recursive
```

**Expected result:** One or more appeal letter files in the bucket.

---

## Teardown

To remove all deployed resources and stop incurring charges:

### Step 1: Empty S3 Buckets

S3 buckets with versioning enabled must be emptied before deletion:

```bash
INGESTION_BUCKET=$(aws cloudformation describe-stacks \
  --stack-name DenialAppealAgentStack \
  --query "Stacks[0].Outputs[?OutputKey=='IngestionBucketName'].OutputValue" \
  --output text)

DOCUMENTS_BUCKET=$(aws cloudformation describe-stacks \
  --stack-name DenialAppealAgentStack \
  --query "Stacks[0].Outputs[?OutputKey=='DocumentsBucketName'].OutputValue" \
  --output text)

APPEAL_BUCKET=$(aws cloudformation describe-stacks \
  --stack-name DenialAppealAgentStack \
  --query "Stacks[0].Outputs[?OutputKey=='AppealLettersBucketName'].OutputValue" \
  --output text)

# Remove all objects and versions from each bucket
aws s3 rm s3://$INGESTION_BUCKET --recursive
aws s3api delete-objects --bucket $INGESTION_BUCKET \
  --delete "$(aws s3api list-object-versions --bucket $INGESTION_BUCKET \
  --query '{Objects: Versions[].{Key:Key,VersionId:VersionId}}' --output json)" 2>/dev/null || true

aws s3 rm s3://$DOCUMENTS_BUCKET --recursive
aws s3api delete-objects --bucket $DOCUMENTS_BUCKET \
  --delete "$(aws s3api list-object-versions --bucket $DOCUMENTS_BUCKET \
  --query '{Objects: Versions[].{Key:Key,VersionId:VersionId}}' --output json)" 2>/dev/null || true

aws s3 rm s3://$APPEAL_BUCKET --recursive
aws s3api delete-objects --bucket $APPEAL_BUCKET \
  --delete "$(aws s3api list-object-versions --bucket $APPEAL_BUCKET \
  --query '{Objects: Versions[].{Key:Key,VersionId:VersionId}}' --output json)" 2>/dev/null || true
```

### Step 2: Delete the HealthLake Data Store

```bash
aws healthlake delete-fhir-datastore \
  --datastore-id REPLACE_WITH_YOUR_DATASTORE_ID \
  --region $CDK_DEFAULT_REGION
```

### Step 3: Destroy the CDK Stack

```bash
cdk destroy DenialAppealAgentStack
```

Type `y` when prompted to confirm deletion.

### Step 4: Clean Up Retained Resources

Some resources have `RemovalPolicy.RETAIN` for data protection and are not deleted by `cdk destroy`. Manually delete these if you want a complete teardown:

| Resource | How to Delete |
|----------|---------------|
| DynamoDB Tables (`DenialAppeals`, `AuditLog`) | AWS Console → DynamoDB → Tables → Delete |
| S3 Buckets (if not emptied above) | AWS Console → S3 → Empty → Delete |
| KMS Key (`denial-appeal-agent`) | AWS Console → KMS → Schedule key deletion (7-day minimum wait) |

### Step 5: Remove CDK Bootstrap (Optional)

If you no longer need CDK in this account/region:

```bash
cdk bootstrap --destroy
```

Or delete the `CDKToolkit` CloudFormation stack manually.

---

## Troubleshooting

### CDK Deploy Fails with "Resource limit exceeded"

Your account may have hit a service quota. Check [Service Quotas](https://console.aws.amazon.com/servicequotas/) for the failing service and request an increase.

### HealthLake Data Store Stuck in "CREATING"

HealthLake data store creation can take up to 20 minutes. If it exceeds 30 minutes, check CloudTrail for errors or contact AWS Support.

### Step Functions Execution Fails at Evidence Retrieval

Ensure FHIR resources were loaded into HealthLake before uploading EDI/PDF files. The evidence retrieval stage queries HealthLake for patient context. Re-run the load script if needed.

### Lambda Timeout Errors

The default Lambda timeout is configured for typical document sizes. For unusually large documents (>50 pages), consider increasing the timeout in the CDK stack configuration.

### "Access Denied" on Bedrock API Calls

Verify that Bedrock model access is enabled for the required models in your account and region. Model access is region-specific.
