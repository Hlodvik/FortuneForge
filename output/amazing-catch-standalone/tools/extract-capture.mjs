import { createHash } from 'node:crypto';
import { lstat, mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const mimeExtensions = new Map([
  ['text/html', '.html'], ['application/xhtml+xml', '.html'],
  ['text/javascript', '.js'], ['application/javascript', '.js'],
  ['application/ecmascript', '.js'], ['text/css', '.css'],
  ['application/json', '.json'], ['application/wasm', '.wasm'],
  ['image/png', '.png'], ['image/jpeg', '.jpg'], ['image/webp', '.webp'],
  ['image/avif', '.avif'], ['image/svg+xml', '.svg'], ['image/gif', '.gif'],
  ['image/ktx2', '.ktx2'], ['image/ktx', '.ktx'],
  ['audio/ogg', '.ogg'], ['application/ogg', '.ogg'], ['audio/mpeg', '.mp3'],
  ['audio/wav', '.wav'], ['audio/x-wav', '.wav'], ['audio/mp4', '.m4a'],
  ['video/mp4', '.mp4'], ['video/webm', '.webm'],
  ['font/woff', '.woff'], ['font/woff2', '.woff2'], ['font/ttf', '.ttf'],
  ['application/font-woff', '.woff'], ['text/plain', '.txt'],
]);
const captureStates = new Set(['captured', 'unavailable', 'not_requested', 'not_exposed']);
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const fail = message => { throw new Error(message); };

function sourceUrl(event) {
  const value = typeof event?.url === 'string' ? event.url : event?.url?.url;
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') fail('A network event has an invalid URL.');
  let parsed;
  try { parsed = new URL(value); } catch { fail('A network event has an invalid absolute URL.'); }
  let protocol = parsed.protocol;
  if (protocol === 'blob:') {
    try { protocol = new URL(parsed.pathname).protocol; }
    catch { fail('A captured blob URL must identify an HTTP(S) creator origin.'); }
  }
  if (!['http:', 'https:'].includes(protocol))
    fail('Only captured HTTP(S) resources and their blob URLs are supported.');
  return value;
}

function extension(mediaType, url) {
  const mime = mediaType?.split(';', 1)[0].trim().toLowerCase();
  if (mimeExtensions.has(mime)) return mimeExtensions.get(mime);
  if (mime?.endsWith('+json')) return '.json';
  if (url !== null) {
    const suffix = path.posix.extname(new URL(url).pathname).toLowerCase();
    if (/^\.[a-z0-9]{1,8}$/.test(suffix)) return suffix;
  }
  return '.bin';
}

function verifyBody(body) {
  if (!isObject(body) || !captureStates.has(body.state)) fail('An invalid response body state was supplied.');
  if (body.state !== 'captured') return null;
  if (body.encoding !== 'base64' || typeof body.content !== 'string'
      || !Number.isSafeInteger(body.bytes) || body.bytes < 0
      || !/^[a-f0-9]{64}$/.test(body.sha256 ?? '')
      || typeof body.representation !== 'string' || body.representation.length === 0
      || (body.media_type !== null && typeof body.media_type !== 'string')
      || typeof body.redacted !== 'boolean') fail('Captured body metadata is invalid.');
  const bytes = Buffer.from(body.content, 'base64');
  if (bytes.toString('base64') !== body.content) fail('Captured response does not contain canonical base64.');
  if (bytes.length !== body.bytes) fail('Captured response byte length does not match its retained metadata.');
  if (sha256(bytes) !== body.sha256) fail('Captured response SHA-256 does not match its retained metadata.');
  return bytes;
}

function addUnique(map, key, value, label) {
  if (map.has(key)) fail(`Ambiguous ${label}: ${String(key)}.`);
  if (map instanceof Set) map.add(key);
  else map.set(key, value);
}

function bodyMetadata(body) {
  const { state } = body;
  if (state === 'captured') return {
    state, sha256: body.sha256, bytes: body.bytes, representation: body.representation,
    mediaType: body.media_type, redacted: body.redacted,
  };
  return {
    state,
    ...(typeof body.reason === 'string' ? { reason: body.reason } : {}),
    ...(typeof body.message === 'string' ? { message: body.message } : {}),
  };
}

/** Plan and verify all retained bytes before creating any output. */
export function prepareCapture(bundle) {
  if (!isObject(bundle) || !Array.isArray(bundle.records) || bundle.records.length === 0)
    fail('Expected a REA Evidence bundle with a nonempty records array.');
  const files = new Map();
  const resources = [];
  const captures = [];
  const gameDocumentCandidates = [];
  const seenEvidence = new Set();
  let ignoredRecords = 0;
  for (const record of bundle.records) {
    if (!isObject(record)) fail('Evidence records must be objects.');
    if (record.operation !== 'capture_browser_scenario') { ignoredRecords++; continue; }
    if (!/^ev_[a-f0-9]{64}$/.test(record.evidence_id ?? '')) fail('Invalid capture Evidence ID.');
    addUnique(seenEvidence, record.evidence_id, true, 'Evidence ID');
    const result = record.normalized_result;
    if (!isObject(result) || !isObject(result.events) || !Array.isArray(result.events.items))
      fail('The capture has no retained network event array.');
    const requests = new Map();
    const responses = new Map();
    const responseSequences = new Map();
    const contents = new Map();
    const sequences = new Set();
    for (const event of result.events.items) {
      if (!isObject(event) || !Number.isSafeInteger(event.sequence) || event.sequence < 1)
        fail('Invalid capture event sequence.');
      addUnique(sequences, event.sequence, true, 'event sequence');
      if (['request', 'response', 'network-content'].includes(event.kind)
          && (typeof event.transaction_id !== 'string' || event.transaction_id.length === 0))
        fail('A network event has no transaction ID.');
      if (event.kind === 'request') addUnique(requests, event.transaction_id, event, 'request transaction');
      if (event.kind === 'response') {
        if (!Number.isInteger(event.status) || event.status < 100 || event.status > 999)
          fail('A response status is invalid.');
        addUnique(responses, event.transaction_id, event, 'response transaction');
        responseSequences.set(event.sequence, event);
      }
      if (event.kind === 'network-content' && event.phase === 'response')
        addUnique(contents, event.transaction_id, event, 'response content transaction');
    }
    captures.push({
      evidenceId: record.evidence_id,
      completeness: result.completeness ?? null,
      droppedEvents: result.events.dropped ?? null,
      browserCleanup: result.browser?.cleanup ?? null,
      limitations: Array.isArray(record.limitations) ? record.limitations : [],
    });
    const transactionIds = new Set([...requests.keys(), ...responses.keys(), ...contents.keys()]);
    for (const transactionId of transactionIds) {
      const request = requests.get(transactionId);
      const response = responses.get(transactionId);
      const content = contents.get(transactionId);
      if (content) {
        const linked = responseSequences.get(content.source_event_sequence);
        if (linked && linked.transaction_id !== transactionId) fail('Response content refers to another transaction.');
        if (response && linked !== response) fail('Response content refers to an inconsistent event sequence.');
      }
      const url = sourceUrl(request ?? response);
      const body = content?.body ?? { state: 'unavailable', reason: 'response-content-not-retained' };
      const bytes = verifyBody(body);
      const resource = {
        evidenceId: record.evidence_id, transactionId,
        url, method: request?.method ?? response?.method ?? null,
        status: response?.status ?? null,
        resourceType: request?.resource_type ?? response?.resource_type ?? null,
        requestSequence: request?.sequence ?? null, responseSequence: response?.sequence ?? null,
        contentSequence: content?.sequence ?? null,
        linkComplete: Boolean(request && response && content),
        body: bodyMetadata(body), file: null,
      };
      if (bytes !== null) {
        const relative = `resources/${body.sha256}${extension(body.media_type, url)}`;
        if (!files.has(relative)) files.set(relative, bytes);
        resource.file = relative;
        const html = body.media_type?.split(';', 1)[0].trim().toLowerCase();
        if (html === 'text/html' || html === 'application/xhtml+xml'
            || resource.resourceType === 'document') {
          const text = bytes.toString('utf8');
          const title = text.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i)?.[1]?.replace(/\s+/g, ' ').trim() ?? null;
          gameDocumentCandidates.push({
            evidenceId: record.evidence_id, transactionId, url, status: resource.status,
            file: relative, title,
            amazingCatchMention: /amazing[\s_-]*catch/i.test(`${url ?? ''}\n${title ?? ''}\n${text}`),
            scriptTagCount: (text.match(/<script\b/gi) ?? []).length,
            interpretation: 'Retained document candidate; loading and game identity require separate verification.',
          });
        }
      }
      resources.push(resource);
    }
  }
  if (captures.length === 0) fail('The Evidence bundle contains no browser scenario captures.');
  const states = Object.create(null);
  const resourceTypes = Object.create(null);
  for (const resource of resources) {
    states[resource.body.state] = (states[resource.body.state] ?? 0) + 1;
    const kind = resource.resourceType ?? 'unknown';
    resourceTypes[kind] = (resourceTypes[kind] ?? 0) + 1;
  }
  return { files, manifest: {
    formatVersion: 1,
    purpose: 'Analysis resources extracted from retained REA captures; this is not a reconstructed game implementation.',
    verification: 'Each captured response body passed canonical base64, byte length and SHA-256 checks. Evidence envelope authenticity was not independently verified.',
    responseByteLimitation: 'Playwright Response.body() API results may differ from original wire bytes or come from a follow-up load.',
    captures, ignoredRecords, resources, gameDocumentCandidates,
    totals: {
      captures: captures.length, transactions: resources.length,
      uniqueFiles: files.size, uniqueBytes: [...files.values()].reduce((n, bytes) => n + bytes.length, 0),
      bodyStates: states, resourceTypes,
    },
  } };
}

