import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

type NetworkPhase = 'initial-static' | 'opening-sample' | 'post-open';

interface NetworkRecord {
  url: string;
  method: string;
  resourceType: string;
  phase: NetworkPhase;
  initiator: string;
}

interface CdpStackFrame {
  url?: string;
  lineNumber?: number;
  columnNumber?: number;
  functionName?: string;
}

interface CdpInitiator {
  type?: string;
  url?: string;
  lineNumber?: number;
  columnNumber?: number;
  stack?: {
    callFrames?: CdpStackFrame[];
  };
}

interface CdpRequestWillBeSent {
  request: {
    method: string;
    url: string;
  };
  type?: string;
  initiator?: CdpInitiator;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const observationMs = Number(process.env.RVT_VIEWER_NETWORK_IDLE_MS ?? '1500');
const samplePath = resolveSamplePath();

// PER-1158: this test IS the privacy gate — the one automated check
// that the "zero upload" promise in the product actually holds. A
// `test.skip` here used to make the gate disappear silently whenever
// the corpus checkout failed, which is worse than having no gate at
// all because it reads as green. In CI the absence of a sample is a
// hard failure, never a skip; only outside CI (a contributor without
// the corpus checked out locally) does it fall back to a skip.
if (samplePath === null && process.env.CI) {
  throw new Error(
    'Viewer privacy gate: no RVT sample found (checked RVT_VIEWER_SAMPLE and ../_corpus). ' +
      'This test must never silently skip in CI — fix the corpus checkout instead of ignoring this failure.',
  );
}

const EXPECTED_CSP =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' blob:;";

// Only the sample-open test needs a corpus file; `test.skip` at file
// scope would skip every test declared after it, including the two
// below that don't touch `samplePath` at all. Scoping the skip to
// its own describe block keeps the CSP/service-worker and dist-bundle
// checks running even when the corpus isn't checked out.
test.describe('opening a real sample', () => {
  test.skip(
    samplePath === null,
    'Set RVT_VIEWER_SAMPLE or check out phi-ag/rvt under ../_corpus to run the viewer network invariant test.',
  );

  test('opens a sample without external or post-open network requests', async ({ page, baseURL }) => {
    const records: NetworkRecord[] = [];
    let phase: NetworkPhase = 'initial-static';
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Network.enable');
    cdp.on('Network.requestWillBeSent', (event: CdpRequestWillBeSent) => {
      if (!isNetworkUrl(event.request.url)) return;
      records.push({
        url: event.request.url,
        method: event.request.method,
        resourceType: event.type ?? 'unknown',
        phase,
        initiator: describeInitiator(event.initiator),
      });
    });

    // Second, independent layer of enforcement: abort any request
    // that targets a different origin than the page under test,
    // regardless of what the CDP listener above observed. A leak now
    // fails loud (aborted request, broken app state) instead of
    // merely being logged — CDP observation alone could miss a
    // request type it doesn't emit an event for.
    const base = new URL(baseURL ?? 'http://127.0.0.1:4173');
    await page.route('**/*', async (route) => {
      const url = route.request().url();
      if (isNetworkUrl(url) && new URL(url).origin !== base.origin) {
        await route.abort();
        return;
      }
      await route.continue();
    });

    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await expect(page.locator('#status')).toHaveText(/ready/);

    phase = 'opening-sample';
    await page.locator('#file-input').setInputFiles(samplePath!);
    await expect(page.locator('#status')).toHaveText(/loaded/);

    phase = 'post-open';
    await page.waitForTimeout(observationMs);

    const disallowed = records.filter((record) => isDisallowed(record, base));
    expect(disallowed, formatFailure(disallowed, records)).toEqual([]);
  });
});

test('registers no service worker and keeps the pinned CSP', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#status')).toHaveText(/ready/);

  const registrations = await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) return [];
    return (await navigator.serviceWorker.getRegistrations()).map((r) => r.scope);
  });
  expect(registrations, 'a registered service worker could sync in the background after the tab closes').toEqual(
    [],
  );

  const cspContent = await page
    .locator('meta[http-equiv="Content-Security-Policy"]')
    .getAttribute('content');
  expect(cspContent, 'CSP drifted from the pinned policy — connect-src must stay locked down').toBe(
    EXPECTED_CSP,
  );
});

