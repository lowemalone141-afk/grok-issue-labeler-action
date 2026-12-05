'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { run, getInput } = require('../src/main');

function makeEnv(extra = {}) {
  return {
    'INPUT_XAI-API-KEY': 'xai-test',
    INPUT_LABELS: 'bug: broken\nenhancement\nquestion',
    'INPUT_GITHUB-TOKEN': 'gh-test',
    'INPUT_MAX-LABELS': '2',
    'INPUT_MIN-CONFIDENCE': '0.5',
    GITHUB_EVENT_PATH: '/event.json',
    GITHUB_REPOSITORY: 'octo/repo',
    GITHUB_OUTPUT: '/out',
    ...extra,
  };
}

function fakeFetch(grokContent) {
  const calls = [];
  const impl = async (url, opts) => {
    calls.push({ url, opts, body: JSON.parse(opts.body) });
    if (url.includes('/chat/completions')) {
      return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: grokContent } }] }) };
    }
    return { ok: true, status: 200, json: async () => [] };
  };
  impl.calls = calls;
  return impl;
}

const issueEvent = JSON.stringify({ issue: { number: 7, title: 'App crashes on save', body: 'Stack trace...' } });

test('labels an issue end to end', async () => {
  const fetchImpl = fakeFetch('{"labels":[{"name":"Bug","confidence":0.92},{"name":"wontfix","confidence":0.9}],"reasoning":"crash report"}');
  const writes = [];
  const labels = await run({ env: makeEnv(), fetchImpl, readFile: () => issueEvent, log: () => {}, write: (f, d) => writes.push(d) });
  assert.deepEqual(labels, ['bug']);
  const [grok, gh] = fetchImpl.calls;
  assert.equal(grok.url, 'https://api.x.ai/v1/chat/completions');
  assert.equal(grok.opts.headers.Authorization, 'Bearer xai-test');
  assert.equal(grok.body.model, 'grok-4');
  assert.equal(gh.url, 'https://api.github.com/repos/octo/repo/issues/7/labels');
  assert.deepEqual(gh.body, { labels: ['bug'] });
  assert.ok(writes.some((w) => w.startsWith('labels<<') && w.includes('["bug"]')));
});

test('dry run does not call GitHub', async () => {
  const fetchImpl = fakeFetch('{"labels":["question"]}');
  const labels = await run({ env: makeEnv({ 'INPUT_DRY-RUN': 'true' }), fetchImpl, readFile: () => issueEvent, log: () => {}, write: () => {} });
  assert.deepEqual(labels, ['question']);
  assert.equal(fetchImpl.calls.length, 1);
});

test('skips pull requests and non-issue events', async () => {
  const fetchImpl = fakeFetch('{}');
  const pr = JSON.stringify({ issue: { number: 1, pull_request: {} } });
  assert.deepEqual(await run({ env: makeEnv(), fetchImpl, readFile: () => pr, log: () => {}, write: () => {} }), []);
  assert.deepEqual(await run({ env: makeEnv(), fetchImpl, readFile: () => '{}', log: () => {}, write: () => {} }), []);
  assert.equal(fetchImpl.calls.length, 0);
});

test('unparseable reply applies nothing, with a warning', async () => {
  const logs = [];
  const fetchImpl = fakeFetch('I think it is a bug');
  const labels = await run({ env: makeEnv(), fetchImpl, readFile: () => issueEvent, log: (m) => logs.push(m), write: () => {} });
  assert.deepEqual(labels, []);
  assert.ok(logs.some((m) => m.startsWith('::warning::')));
  assert.ok(logs.includes('::add-mask::xai-test'));
});

test('validates inputs', async () => {
  await assert.rejects(run({ env: makeEnv({ 'INPUT_XAI-API-KEY': '' }), readFile: () => issueEvent, log: () => {} }), /xai-api-key/);
  await assert.rejects(run({ env: makeEnv({ 'INPUT_MAX-LABELS': '0' }), readFile: () => issueEvent, log: () => {} }), /max-labels/);
  assert.equal(getInput({ 'INPUT_MODEL': ' grok-x ' }, 'model'), 'grok-x');
});

test('surfaces Grok client errors without retrying 4xx', async () => {
  let n = 0;
  const fetchImpl = async () => { n++; return { ok: false, status: 401, text: async () => 'bad key' }; };
  await assert.rejects(run({ env: makeEnv(), fetchImpl, readFile: () => issueEvent, log: () => {}, write: () => {} }), /HTTP 401/);
  assert.equal(n, 1);
});
