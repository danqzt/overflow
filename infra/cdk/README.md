# Overflow AWS CDK Starter

This CDK app maps your Aspire services into AWS primitives with a production-friendly baseline:

- ECR repositories for each service image
- ECS Fargate services in private subnets
- RDS PostgreSQL in isolated subnets
- ALB ingress for:
  - `overflow.danqzt.com` -> `webapp`
  - `overflow-api.danqzt.com` -> `gateway`
  - `overflow-id.danqzt.com` -> `keycloak`
- Optional Route53 records and ACM certificate wiring

## Stacks

- `*-network`: VPC, subnets, security groups
- `*-registry`: ECR repositories
- `*-data`: RDS PostgreSQL + Secrets Manager
- `*-compute`: ECS cluster + Fargate services + Cloud Map + ALB ingress + optional DNS

## Prerequisites

- Node.js 20+
- AWS CLI configured
- CDK bootstrapped in target account/region

## Install and validate

```bash
cd infra/cdk
npm install
npm run build
npm run synth
```

## Deploy

```bash
cd infra/cdk
npx cdk bootstrap
npm run deploy
```

## Runtime context

Pass runtime context with `-c` values:

```bash
cd infra/cdk
npm run synth -- \
  -c stage=prod \
  -c hostedZoneDomain=danqzt.com \
  -c hostedZoneId=Z123456789 \
  -c certificateArn=arn:aws:acm:ap-southeast-2:123456789012:certificate/abc-def
```

### Image tags per service

By default every service uses the `latest` ECR tag. Override with context:

```bash
cd infra/cdk
npm run deploy -- \
  -c stage=prod \
  -c imageTags='{"webapp":"sha-123","gateway":"sha-123","keycloak":"26.4"}'
```

## Notes and tradeoffs

- This starter keeps all runtime components on ECS for parity with your current setup.
- `typesense` and `messaging` are modeled as ECS services (operationally simple, not fully managed).
- For lower ops burden later, consider managed replacements (Amazon MQ/OpenSearch).
- `db.t4g.micro` is cost-effective, but ensure app images support ARM64 if you later align compute architecture.

