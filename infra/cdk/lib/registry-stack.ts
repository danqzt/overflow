import * as cdk from "aws-cdk-lib";
import * as ecr from "aws-cdk-lib/aws-ecr";
import { Construct } from "constructs";
import { OverflowConfig, ServiceName } from "./config";

export interface RegistryStackProps extends cdk.StackProps {
  config: OverflowConfig;
}

export class RegistryStack extends cdk.Stack {
  public readonly repositories: Record<ServiceName, ecr.Repository>;

  constructor(scope: Construct, id: string, props: RegistryStackProps) {
    super(scope, id, props);

    this.repositories = {} as Record<ServiceName, ecr.Repository>;

    for (const serviceName of props.config.serviceNames) {
      const repository = new ecr.Repository(this, `${toId(serviceName)}Repo`, {
        repositoryName: `${props.config.projectName}/${serviceName}`,
        imageScanOnPush: true,
        lifecycleRules: [{ maxImageCount: 25 }],
        removalPolicy: cdk.RemovalPolicy.RETAIN
      });

      this.repositories[serviceName] = repository;
      new cdk.CfnOutput(this, `${toId(serviceName)}RepoUri`, { value: repository.repositoryUri });
    }
  }
}

function toId(name: string): string {
  return name
    .split("-")
    .map((x) => x.charAt(0).toUpperCase() + x.slice(1))
    .join("");
}

