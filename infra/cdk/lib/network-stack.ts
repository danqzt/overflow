import * as cdk from "aws-cdk-lib";
import * as ec2 from "aws-cdk-lib/aws-ec2";
import { Construct } from "constructs";
import { OverflowConfig } from "./config";

export interface NetworkStackProps extends cdk.StackProps {
  config: OverflowConfig;
}

export class NetworkStack extends cdk.Stack {
  public readonly vpc: ec2.Vpc;
  public readonly albSecurityGroup: ec2.SecurityGroup;
  public readonly appSecurityGroup: ec2.SecurityGroup;

  constructor(scope: Construct, id: string, props: NetworkStackProps) {
    super(scope, id, props);

    this.vpc = new ec2.Vpc(this, "Vpc", {
      ipAddresses: ec2.IpAddresses.cidr("10.40.0.0/16"),
      maxAzs: 2,
      natGateways: 1,
      subnetConfiguration: [
        {
          name: "public",
          subnetType: ec2.SubnetType.PUBLIC,
          cidrMask: 24
        },
        {
          name: "private-app",
          subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS,
          cidrMask: 24
        },
        {
          name: "private-data",
          subnetType: ec2.SubnetType.PRIVATE_ISOLATED,
          cidrMask: 24
        }
      ]
    });

    this.albSecurityGroup = new ec2.SecurityGroup(this, "AlbSecurityGroup", {
      vpc: this.vpc,
      allowAllOutbound: true,
      description: "Allow internet traffic to ALB"
    });

    this.albSecurityGroup.addIngressRule(ec2.Peer.anyIpv4(), ec2.Port.tcp(80), "Allow HTTP");
    this.albSecurityGroup.addIngressRule(ec2.Peer.anyIpv4(), ec2.Port.tcp(443), "Allow HTTPS");

    this.appSecurityGroup = new ec2.SecurityGroup(this, "AppSecurityGroup", {
      vpc: this.vpc,
      allowAllOutbound: true,
      description: "Application services in ECS"
    });

    this.appSecurityGroup.addIngressRule(this.albSecurityGroup, ec2.Port.tcp(13000), "webapp from ALB");
    this.appSecurityGroup.addIngressRule(this.albSecurityGroup, ec2.Port.tcp(5000), "gateway from ALB");
    this.appSecurityGroup.addIngressRule(this.albSecurityGroup, ec2.Port.tcp(8080), "keycloak from ALB");

    new cdk.CfnOutput(this, "VpcId", { value: this.vpc.vpcId });
  }
}

