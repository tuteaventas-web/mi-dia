// @ts-nocheck: los módulos compartidos son JavaScript.
import postgres from 'npm:postgres@3.4.7';
import { createApi } from './core.js';
import { postgresStore } from './store.js';

const sql = postgres(Deno.env.get('SUPABASE_DB_URL'), { prepare: false, max: 2, idle_timeout: 20, connect_timeout: 10 });
const store = postgresStore(sql);
const origins = new Set(['https://tuteaventas-web.github.io', 'http://127.0.0.1:4173', 'http://localhost:4173']);

Deno.serve(async (req) => {
  const origin = req.headers.get('origin') ?? '';
  const headers = {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'access-control-allow-origin': origins.has(origin) ? origin : 'https://tuteaventas-web.github.io',
    'access-control-allow-headers': 'content-type,authorization',
    'access-control-allow-methods': 'GET,POST,PUT,DELETE,OPTIONS',
    'access-control-max-age': '3600',
    vary: 'Origin',
  };
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  const api = createApi({ store, adminPin: Deno.env.get('MI_DIA_ADMIN_PIN') });
  const { status, body } = await api({
    method: req.method,
    query: Object.fromEntries(new URL(req.url).searchParams),
    headers: { authorization: req.headers.get('authorization') ?? '' },
    body: (await req.text()) || undefined,
  });
  return new Response(JSON.stringify(body), { status, headers });
});