// Documentation links in the shell (privacy posture doc, user guide,
// etc.) are `<a href>` anchors a user clicks explicitly — they don't
// fire an automatic request and are allowed. Anything else pointing
// at a third-party origin in the built bundle is a hard failure: a
// hardcoded CDN font, an analytics SDK, a telemetry beacon.
const ALLOWED_EXTERNAL_ORIGIN_PREFIXES = [
  'https://github.com/',
  // XML/HTML namespace identifiers used by createElementNS and
  // friends (three.js, wasm-bindgen's DOM glue). These are constant
  // strings the DOM API compares against locally — never fetched.
  'http://www.w3.org/',
];
const SCANNABLE_EXTENSIONS = /\.(html|js|mjs|css)$/i;

test('built dist bundle references no un-allowlisted third-party origin', () => {
  const distDir = path.resolve(__dirname, '../dist');
  if (!fs.existsSync(distDir)) {
    if (process.env.CI) {
      throw new Error(
        'viewer/dist is missing in CI — the build step must run before this privacy check, never skip it.',
      );
    }
    test.skip(true, 'Run `npm run build` in viewer/ before this check.');
    return;
  }

  const offenders: string[] = [];
  for (const filePath of walk(distDir)) {
    if (!SCANNABLE_EXTENSIONS.test(filePath)) continue;
    const content = fs.readFileSync(filePath, 'utf8');
    const matches = content.match(/https?:\/\/[^\s"'()<>]+/gi) ?? [];
    for (const match of matches) {
      if (ALLOWED_EXTERNAL_ORIGIN_PREFIXES.some((prefix) => match.startsWith(prefix))) continue;
      offenders.push(`${path.relative(distDir, filePath)}: ${match}`);
    }
  }
  expect(offenders, offenders.join('\n')).toEqual([]);
});

function walk(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walk(full));
    } else {
      files.push(full);
    }
  }
  return files;
}

function resolveSamplePath(): string | null {
  const candidates = [
    process.env.RVT_VIEWER_SAMPLE,
    path.resolve(__dirname, '../../_corpus/examples/Autodesk/racbasicsamplefamily-2024.rfa'),
  ].filter((candidate): candidate is string => Boolean(candidate));

  for (const candidate of candidates) {
    const resolved = path.isAbsolute(candidate) ? candidate : path.resolve(process.cwd(), candidate);
    if (fs.existsSync(resolved)) return resolved;
  }
  return null;
}

function isNetworkUrl(url: string): boolean {
  return /^(https?|wss?):\/\//i.test(url);
}

function isDisallowed(record: NetworkRecord, base: URL): boolean {
  if (record.phase === 'post-open') return true;

  const url = new URL(record.url);
  if (url.origin !== base.origin) return true;

  return !isAllowedStaticRequest(url);
}

function isAllowedStaticRequest(url: URL): boolean {
  if (url.pathname === '/' || url.pathname.endsWith('/index.html')) return true;
  if (url.pathname.endsWith('/favicon.ico')) return true;
  if (!url.pathname.includes('/assets/')) return false;
  return /\.(css|js|mjs|wasm|map)$/i.test(url.pathname);
}

function describeInitiator(initiator: CdpInitiator | undefined): string {
  if (!initiator) return 'unknown';
  const type = initiator.type ?? 'unknown';
  const stackFrame = initiator.stack?.callFrames?.find((frame) => frame.url);
  if (stackFrame) return `${type} ${formatLocation(stackFrame)}`;

  if (initiator.url) {
    return `${type} ${formatLocation({
      url: initiator.url,
      lineNumber: initiator.lineNumber,
      columnNumber: initiator.columnNumber,
    })}`;
  }

  return type;
}

function formatLocation(frame: CdpStackFrame): string {
  const line = typeof frame.lineNumber === 'number' ? frame.lineNumber + 1 : 0;
  const column = typeof frame.columnNumber === 'number' ? frame.columnNumber + 1 : 0;
  const name = frame.functionName ? `${frame.functionName} ` : '';
  return `${name}${frame.url ?? 'unknown'}:${line}:${column}`;
}

function formatFailure(disallowed: NetworkRecord[], allRecords: NetworkRecord[]): string {
  if (disallowed.length === 0) return '';

  const rendered = disallowed.map(
    (record) =>
      `${record.phase} ${record.method} ${record.url} (${record.resourceType}; initiator ${record.initiator})`,
  );
  const context = allRecords.map(
    (record) =>
      `${record.phase} ${record.method} ${record.url} (${record.resourceType}; initiator ${record.initiator})`,
  );
  return [
    'Viewer privacy invariant failed: browser network traffic escaped the allowed static-load window.',
    'Disallowed requests:',
    ...rendered,
    'All observed HTTP/WebSocket requests:',
    ...context,
  ].join('\n');
}