/** Write a verified extraction into a new directory; never fetch or execute captured content. */
export async function extractCapture(inputPath, outputDirectory) {
  if (typeof outputDirectory !== 'string' || !path.isAbsolute(outputDirectory)
      || outputDirectory.split(/[\\/]/).includes('..')
      || path.parse(outputDirectory).root === path.resolve(outputDirectory))
    fail('The output must be an absolute new directory without parent traversal.');
  const output = path.resolve(outputDirectory);
  try { await lstat(output); fail('The output directory already exists.'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const parent = path.dirname(output);
  const parentStat = await lstat(parent);
  if (!parentStat.isDirectory() || parentStat.isSymbolicLink()) fail('The output parent must be an existing real directory.');
  await realpath(parent);
  const inputBytes = await readFile(inputPath);
  let bundle;
  try { bundle = JSON.parse(inputBytes.toString('utf8')); }
  catch { fail('The input is not valid JSON.'); }
  const prepared = prepareCapture(bundle);
  prepared.manifest.input = { path: path.resolve(inputPath), sha256: sha256(inputBytes), bytes: inputBytes.length };
  await mkdir(output, { mode: 0o700 });
  await mkdir(path.join(output, 'resources'), { mode: 0o700 });
  for (const [relative, bytes] of prepared.files)
    await writeFile(path.join(output, relative), bytes, { flag: 'wx', mode: 0o600 });
  await writeFile(path.join(output, 'manifest.json'), `${JSON.stringify(prepared.manifest, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
  return prepared.manifest;
}

const invokedFile = process.argv[1]
  ? await realpath(path.resolve(process.argv[1])).catch(() => null) : null;
const ownFile = await realpath(fileURLToPath(import.meta.url));
if (invokedFile !== null && path.relative(invokedFile, ownFile) === '') {
  if (process.argv.length !== 4) {
    process.stderr.write('Usage: node extract-capture.mjs <REA evidence JSON> <absent absolute output directory>\n');
    process.exitCode = 1;
  } else {
    try {
      const manifest = await extractCapture(process.argv[2], process.argv[3]);
      process.stdout.write(`${JSON.stringify(manifest.totals, null, 2)}\n`);
    } catch (error) {
      process.stderr.write(`Extraction failed: ${error.message}\n`);
      process.exitCode = 1;
    }
  }
}
