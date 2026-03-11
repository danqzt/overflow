import * as cdk from "aws-cdk-lib";
import * as acm from "aws-cdk-lib/aws-certificatemanager";
import * as ec2 from "aws-cdk-lib/aws-ec2";
import * as ecr from "aws-cdk-lib/aws-ecr";
import * as ecs from "aws-cdk-lib/aws-ecs";
import * as elbv2 from "aws-cdk-lib/aws-elasticloadbalancingv2";
import * as logs from "aws-cdk-lib/aws-logs";
import * as rds from "aws-cdk-lib/aws-rds";
import * as route53 from "aws-cdk-lib/aws-route53";
import * as targets from "aws-cdk-lib/aws-route53-targets";
import * as secretsmanager from "aws-cdk-lib/aws-secretsmanager";
import * as servicediscovery from "aws-cdk-lib/aws-servicediscovery";
import { Construct } from "constructs";
import { OverflowConfig, ServiceName } from "./config";

export interface ComputeStackProps extends cdk.StackProps {
  config: OverflowConfig;
  vpc: ec2.Vpc;
  albSecurityGroup: ec2.SecurityGroup;
  appSecurityGroup: ec2.SecurityGroup;
  repositories: Record<ServiceName, ecr.Repository>;
  dbSecret: secretsmanager.ISecret;
  dbInstance: rds.DatabaseInstance;
}

export class ComputeStack extends cdk.Stack {
  public readonly cluster: ecs.Cluster;
  public readonly services: Record<ServiceName, ecs.FargateService>;

