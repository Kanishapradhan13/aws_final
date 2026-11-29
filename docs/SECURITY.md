# Security review

Run on 2026-11-29 with `scripts/security-check.js`, which only reads. The first review (D1) gave 83 passed and 16 findings. After fixing findings 3, 6 and 10 (D2a): **91 passed, 13 findings, 0 failed**. Output is in `docs/evidence/phase-d1/` and `docs/evidence/phase-d2a/`.

## Controls that passed

| Area | Verified |
| --- | --- |
| Network | The load balancer is internal, its interfaces have no public address and it cannot be reached from the internet. Both tasks' public addresses refuse ports 3000, 80, 443 and 22 |
| Security groups | VPC Link → load balancer (80) → tasks (3000), nothing else inbound. Tasks send only HTTPS |
| API | Every HTTP route needs a Cognito token; a forged staff token gets 401. WebSocket connections go through the authorizer and are not logged. HTTP redirects to HTTPS |
| S3 | All four buckets (five since the photo upload) block public access, are encrypted, have ACLs off and refuse requests that are not HTTPS. The site bucket answers 403 directly and allows only this CloudFront distribution |
| IAM | 14 roles, no managed policies, no wildcard actions, trusted only by AWS services. `*` resources only where AWS requires it (plus `ecs:ListTasks`, limited by a condition). Access Analyzer: no errors or warnings. Lambda invoke permissions are limited to a source |
| Encryption | The four tables (KMS), both queues, both image repositories and all buckets |
| Audit | CloudTrail logging with recent delivery; log file validation found nothing invalid |
| Secrets | gitleaks over the whole git history: no leaks. No secrets in Lambda, task or build environments. The admin email, user pool id and client id are not in history |
| Sign in | Email cannot be changed, domain check before sign-up, no account enumeration |
| Images | Newest images have no scan findings after `apk upgrade` |
| Browser headers | CloudFront adds HSTS, a content security policy, `nosniff`, `DENY` framing and `no-referrer` to every response; a browser run showed the policy blocks nothing the app needs |
| Containers | Read only root filesystem, only `/tmp` writable, non-root user |

## Menu photo upload (added 2026-11-29)

| Area | Control | Shown by |
| --- | --- | --- |
| Bucket | `cafe-menu-images-*`: all public access blocked, AES-256, ACLs off, plain HTTP refused, readable only by this CloudFront distribution under `menu/` | bucket and IAM output; direct read and plain HTTP both 403 |
| Who can upload | Only the `staff` group can get a signed form (student 403, no token 401) | upload test |
| What can be uploaded | The signed policy fixes the key, the content type and 1 byte to 2 MB, for 5 minutes. S3 refused a larger file, another type and another key | upload test |
| Where from | CORS allows POST from the site's address only | upload test |
| IAM | `cafe-menu-task-role` may put and delete objects under `menu/` only; it cannot read or list the bucket or write elsewhere (policy simulator) | bucket and IAM output |
| Stored address | `imageUrl` is accepted only as the item's own `/images/menu/{itemId}.jpg` | unit and upload tests |
| Browser | Photos carry the same security headers as the site, including `nosniff`; the content security policy gained only the bucket's address in `connect-src` | upload test |

Evidence is in `docs/evidence/phase-e-upload/`. A partial run of `security-check.js` afterwards (`20261129-151948Z-security-check.txt`) passed the bucket checks for all five buckets and every IAM role; its CloudTrail validation step did not return, so the later checks did not run, and one CloudFront rule was corrected to expect a redirect on the photo path. Accepted risks:

- **File contents are not inspected.** S3 checks the declared type and the size, not the bytes. Only staff can upload, the object is always served as the declared image type with `nosniff`, and nothing runs it.
- **A signed form can be reused until it expires** (5 minutes), for the same key only.
- The CORS rule is not access control: a request sent without a browser still needs a valid signed form.

## Findings

| # | Finding | Risk here | Decision and fix |
| --- | --- | --- | --- |
| 1 | The HTTP API address works without CloudFront | Low: the token check and throttling still apply | Accepted. Restricting it needs a custom domain or a secret header checked by the services |
| 2 | The WebSocket token is in the query string | Low to medium: could appear in a client or proxy log | Accepted: browsers cannot set WebSocket headers. Logging is off and tokens last 60 minutes. A one-time connection ticket would remove it |
| 3 | ~~The site sends no HSTS, content type, frame or content security headers~~ | Was medium | **Fixed in D2a.** A CloudFront response headers policy (`cafe-security-headers`) on both behaviours |
| 4 | Default CloudFront certificate allows TLS 1.0 | Low: modern browsers use TLS 1.2 or later | Accepted: raising it needs a custom domain and certificate |
| 5 | No AWS WAF | Low for a class project | Accepted for cost. API throttling limits abuse |
| 6 | ~~Bucket policies do not refuse plain HTTP~~ | Was low | **Fixed in D2a.** Each bucket denies the object, list and ACL read actions when `aws:SecureTransport` is false. The actions are listed one by one, in line with the project rule against wildcard actions, so bucket management calls are not covered |
| 7 | No point in time recovery on tables | Data loss would not be recoverable | Accepted: demo data, and teardown deletes it by design. One property per table enables it |
| 8 | ECR tags are mutable | Low: only the build role pushes | Accepted: a pipeline retry pushes the same commit tag. Immutable tags need the build to skip an existing tag |
| 9 | The SNS topic is not KMS encrypted | Low: it carries sales totals and alarm text | Accepted: CloudWatch cannot publish with `alias/aws/sns`; a customer key costs about $1 a month |
| 10 | ~~Containers have a writable root filesystem~~ | Was low | **Fixed in D2a.** `ReadonlyRootFilesystem` with a volume at `/tmp`; the services log what they can write at start up |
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
