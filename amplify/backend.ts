import { defineBackend } from '@aws-amplify/backend';
import { Duration, RemovalPolicy } from 'aws-cdk-lib';
import { CfnStage, CorsHttpMethod, HttpApi, HttpMethod } from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import { AttributeType, BillingMode, Table } from 'aws-cdk-lib/aws-dynamodb';
import { BlockPublicAccess, Bucket, BucketEncryption } from 'aws-cdk-lib/aws-s3';
import { api } from './functions/api/resource';

const backend = defineBackend({ api });

// Los datos van en su propia pila y se conservan aunque se borre la aplicación.
const datos = backend.createStack('datos');
const accounts = new Table(datos, 'Cuentas', {
  partitionKey: { name: 'id', type: AttributeType.STRING },
  billingMode: BillingMode.PAY_PER_REQUEST,
  pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
  removalPolicy: RemovalPolicy.RETAIN,
});
const sessions = new Table(datos, 'Sesiones', {
  partitionKey: { name: 'token', type: AttributeType.STRING },
  billingMode: BillingMode.PAY_PER_REQUEST,
  timeToLiveAttribute: 'ttl',
  removalPolicy: RemovalPolicy.DESTROY,
});
// Un archivo JSON por cuenta; las versiones anteriores se guardan 90 días.
const datasets = new Bucket(datos, 'Actividades', {
  versioned: true,
  encryption: BucketEncryption.S3_MANAGED,
  blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
  enforceSSL: true,
  lifecycleRules: [{ noncurrentVersionExpiration: Duration.days(90) }],
  removalPolicy: RemovalPolicy.RETAIN,
});

const fn = backend.api.resources.lambda;
accounts.grantReadWriteData(fn);
sessions.grantReadWriteData(fn);
datasets.grantReadWrite(fn);
backend.api.addEnvironment('ACCOUNTS_TABLE', accounts.tableName);
backend.api.addEnvironment('SESSIONS_TABLE', sessions.tableName);
backend.api.addEnvironment('DATASETS_BUCKET', datasets.bucketName);

const allowOrigins = [
  'https://tuteaventas-web.github.io',
  'http://127.0.0.1:4173',
  'http://localhost:4173',
];
if (process.env.AWS_APP_ID && process.env.AWS_BRANCH) {
  const branch = process.env.AWS_BRANCH.replace(/[^a-zA-Z0-9-]/g, '-').toLowerCase();
  allowOrigins.push(`https://${branch}.${process.env.AWS_APP_ID}.amplifyapp.com`);
}

const apiStack = backend.createStack('api-http');
const http = new HttpApi(apiStack, 'Api', {
  corsPreflight: {
    allowOrigins,
    allowHeaders: ['content-type', 'authorization'],
    allowMethods: [CorsHttpMethod.GET, CorsHttpMethod.POST, CorsHttpMethod.PUT, CorsHttpMethod.DELETE],
    maxAge: Duration.hours(1),
  },
});
http.addRoutes({
  path: '/api/cloud',
  methods: [HttpMethod.GET, HttpMethod.POST, HttpMethod.PUT, HttpMethod.DELETE],
  integration: new HttpLambdaIntegration('Integracion', fn),
});
(http.defaultStage!.node.defaultChild as CfnStage).defaultRouteSettings = {
  throttlingRateLimit: 20,
  throttlingBurstLimit: 40,
};

backend.addOutput({ custom: { apiUrl: `${http.apiEndpoint}/api/cloud` } });
