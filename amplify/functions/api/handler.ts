import type { APIGatewayProxyHandlerV2 } from 'aws-lambda';
import { createApi } from './core.js';
import { awsStore } from './store.js';

const store = awsStore({
  accounts: process.env.ACCOUNTS_TABLE!,
  sessions: process.env.SESSIONS_TABLE!,
  bucket: process.env.DATASETS_BUCKET!,
});

export const handler: APIGatewayProxyHandlerV2 = async (event) => {
  // Amplify reemplaza el secreto al arrancar la función, por eso se lee aquí.
  const api = createApi({ store, adminPin: process.env.ADMIN_PIN });
  const { status, body } = await api({
    method: event.requestContext.http.method,
    query: event.queryStringParameters ?? {},
    headers: event.headers,
    body: event.body && event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body,
  });
  return {
    statusCode: status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
    body: JSON.stringify(body),
  };
};
