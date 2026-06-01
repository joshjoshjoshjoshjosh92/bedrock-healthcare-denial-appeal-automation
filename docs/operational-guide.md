<!-- SPDX-License-Identifier: Apache-2.0 -->

# Operational Guide

> Content owner: Joshua Walther

This guide covers monitoring, troubleshooting, scaling, and maintaining the Revenue Cycle Denial Appeal Agent in production. It assumes the solution is deployed and processing denial workflows.

## Table of Contents

- [CloudWatch Dashboards and Alarms](#cloudwatch-dashboards-and-alarms)
- [Failure Modes and Troubleshooting](#failure-modes-and-troubleshooting)
- [Scaling Considerations](#scaling-considerations)
- [Cost Optimization](#cost-optimization)
- [Monthly Maintenance Tasks](#monthly-maintenance-tasks)

---

## CloudWatch Dashboards and Alarms

### Pipeline Overview Dashboard

Create a CloudWatch dashboard named `DenialAppealPipeline` with the following widgets:

| Widget | Metric | Period | Statistic |
|--------|--------|--------|-----------|
| Workflow Executions | `StepFunctions/ExecutionsStarted` | 5 min | Sum |
| Success Rate | `StepFunctions/ExecutionsSucceeded` / `ExecutionsStarted` | 5 min | Average |
| Failed Executions | `StepFunctions/ExecutionsFailed` | 5 min | Sum |
| End-to-End Latency | Custom: `DenialAppeal/WorkflowDuration` | 5 min | p50, p95, p99 |
| Active Executions | `StepFunctions/ExecutionsRunning` | 1 min | Maximum |

### Per-Step Metrics Dashboard

Each pipeline step (Ingestion, Classification, Evidence Retrieval, Viability Assessment, Letter Generation) emits:

| Metric | Namespace | Dimensions |
|--------|-----------|------------|
| `ExecutionCount` | `DenialAppeal/Pipeline` | `Step`, `TenantId` |
| `SuccessCount` | `DenialAppeal/Pipeline` | `Step`, `TenantId` |
| `FailureCount` | `DenialAppeal/Pipeline` | `Step`, `TenantId` |
| `Duration` (p50/p95/p99) | `DenialAppeal/Pipeline` | `Step`, `TenantId` |

Configure a dashboard widget per step showing latency percentiles and error rates side by side.

### Recommended Alarms

| Alarm Name | Metric | Threshold | Period | Action |
|------------|--------|-----------|--------|--------|
| `HighFailureRate` | `ExecutionsFailed` / `ExecutionsStarted` | > 10% | 5 min, 3 datapoints | SNS → Ops team |
| `StepTimeout` | `DenialAppeal/Pipeline/FailureCount` where error = `States.Timeout` | > 5 | 15 min | SNS → Ops team |
| `TextractThrottling` | `Textract/ThrottledCount` | > 10 | 5 min | SNS → Ops team |
| `BedrockThrottling` | `Bedrock/ThrottleCount` | > 5 | 5 min | SNS → Ops team |
| `DynamoDBThrottling` | `DynamoDB/ThrottledRequests` | > 0 | 5 min, 2 datapoints | SNS → Ops team |
| `LambdaConcurrency` | `Lambda/ConcurrentExecutions` | > 80 (of 100 limit) | 1 min | SNS → Ops team |
| `HealthLakeLatency` | `DenialAppeal/Pipeline/Duration` (Evidence step) | p99 > 90s | 5 min | SNS → Ops team |
| `WorkflowBacklog` | `StepFunctions/ExecutionsRunning` | > 50 | 5 min | SNS → Ops team |

### Log Groups

| Log Group | Retention | Purpose |
|-----------|-----------|---------|
| `/aws/lambda/denial-appeal-ingestion` | 30 days | Ingestion step logs |
| `/aws/lambda/denial-appeal-classifier` | 30 days | Classification step logs |
| `/aws/lambda/denial-appeal-evidence` | 30 days | Evidence retrieval logs |
| `/aws/lambda/denial-appeal-viability` | 30 days | Viability assessment logs |
| `/aws/lambda/denial-appeal-generator` | 30 days | Letter generation logs |
| `/aws/stepfunctions/DenialAppealPipeline` | 90 days | Orchestration execution history |

Use CloudWatch Logs Insights for cross-step correlation:

```
fields @timestamp, @message, step, claimId, tenantId
| filter @message like /ERROR/
| sort @timestamp desc
| limit 50
```

---

## Failure Modes and Troubleshooting

### 1. Textract Timeout or Throttling

**Symptoms:**
- Ingestion step fails with `States.Timeout` after 120 seconds
- CloudWatch alarm `TextractThrottling` fires
- Step Functions execution shows `ProvisionedThroughputExceededException` or `ThrottlingException` in the Ingestion state

**Root Cause:**
- Document exceeds Textract processing time (large multi-page PDFs > 10 pages)
- Account-level Textract API rate limit reached (concurrent `AnalyzeDocument` calls exceed service quota)
- Textract service degradation in the region

**Resolution Steps:**
1. Check the Textract service quota in Service Quotas console (`AnalyzeDocument` transactions per second, default: 1 TPS for async, 5 TPS for sync)
2. If throttled: request a quota increase via AWS Support or implement client-side rate limiting
3. For large documents: split PDFs into ≤5 page chunks before submission using the ingestion Lambda's `MAX_PAGES_PER_REQUEST` environment variable (default: 5)
4. For persistent timeouts: increase the Step Functions step timeout from 120s to 180s in the orchestration stack (`infra/stacks/orchestration-stack.ts`, `timeoutSeconds` parameter)
5. Verify the retry configuration is active (3 retries with exponential backoff: 1s, 2s, 4s)
6. If regional degradation: check the [AWS Health Dashboard](https://health.aws.amazon.com/) for Textract service events

---

### 2. Bedrock Model Throttling

**Symptoms:**
- Classification or Letter Generation step fails with `ThrottlingException`
- CloudWatch alarm `BedrockThrottling` fires
- Repeated retries visible in Step Functions execution history (3 attempts before failure)
- Error message: `Too many requests, please wait before trying again`

**Root Cause:**
- Account-level Bedrock model invocation rate limit exceeded (tokens per minute or requests per minute)
- Burst of concurrent workflows exceeding provisioned throughput
- Model-specific quota reached (Claude 3 Sonnet default: 100 RPM, 100K TPM)

**Resolution Steps:**
1. Check current Bedrock quotas in the Bedrock console → Model access → Quotas
2. Request a quota increase for the specific model (Claude 3 Sonnet) via the Bedrock console
3. For sustained high throughput: enable Bedrock Provisioned Throughput (reduces per-token cost and guarantees capacity)
4. Reduce concurrent workflow executions by lowering the Step Functions `maxConcurrency` in the Map state or adding an SQS queue with controlled polling rate
5. Verify the retry configuration handles `ThrottlingException` specifically (already configured: 3 retries, exponential backoff)
6. Consider switching to a smaller model (Claude 3 Haiku) for the classification step if latency is acceptable — update `MODEL_ID` environment variable on the classifier Lambda

---

### 3. HealthLake Query Timeout

**Symptoms:**
- Evidence Retrieval step fails with `States.Timeout` after 120 seconds
- CloudWatch metric `DenialAppeal/Pipeline/Duration` for Evidence step shows p99 > 100s
- Lambda logs show `FHIR search timed out` or `socket hang up` errors

**Root Cause:**
- Complex FHIR queries scanning large patient histories (patients with > 500 encounters)
- HealthLake data store under heavy concurrent query load
- Missing or suboptimal search parameters leading to full-table scans
- Network connectivity issues between Lambda VPC and HealthLake endpoint

**Resolution Steps:**
1. Review the FHIR query in Lambda logs — ensure queries use indexed search parameters (`patient`, `date`, `code`) rather than unindexed fields
2. Add date range filters to limit result sets: restrict evidence queries to the 12 months preceding the denial date
3. Increase the Lambda timeout for the evidence step (currently 120s) — set to 180s if queries are legitimately large
4. Check HealthLake data store status in the HealthLake console — verify it's in `ACTIVE` state
5. If VPC-related: verify the Lambda's security group allows outbound HTTPS (443) to the HealthLake endpoint and that the VPC endpoint or NAT Gateway is healthy
6. For persistent issues: consider pre-computing evidence summaries for high-volume patients using an EventBridge scheduled rule

---

### 4. DynamoDB Throughput Exceeded

**Symptoms:**
- Any pipeline step fails with `ProvisionedThroughputExceededException` (if using provisioned mode) or `ThrottlingException`
- CloudWatch alarm `DynamoDBThrottling` fires
- Workflow status updates fail, causing stale workflow state in the UI

**Root Cause:**
- Hot partition: a single tenant generating disproportionate write volume (all writes to same `TENANT#<id>` partition key)
- Burst of concurrent workflows exceeding on-demand capacity adaptation rate (DynamoDB on-demand doubles capacity every 30 minutes, but initial burst may exceed previous peak)
- GSI throttling: GSI write capacity lagging behind base table writes

**Resolution Steps:**
1. Check DynamoDB CloudWatch metrics → `ConsumedWriteCapacityUnits` and `ThrottledRequests` per table and GSI
2. Identify the hot partition using DynamoDB Contributor Insights (enable in table settings if not already active)
3. For on-demand mode: if traffic pattern is predictable, pre-warm the table by gradually increasing load before peak periods
4. For hot partitions: consider adding a write-sharding suffix to the partition key for high-volume tenants (requires application code change in `src/shared/types.ts`)
5. Verify GSI capacity: ensure GSI projections are minimal (only projected attributes needed for queries)
6. If switching to provisioned mode: set auto-scaling with target utilization of 70%, min capacity matching baseline, max capacity at 5x baseline

---

### 5. Step Functions Execution Timeout

**Symptoms:**
- Entire workflow fails with `States.Timeout` at the execution level (not individual step)
- Step Functions console shows execution status `TIMED_OUT`
- Workflow ran for the maximum execution duration without completing all steps

**Root Cause:**
- Multiple steps hitting their individual 120s timeouts and exhausting all 3 retries, causing cascading delays
- A single step stuck in a retry loop (e.g., persistent Bedrock throttling) consuming the entire execution budget
- Step Functions execution timeout set too low for the document complexity (default: 15 minutes for the full pipeline)

**Resolution Steps:**
1. Open the failed execution in the Step Functions console → inspect the execution event history to identify which step consumed the most time
2. Check if multiple steps hit retries: look for `TaskTimedOut` events followed by retry attempts
3. If a single step is the bottleneck: address that step's specific failure mode (see sections above)
4. Increase the overall execution timeout in `infra/stacks/orchestration-stack.ts` — the `timeout` property on the state machine (default: `Duration.minutes(15)`)
5. Add a circuit breaker: configure the Step Functions `maxAttempts` to fail fast after 2 retries instead of 3 for non-critical steps
6. For complex documents that legitimately require more processing time: implement a "fast path" vs "complex path" choice state that routes simple denials (EDI-only, single page) through a shorter pipeline

---

### 6. Lambda Cold Start Latency Spikes

**Symptoms:**
- Intermittent p99 latency spikes (> 10s) on first invocations after idle periods
- CloudWatch metric `Lambda/InitDuration` shows values > 5s
- Occurs primarily during low-traffic periods followed by sudden bursts

**Root Cause:**
- Lambda functions in VPC require ENI attachment on cold start (adds 2-8s)
- Large deployment packages (Node.js with bundled dependencies) increase init time
- Provisioned concurrency not configured for the function

**Resolution Steps:**
1. Review `InitDuration` metrics per function to identify which Lambdas have the worst cold starts
2. Enable Provisioned Concurrency for latency-sensitive functions (Evidence Retrieval, Letter Generation) — set to the expected baseline concurrent executions (e.g., 5)
3. Ensure Lambda functions use ARM64 architecture (already configured) and minimal deployment packages
4. If VPC is required: verify the Lambda subnet has sufficient available IP addresses for ENI allocation
5. Consider using Lambda SnapStart (if Java) or optimizing the initialization code path to defer heavy imports

---

### 7. KMS Key Access Denied

**Symptoms:**
- Any step fails with `AccessDeniedException` referencing a KMS key ARN
- Error message: `User: arn:aws:sts::...:assumed-role/... is not authorized to perform: kms:Decrypt`
- Affects a single tenant's workflows while others succeed

**Root Cause:**
- KMS key policy does not grant the Lambda execution role access to the tenant's key
- KMS key has been disabled or scheduled for deletion
- Key policy was modified outside of CDK (manual console change)

**Resolution Steps:**
1. Identify the affected KMS key ARN from the error message
2. Check key status in KMS console — ensure it's `Enabled` and not pending deletion
3. Verify the key policy grants `kms:Decrypt` and `kms:GenerateDataKey` to the Lambda execution role
4. If the key policy was manually modified: redeploy the CDK stack to restore the correct policy (`cdk deploy --all`)
5. If the key is pending deletion: cancel deletion immediately (`aws kms cancel-key-deletion --key-id <key-id>`) and investigate who scheduled it

---

## Scaling Considerations

### Concurrency Limits

| Resource | Default Limit | Recommended Production Setting |
|----------|--------------|-------------------------------|
| Lambda concurrent executions | 100 (reserved) | 200-500 for > 1,000 denials/month |
| Step Functions concurrent executions | 1,000,000 (account) | No change needed |
| Step Functions start execution rate | 2,000/sec (account) | No change needed |
| Textract sync API | 5 TPS | Request increase to 20 TPS at scale |
| Textract async API | 1 TPS start | Request increase to 10 TPS at scale |
| Bedrock Claude 3 Sonnet | 100 RPM / 100K TPM | Request increase or use Provisioned Throughput |
| DynamoDB on-demand | Auto-scales | Monitor for hot partitions |
| HealthLake | Account-specific | Monitor query latency at scale |

### Scaling Thresholds

| Denial Volume | Action Required |
|---------------|-----------------|
| < 500/month | Default configuration sufficient |
| 500-2,000/month | Increase Lambda reserved concurrency to 200; request Textract quota increase |
| 2,000-5,000/month | Enable Bedrock Provisioned Throughput; add SQS queue for intake throttling; increase Lambda to 500 |
| 5,000-10,000/month | Consider DynamoDB provisioned mode with auto-scaling; add read replicas via DAX for hot-read patterns |
| > 10,000/month | Multi-region deployment; dedicated HealthLake data stores per tenant; Bedrock cross-region inference profiles |

### Horizontal Scaling Architecture

For volumes exceeding 10,000 denials/month:

1. **Intake queue**: Add an SQS FIFO queue between S3 event notification and Step Functions to control workflow start rate
2. **Regional distribution**: Deploy pipeline stacks in multiple regions with Route 53 latency-based routing
3. **Tenant sharding**: Assign high-volume tenants to dedicated Step Functions state machines with independent concurrency pools
4. **Read scaling**: Deploy DynamoDB Accelerator (DAX) for the outcomes dashboard queries (GSI2 hot reads)

---

## Cost Optimization

### S3 Lifecycle Policies

Configure lifecycle rules on the denial appeal S3 bucket:

| Prefix | Transition | Timing | Rationale |
|--------|-----------|--------|-----------|
| `tenants/*/raw-documents/` | Standard → Standard-IA | 30 days | Raw uploads rarely re-accessed after processing |
| `tenants/*/appeal-letters/` | Standard → Glacier Instant Retrieval | 90 days | Appeal letters needed for audits but infrequently accessed |
| `tenants/*/appeal-letters/` | Glacier Instant → Glacier Deep Archive | 365 days | Long-term retention for compliance (7-year requirement) |
| `tenants/*/intermediate/` | Delete | 30 days | Intermediate processing artifacts not needed long-term |

### DynamoDB TTL

Enable TTL on the `DenialAppeals` table for transient records:

| Record Type | TTL Field | Retention | Rationale |
|-------------|-----------|-----------|-----------|
| Workflow status (`WORKFLOW#*`) | `ttl` | 90 days after completion | Status records only needed for active monitoring |
| Metrics aggregates (`METRICS#AGGREGATE#*`) | `ttl` | 180 days | Older metrics available in CloudWatch long-term storage |

Configure TTL attribute: `ttl` (Unix epoch timestamp). Set at write time:
```typescript
const ttl = Math.floor(Date.now() / 1000) + (90 * 24 * 60 * 60); // 90 days
```

### Lambda Memory Right-Sizing

Use AWS Lambda Power Tuning to identify optimal memory settings:

| Function | Current Memory | Recommended | Rationale |
|----------|---------------|-------------|-----------|
| Ingestion | 512 MB | 512 MB | I/O bound (Textract API calls), more memory doesn't help |
| Classifier | 512 MB | 1024 MB | CPU-bound prompt construction benefits from more vCPU |
| Evidence Retrieval | 512 MB | 512 MB | I/O bound (HealthLake queries) |
| Viability Assessment | 256 MB | 256 MB | Lightweight scoring computation |
| Letter Generation | 1024 MB | 1024 MB | Large prompt/response payloads benefit from memory |

### Additional Cost Savings

1. **Skip Textract for EDI files** — EDI 835/277 files are parsed directly without Textract (already implemented). Ensure routing logic correctly identifies EDI vs PDF at ingestion.
2. **Bedrock prompt caching** — Enable prompt caching for the classification step where the system prompt is identical across invocations (saves ~80% on cached input tokens).
3. **Reserved Concurrency vs. Provisioned Concurrency** — Use reserved concurrency (free) for baseline isolation. Only enable provisioned concurrency ($$$) for latency-critical functions if cold starts are unacceptable.
4. **CloudWatch log retention** — Set Lambda log retention to 30 days (not indefinite). Step Functions execution history to 90 days. Use S3 export for long-term log archival if needed.
5. **NAT Gateway optimization** — If Lambda functions only need AWS service access (not public internet), use VPC endpoints for S3, DynamoDB, Bedrock, and HealthLake instead of NAT Gateway ($0.045/hr saved).

---

## Monthly Maintenance Tasks

### 1. Viability Model Recalibration (EventBridge Scheduled)

**Schedule:** First Monday of each month (EventBridge rule: `cron(0 8 ? * 2#1 *)`)

**Purpose:** The viability scoring model uses historical appeal outcomes to predict success probability. Monthly recalibration incorporates new outcome data to maintain prediction accuracy.

**Steps:**
1. EventBridge triggers the recalibration Lambda automatically
2. Lambda queries DynamoDB GSI2 for outcomes from the past 90 days
3. Computes updated scoring weights based on success/failure rates per denial category and payer
4. Writes new model version to DynamoDB (`TENANT#<id>` / `CONFIG` with `modelVersion` attribute)
5. Emits CloudWatch metric `DenialAppeal/ModelRecalibration/Success` or `Failure`

**Verification:**
- Check CloudWatch metric `DenialAppeal/ModelRecalibration/Success` = 1 on the scheduled date
- Review the model version in DynamoDB: `aws dynamodb get-item --table-name DenialAppeals --key '{"PK":{"S":"TENANT#default"},"SK":{"S":"CONFIG"}}'`
- Compare viability score distribution before/after recalibration (should not shift > 15% without investigation)

**Manual trigger:** `aws events put-events --entries '[{"Source":"manual","DetailType":"ModelRecalibration","Detail":"{}"}]'`

---

### 2. Log Retention Review

**Schedule:** Monthly (first week)

**Purpose:** Verify log groups have correct retention policies and are not accumulating unexpected volume.

**Steps:**
1. List all log groups: `aws logs describe-log-groups --log-group-name-prefix /aws/lambda/denial-appeal`
2. Verify retention is set to 30 days for Lambda logs and 90 days for Step Functions logs
3. Check stored bytes per log group — investigate any group exceeding 5 GB (indicates verbose logging or error loops)
4. Review any log groups with `retentionInDays: null` (infinite retention) and set appropriate retention
5. Verify S3 log export subscription is active if long-term archival is required

**Commands:**
```bash
# Check retention settings
aws logs describe-log-groups \
  --log-group-name-prefix /aws/lambda/denial-appeal \
  --query 'logGroups[].{Name:logGroupName,Retention:retentionInDays,StoredBytes:storedBytes}'

# Set retention if missing
aws logs put-retention-policy \
  --log-group-name /aws/lambda/denial-appeal-ingestion \
  --retention-in-days 30
```

---

### 3. KMS Key Rotation Verification

**Schedule:** Monthly (first week)

**Purpose:** Verify automatic key rotation is enabled on all tenant KMS keys and no keys are approaching deletion.

**Steps:**
1. List all KMS keys used by the solution (tagged with `Application: DenialAppealAgent`)
2. Verify automatic rotation is enabled: `aws kms get-key-rotation-status --key-id <key-id>`
3. Check for keys in `PendingDeletion` state that should not be deleted
4. Verify key policies have not been modified outside of CDK (compare with last known good state)

**Commands:**
```bash
# List solution keys
aws kms list-aliases --query 'Aliases[?starts_with(AliasName, `alias/denial-appeal`)]'

# Check rotation status for each key
aws kms get-key-rotation-status --key-id <key-id>

# Check key state
aws kms describe-key --key-id <key-id> --query 'KeyMetadata.KeyState'
```

**Expected state:** All keys `Enabled`, rotation `true`, no keys `PendingDeletion`.

---

### 4. Dependency and Security Patch Review

**Schedule:** Monthly (second week)

**Purpose:** Review Lambda runtime versions and dependency vulnerabilities.

**Steps:**
1. Run `npm audit` in the project root to check for known vulnerabilities
2. Review AWS Lambda runtime deprecation notices (check [AWS Lambda runtimes page](https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtimes.html))
3. Check for CDK version updates: `npm outdated aws-cdk-lib`
4. If updates are needed: update `package.json`, run tests, deploy to a staging environment first
5. Verify no Lambda functions are using deprecated runtimes: `aws lambda list-functions --query 'Functions[?starts_with(FunctionName, `denial-appeal`)].{Name:FunctionName,Runtime:Runtime}'`

---

### 5. Outcome Tracking and Model Drift Detection

**Schedule:** Monthly (third week)

**Purpose:** Review appeal outcome statistics to detect model drift (declining prediction accuracy).

**Steps:**
1. Query outcomes from the past 30 days via DynamoDB GSI2
2. Calculate viability prediction accuracy: (correct predictions / total outcomes) × 100
3. Compare against the 90-day rolling average — flag if accuracy drops > 5 percentage points
4. Review false positives (predicted success, actual failure) and false negatives separately
5. If drift detected: trigger manual recalibration and investigate whether payer behavior has changed

**Metrics to track:**
- Overall prediction accuracy (target: > 75%)
- False positive rate (predicted pursue, actual denial upheld)
- False negative rate (predicted do-not-pursue, actual overturn on appeal)
- Accuracy by denial category (medical necessity, coding error, timely filing)
- Accuracy by payer

---

### 6. Capacity Planning Review

**Schedule:** Monthly (last week)

**Purpose:** Review usage trends and proactively adjust capacity before hitting limits.

**Steps:**
1. Review Step Functions execution count trend (month-over-month growth rate)
2. Check Lambda concurrent execution high watermark vs. reserved concurrency limit
3. Review Bedrock token consumption vs. quota (RPM and TPM)
4. Check DynamoDB consumed capacity vs. on-demand scaling headroom
5. If growth rate > 20% month-over-month: proactively request quota increases for Textract, Bedrock, and Lambda

**Dashboard query:**
```
# CloudWatch Metrics Insights
SELECT AVG(ConcurrentExecutions) FROM SCHEMA("AWS/Lambda", FunctionName)
WHERE FunctionName LIKE 'denial-appeal%'
GROUP BY FunctionName
ORDER BY AVG() DESC
```
