import { readFileSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import Ajv, { type ValidateFunction } from 'ajv';
import addFormats from 'ajv-formats';
import SwaggerParser from '@apidevtools/swagger-parser';
import { createApp, loadOpenApi, promoteAdminByEmail } from '../src/app.js';
import { loadConfig, type Config } from '../src/config.js';
import { createPool, migrate, type Pool } from '../src/db.js';
import { MemoryMailer, type MailMessage, type Mailer } from '../src/mailer.js';

export interface TestClock {
  (): Date;
  advance(ms: number): void;
  set(iso: string): void;
}

export function createClock(start = '2026-01-15T12:00:00.000Z'): TestClock {
  let current = new Date(start).getTime();
  const fn = (() => new Date(current)) as TestClock;
  fn.advance = (ms: number) => {
    current += ms;
  };
  fn.set = (iso: string) => {
    current = new Date(iso).getTime();
  };
  return fn;
}

export interface RequestOptions {
  token?: string;
  body?: unknown;
  headers?: Record<string, string>;
  rawBody?: string;
}

export interface ApiResponse {
  status: number;
  headers: Headers;
  body: any;
  text: string;
}

export interface TestServer {
  baseUrl: string;
  pool: Pool;
  config: Config;
  mailer: MemoryMailer;
  clock: TestClock;
  request(method: string, urlPath: string, options?: RequestOptions): Promise<ApiResponse>;
}

function readDbUrl(): string {
  if (process.env.TEST_DATABASE_URL) return process.env.TEST_DATABASE_URL;
  const file = path.resolve('.test-db.json');
  const parsed = JSON.parse(readFileSync(file, 'utf8')) as { url: string };
  return parsed.url;
}

let sharedPool: Pool | null = null;
let migrated = false;
let openapiDoc: any = null;
let validator: Ajv | null = null;
const validatorCache = new Map<string, ValidateFunction>();

export async function getPool(): Promise<Pool> {
  if (!sharedPool) {
    sharedPool = createPool(readDbUrl());
  }
  if (!migrated) {
    await migrate(sharedPool);
    migrated = true;
  }
  return sharedPool;
}

async function getOpenApi(): Promise<{ doc: any; ajv: Ajv }> {
  if (!openapiDoc) {
    const config = loadConfig({});
    openapiDoc = await SwaggerParser.dereference(config.openapiPath);
  }
  if (!validator) {
    validator = new Ajv({ strict: false, allErrors: true });
    addFormats(validator);
  }
  return { doc: openapiDoc, ajv: validator };
}

function matchTemplate(template: string, actualPath: string): boolean {
  const t = template.split('/');
  const a = actualPath.split('/');
  if (t.length !== a.length) return false;
  return t.every((segment, index) => segment.startsWith('{') || segment === a[index]);
}

function compiledValidator(ajv: Ajv, schema: any, key: string): ValidateFunction {
  const existing = validatorCache.get(key);
  if (existing) return existing;
  // Strip OpenAPI-only keywords that Ajv's strict mode might reject.
  const clone = JSON.parse(JSON.stringify(schema));
  const validate = ajv.compile(clone);
  validatorCache.set(key, validate);
  return validate;
}

async function validateResponse(method: string, rawPath: string, status: number, body: unknown): Promise<void> {
  const { doc, ajv } = await getOpenApi();
  const actualPath = rawPath.split('?')[0];
  let template: string | undefined;
  for (const candidate of Object.keys(doc.paths)) {
    if (matchTemplate(candidate, actualPath)) {
      template = candidate;
      break;
    }
  }
  if (!template) {
    if (status >= 400) {
      const validate = compiledValidator(ajv, doc.components.schemas.Problem, 'components.Problem');
      if (!validate(body)) {
        throw new Error(`Unvalidated error response for ${method} ${rawPath}: ${ajv.errorsText(validate.errors)}`);
      }
      return;
    }
    throw new Error(`No OpenAPI path matches ${actualPath} (returned ${status})`);
  }
  const operation = doc.paths[template][method.toLowerCase()];
  if (!operation) throw new Error(`No OpenAPI operation for ${method} ${template}`);
  const responses = operation.responses ?? {};
  const response = responses[String(status)] ?? responses.default ?? responses['4XX'];
  if (!response) throw new Error(`Status ${status} not documented for ${method} ${template}`);
  const content = response.content;
  if (status === 204) {
    if (body !== undefined) throw new Error(`Expected no body for ${method} ${template} 204`);
    return;
  }
  if (!content) {
    if (body !== undefined) throw new Error(`No content schema documented for ${method} ${template} ${status}`);
    return;
  }
  const media = content['application/json'] ?? content['application/problem+json'] ?? Object.values(content)[0];
  const schema = (media as { schema?: any } | undefined)?.schema;
  if (!schema) {
    if (body !== undefined) throw new Error(`No schema documented for ${method} ${template} ${status}`);
    return;
  }
  if (body === undefined) throw new Error(`Expected a body for ${method} ${template} ${status}`);
  const validate = compiledValidator(ajv, schema, `${method} ${template} ${status}`);
  if (!validate(body)) {
    throw new Error(
      `Response failed OpenAPI validation for ${method} ${template} ${status}: ${ajv.errorsText(validate.errors)} | body=${JSON.stringify(body)}`,
    );
  }
}

const ALL_TABLES =
  'users, sessions, api_tokens, email_tokens, otp_challenges, companies, company_members, jobs, reports, saved_jobs, candidate_profiles, applications, job_events';

export async function resetDatabase(pool: Pool): Promise<void> {
  await pool.query(`TRUNCATE TABLE ${ALL_TABLES} RESTART IDENTITY CASCADE`);
}

export interface ServerOptions {
  env?: Record<string, string>;
  clock?: TestClock;
  reset?: boolean;
  mailer?: Mailer;
  fetchImpl?: typeof fetch;
}

export async function withServer(
  fn: (server: TestServer) => Promise<void>,
  options: ServerOptions = {},
): Promise<void> {
  const pool = await getPool();
  if (options.reset !== false) await resetDatabase(pool);
  const clock = options.clock ?? createClock();
  const config = loadConfig({
    RATE_LIMIT_ENABLED: 'false',
    DOCS_ENABLED: 'true',
    ...options.env,
  });
  const mailer = (options.mailer ?? new MemoryMailer()) as MemoryMailer;
  const openapi = loadOpenApi(config);
  if (config.adminEmail) {
    await promoteAdminByEmail(pool, config.adminEmail, clock());
  }
  const app = createApp({ pool, config, mailer, now: clock, openapi, fetchImpl: options.fetchImpl });
  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  const testServer: TestServer = {
    baseUrl,
    pool,
    config,
    mailer,
    clock,
    async request(method, urlPath, opts = {}): Promise<ApiResponse> {
      const headers: Record<string, string> = { ...(opts.headers ?? {}) };
      if (opts.token) headers.authorization = `Bearer ${opts.token}`;
      let payload: string | undefined;
      if (opts.rawBody !== undefined) {
        payload = opts.rawBody;
        headers['content-type'] ??= 'application/json';
      } else if (opts.body !== undefined) {
        payload = JSON.stringify(opts.body);
        headers['content-type'] ??= 'application/json';
      }
      const res = await fetch(`${baseUrl}${urlPath}`, { method, headers, body: payload });
      const text = await res.text();
      let body: unknown;
      const contentType = res.headers.get('content-type') ?? '';
      if (text.length > 0 && contentType.includes('json')) {
        body = JSON.parse(text);
        await validateResponse(method, urlPath, res.status, body);
      }
      return { status: res.status, headers: res.headers, body, text };
    },
  };

  try {
    await fn(testServer);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

export function tokenFromMail(mail: MailMessage): string {
  const match = /token: (\S+)/i.exec(mail.text);
  if (!match) throw new Error(`No token found in mail: ${mail.text}`);
  return match[1];
}

export function codeFromMail(mail: MailMessage): string {
  const match = /\b(\d{6})\b/.exec(mail.text);
  if (!match) throw new Error(`No 6-digit code found in mail: ${mail.text}`);
  return match[1];
}

export function lastMailTo(server: TestServer, email: string): MailMessage {
  const matches = server.mailer.outbox.filter((m) => m.to.toLowerCase() === email.toLowerCase());
  if (matches.length === 0) throw new Error(`No mail sent to ${email}`);
  return matches[matches.length - 1];
}

export interface TestUser {
  id: string;
  email: string;
  token: string;
  refresh_token: string;
  password: string;
}

export async function registerUser(
  server: TestServer,
  email: string,
  password = 'password123',
): Promise<TestUser> {
  const res = await server.request('POST', '/v1/auth/register', { body: { email, password } });
  if (res.status !== 202) throw new Error(`register failed: ${res.status} ${JSON.stringify(res.body)}`);
  const challengeToken = res.body.challenge_token as string;
  const code = codeFromMail(lastMailTo(server, email.toLowerCase()));
  const verified = await server.request('POST', '/v1/auth/otp/verify', {
    body: { challenge_token: challengeToken, code },
  });
  if (verified.status !== 200) {
    throw new Error(`register verification failed: ${verified.status} ${JSON.stringify(verified.body)}`);
  }
  return {
    id: verified.body.user.id,
    email,
    token: verified.body.tokens.access_token,
    refresh_token: verified.body.tokens.refresh_token,
    password,
  };
}

export async function loginUser(
  server: TestServer,
  email: string,
  password = 'password123',
): Promise<TestUser> {
  const res = await server.request('POST', '/v1/auth/login', { body: { email, password } });
  if (res.status !== 202) throw new Error(`login failed: ${res.status} ${JSON.stringify(res.body)}`);
  const challengeToken = res.body.challenge_token as string;
  const code = codeFromMail(lastMailTo(server, email.toLowerCase()));
  const verified = await server.request('POST', '/v1/auth/otp/verify', {
    body: { challenge_token: challengeToken, code },
  });
  if (verified.status !== 200) {
    throw new Error(`login verification failed: ${verified.status} ${JSON.stringify(verified.body)}`);
  }
  return {
    id: verified.body.user.id,
    email,
    token: verified.body.tokens.access_token,
    refresh_token: verified.body.tokens.refresh_token,
    password,
  };
}

export async function createCompany(server: TestServer, token: string, name = 'Acme Remote'): Promise<any> {
  const res = await server.request('POST', '/v1/companies', {
    token,
    body: { name, website: 'https://acme.example', logo_url: 'https://acme.example/logo.png' },
  });
  if (res.status !== 201) throw new Error(`createCompany failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
}

export interface JobOverrides {
  title?: string;
  description?: string;
  remote_type?: string;
  employment_type?: string;
  apply_url?: string;
  apply_email?: string;
  location_restriction?: string;
  salary?: Record<string, unknown> | null;
  seniority?: string;
  tags?: string[];
  status?: string;
  expires_at?: string;
  [key: string]: unknown;
}

export async function createJob(
  server: TestServer,
  token: string,
  companyId: string,
  overrides: JobOverrides = {},
): Promise<any> {
  const payload: Record<string, unknown> = {
    title: 'Senior TypeScript Engineer',
    description: 'Build open-source remote hiring infrastructure with TypeScript and PostgreSQL.',
    remote_type: 'fully_remote',
    employment_type: 'full_time',
    apply_url: 'https://acme.example/jobs/1/apply',
    tags: ['typescript', 'postgresql'],
    status: 'published',
    ...overrides,
  };
  for (const key of Object.keys(payload)) {
    if (payload[key] === undefined) delete payload[key];
  }
  const res = await server.request('POST', `/v1/companies/${companyId}/jobs`, { token, body: payload });
  if (res.status !== 201) throw new Error(`createJob failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body;
}

export async function makeAdmin(server: TestServer, user: TestUser): Promise<void> {
  await promoteAdminByEmail(server.pool, user.email, server.clock());
}
