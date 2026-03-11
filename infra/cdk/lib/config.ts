import * as cdk from "aws-cdk-lib";

export type ServiceName =
  | "webapp"
  | "gateway"
  | "keycloak"
  | "question-svc"
  | "profile-svc"
  | "search-svc"
  | "stat-svc"
  | "vote-svc"
  | "typesense"
  | "messaging";

export interface DomainConfig {
  webapp: string;
  gateway: string;
  keycloak: string;
}

export interface OverflowConfig {
  projectName: string;
  stage: string;
  hostedZoneDomain?: string;
  hostedZoneId?: string;
  certificateArn?: string;
  domains: DomainConfig;
  serviceNames: ServiceName[];
}

const defaultServiceNames: ServiceName[] = [
  "webapp",
  "gateway",
  "keycloak",
  "question-svc",
  "profile-svc",
  "search-svc",
  "stat-svc",
  "vote-svc",
  "typesense",
  "messaging"
];

export function loadConfig(app: cdk.App): OverflowConfig {
  const projectName = app.node.tryGetContext("projectName") ?? "overflow";
  const stage = app.node.tryGetContext("stage") ?? "dev";

  const domainsFromContext = app.node.tryGetContext("domains") ?? {};

  return {
    projectName,
    stage,
    hostedZoneDomain: app.node.tryGetContext("hostedZoneDomain"),
    hostedZoneId: app.node.tryGetContext("hostedZoneId"),
    certificateArn: app.node.tryGetContext("certificateArn"),
    domains: {
      webapp: domainsFromContext.webapp ?? "overflow.danqzt.com",
      gateway: domainsFromContext.gateway ?? "overflow-api.danqzt.com",
      keycloak: domainsFromContext.keycloak ?? "overflow-id.danqzt.com"
    },
    serviceNames: defaultServiceNames
  };
}