  constructor(scope: Construct, id: string, props: ComputeStackProps) {
    super(scope, id, props);

    this.cluster = new ecs.Cluster(this, "Cluster", {
      vpc: props.vpc,
      containerInsights: true
    });

    this.cluster.addDefaultCloudMapNamespace({
      name: `${props.config.projectName}.local`
    });

    const logGroup = new logs.LogGroup(this, "AppLogGroup", {
      logGroupName: `/ecs/${props.config.projectName}/${props.config.stage}`,
      retention: logs.RetentionDays.ONE_MONTH,
      removalPolicy: cdk.RemovalPolicy.DESTROY
    });

    const imageTags = (this.node.tryGetContext("imageTags") ?? {}) as Record<string, string>;

    this.services = {} as Record<ServiceName, ecs.FargateService>;

    const serviceDefinitions: Array<{ name: ServiceName; port: number }> = [
      { name: "webapp", port: 13000 },
      { name: "gateway", port: 5000 },
      { name: "keycloak", port: 8080 },
      { name: "question-svc", port: 8080 },
      { name: "profile-svc", port: 8080 },
      { name: "search-svc", port: 8080 },
      { name: "stat-svc", port: 8080 },
      { name: "vote-svc", port: 8080 },
      { name: "typesense", port: 8108 },
      { name: "messaging", port: 5672 }
    ];

    for (const definition of serviceDefinitions) {
      const taskDefinition = new ecs.FargateTaskDefinition(this, `${toId(definition.name)}TaskDef`, {
        cpu: 512,
        memoryLimitMiB: 1024
      });

      const repository = props.repositories[definition.name];
      if (taskDefinition.executionRole) {
        repository.grantPull(taskDefinition.executionRole);
      }

      const container = taskDefinition.addContainer(`${toId(definition.name)}Container`, {
        image: ecs.ContainerImage.fromEcrRepository(repository, imageTags[definition.name] ?? "latest"),
        logging: ecs.LogDrivers.awsLogs({ logGroup, streamPrefix: definition.name }),
        environment: {
          ASPNETCORE_URLS: `http://+:${definition.port}`,
          DOTNET_ENVIRONMENT: props.config.stage,
          ConnectionStrings__postgres: `Host=${props.dbInstance.dbInstanceEndpointAddress};Port=5432;Database=postgres;Username=postgres;Password={{resolve:secretsmanager:${props.dbSecret.secretArn}:SecretString:password}}`
        },
        secrets: {
          POSTGRES_PASSWORD: ecs.Secret.fromSecretsManager(props.dbSecret, "password")
        }
      });

      container.addPortMappings({ containerPort: definition.port });

      const service = new ecs.FargateService(this, `${toId(definition.name)}Service`, {
        cluster: this.cluster,
        taskDefinition,
        desiredCount: 1,
        assignPublicIp: false,
        securityGroups: [props.appSecurityGroup],
        cloudMapOptions: {
          name: definition.name,
          dnsRecordType: servicediscovery.DnsRecordType.A,
          dnsTtl: cdk.Duration.seconds(30)
        }
      });

      this.services[definition.name] = service;
      new cdk.CfnOutput(this, `${toId(definition.name)}ServiceName`, { value: service.serviceName });
    }

    const alb = new elbv2.ApplicationLoadBalancer(this, "Alb", {
      vpc: props.vpc,
      internetFacing: true,
      securityGroup: props.albSecurityGroup,
      vpcSubnets: { subnetType: ec2.SubnetType.PUBLIC }
    });

    const webappTg = new elbv2.ApplicationTargetGroup(this, "WebappTg", {
      vpc: props.vpc,
      targetType: elbv2.TargetType.IP,
      protocol: elbv2.ApplicationProtocol.HTTP,
      port: 13000,
      healthCheck: { path: "/", healthyHttpCodes: "200-399" }
    });
    this.services["webapp"].attachToApplicationTargetGroup(webappTg);

    const gatewayTg = new elbv2.ApplicationTargetGroup(this, "GatewayTg", {
      vpc: props.vpc,
      targetType: elbv2.TargetType.IP,
      protocol: elbv2.ApplicationProtocol.HTTP,
      port: 5000,
      healthCheck: { path: "/", healthyHttpCodes: "200-499" }
    });
    this.services["gateway"].attachToApplicationTargetGroup(gatewayTg);

    const keycloakTg = new elbv2.ApplicationTargetGroup(this, "KeycloakTg", {
      vpc: props.vpc,
      targetType: elbv2.TargetType.IP,
      protocol: elbv2.ApplicationProtocol.HTTP,
      port: 8080,
      healthCheck: { path: "/", healthyHttpCodes: "200-399" }
    });
    this.services["keycloak"].attachToApplicationTargetGroup(keycloakTg);

    const httpListener = alb.addListener("HttpListener", { port: 80, open: true });

    if (props.config.certificateArn) {
      const certificate = acm.Certificate.fromCertificateArn(this, "Certificate", props.config.certificateArn);
      const httpsListener = alb.addListener("HttpsListener", {
        port: 443,
        open: true,
        certificates: [certificate]
      });

      httpsListener.addTargetGroups("WebappHttps", {
        priority: 10,
        conditions: [elbv2.ListenerCondition.hostHeaders([props.config.domains.webapp])],
        targetGroups: [webappTg]
      });
      httpsListener.addTargetGroups("GatewayHttps", {
        priority: 20,
        conditions: [elbv2.ListenerCondition.hostHeaders([props.config.domains.gateway])],
        targetGroups: [gatewayTg]
      });
      httpsListener.addTargetGroups("KeycloakHttps", {
        priority: 30,
        conditions: [elbv2.ListenerCondition.hostHeaders([props.config.domains.keycloak])],
        targetGroups: [keycloakTg]
      });

      httpListener.addAction("HttpToHttps", {
        action: elbv2.ListenerAction.redirect({ protocol: "HTTPS", port: "443", permanent: true })
      });
    } else {
      httpListener.addAction("HttpDefault", {
        action: elbv2.ListenerAction.forward([webappTg])
      });

      httpListener.addTargetGroups("WebappHttp", {
        priority: 10,
        conditions: [elbv2.ListenerCondition.hostHeaders([props.config.domains.webapp])],
        targetGroups: [webappTg]
      });
      httpListener.addTargetGroups("GatewayHttp", {
        priority: 20,
        conditions: [elbv2.ListenerCondition.hostHeaders([props.config.domains.gateway])],
        targetGroups: [gatewayTg]
      });
      httpListener.addTargetGroups("KeycloakHttp", {
        priority: 30,
        conditions: [elbv2.ListenerCondition.hostHeaders([props.config.domains.keycloak])],
        targetGroups: [keycloakTg]
      });
    }

    if (props.config.hostedZoneDomain && props.config.hostedZoneId) {
      const zone = route53.HostedZone.fromHostedZoneAttributes(this, "HostedZone", {
        hostedZoneId: props.config.hostedZoneId,
        zoneName: props.config.hostedZoneDomain
      });

      new route53.ARecord(this, "WebappAlias", {
        zone,
        recordName: props.config.domains.webapp,
        target: route53.RecordTarget.fromAlias(new targets.LoadBalancerTarget(alb))
      });
      new route53.ARecord(this, "GatewayAlias", {
        zone,
        recordName: props.config.domains.gateway,
        target: route53.RecordTarget.fromAlias(new targets.LoadBalancerTarget(alb))
      });
      new route53.ARecord(this, "KeycloakAlias", {
        zone,
        recordName: props.config.domains.keycloak,
        target: route53.RecordTarget.fromAlias(new targets.LoadBalancerTarget(alb))
      });
    }

    new cdk.CfnOutput(this, "AlbDnsName", { value: alb.loadBalancerDnsName });
  }
}

function toId(name: string): string {
  return name
    .split("-")
    .map((x) => x.charAt(0).toUpperCase() + x.slice(1))
    .join("");
}
