import { defineFunction, secret } from '@aws-amplify/backend';

export const api = defineFunction({
  name: 'mi-dia-api',
  entry: './handler.ts',
  runtime: 22,
  timeoutSeconds: 20,
  memoryMB: 512,
  // PIN inicial del administrador. Se define en la consola de Amplify, nunca en el código.
  environment: { ADMIN_PIN: secret('ADMIN_PIN') },
});
