# Security review

Run on 2026-11-29 with `scripts/security-check.js`, which only reads. Latest result: **83 passed, 16 findings, 0 failed**. Full output is in `docs/evidence/phase-d1/`.

## Controls that passed

| Area | Verified |
| --- | --- |
| Network | The load balancer is internal, its interfaces have no public address and it cannot be reached from the internet. Both tasks' public addresses refuse ports 3000, 80, 443 and 22 |
| Security groups | VPC Link → load balancer (80) → tasks (3000), nothing else inbound. Tasks send only HTTPS |
| API | Every HTTP route needs a Cognito token; a forged staff token gets 401. WebSocket connections go through the authorizer and are not logged. HTTP redirects to HTTPS |
| S3 | All four buckets block public access, are encrypted and have ACLs off. The site bucket answers 403 directly and allows only this CloudFront distribution |
| IAM | 14 roles, no managed policies, no wildcard actions, trusted only by AWS services. `*` resources only where AWS requires it (plus `ecs:ListTasks`, limited by a condition). Access Analyzer: no errors or warnings. Lambda invoke permissions are limited to a source |
| Encryption | The four tables (KMS), both queues, both image repositories and all buckets |
| Audit | CloudTrail logging with recent delivery; log file validation found nothing invalid |
| Secrets | gitleaks over the whole git history: no leaks. No secrets in Lambda, task or build environments. The admin email, user pool id and client id are not in history |
| Sign in | Email cannot be changed, domain check before sign-up, no account enumeration |
| Images | Newest images have no scan findings after `apk upgrade` |

## Findings

| # | Finding | Risk here | Decision and fix |
| --- | --- | --- | --- |
| 1 | The HTTP API address works without CloudFront | Low: the token check and throttling still apply | Accepted. Restricting it needs a custom domain or a secret header checked by the services |
| 2 | The WebSocket token is in the query string | Low to medium: could appear in a client or proxy log | Accepted: browsers cannot set WebSocket headers. Logging is off and tokens last 60 minutes. A one-time connection ticket would remove it |
| 3 | The site sends no HSTS, content type, frame or content security headers | Medium: weaker protection against downgrade and framing | **Fix recommended:** attach CloudFront's managed `SecurityHeadersPolicy`, then add a content security policy |
| 4 | Default CloudFront certificate allows TLS 1.0 | Low: modern browsers use TLS 1.2 or later | Accepted: raising it needs a custom domain and certificate |
| 5 | No AWS WAF | Low for a class project | Accepted for cost. API throttling limits abuse |
| 6 | Bucket policies do not refuse plain HTTP | Low: the buckets are private and AWS tools use HTTPS | **Fix recommended:** deny statements for the object actions when `aws:SecureTransport` is false |
| 7 | No point in time recovery on tables | Data loss would not be recoverable | Accepted: demo data, and teardown deletes it by design. One property per table enables it |
| 8 | ECR tags are mutable | Low: only the build role pushes | Accepted: a pipeline retry pushes the same commit tag. Immutable tags need the build to skip an existing tag |
| 9 | The SNS topic is not KMS encrypted | Low: it carries sales totals and alarm text | Accepted: CloudWatch cannot publish with `alias/aws/sns`; a customer key costs about $1 a month |
| 10 | Containers have a writable root filesystem | Low: non-root user, no shell access enabled | **Fix recommended:** set `ReadonlyRootFilesystem`, after testing |
| 11 | No multi factor authentication, including staff | Medium for staff accounts | Accepted for the demo. A real canteen should require it for staff, which needs extra sign-in screens |
| 12 | No VPC flow logs | Less to investigate with | Accepted for cost |
| 13 | The unused default security group keeps its default rules | None while nothing uses it | Accepted |
| 14 | CloudTrail covers us-east-1 only | Activity in other regions is not in this trail | Accepted: everything is in us-east-1 and the account is shared. Event history still covers 90 days |
| 15 | Trail logs use S3 managed encryption | Low | Accepted for cost |
| 16 | The AWS account id is in the public repository | An identifier, not a credential | Accepted. It is in the plan and early evidence; removing it needs rewriting history |

## Not covered by the script

- **Shared account.** Anyone with enough IAM rights in the account can read or change these resources. Separate accounts are the fix.
- **Deployment identity.** Deployments use another team member's IAM user. Each person should use their own sign-in, ideally with temporary credentials.
- **Trust in the gateway.** The services decode the token without verifying it. This is safe only while the VPC Link is the sole way to the load balancer, which the network checks above confirm.
- **Public history.** Team members' names, college email addresses used as git authors, and test user ids appear in the repository.
