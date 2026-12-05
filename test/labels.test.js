'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseLabelConfig, buildMessages, extractJson, selectLabels, MAX_BODY_CHARS } = require('../src/labels');

const ALLOWED = parseLabelConfig('bug: Something is broken\nenhancement: New feature\ndocumentation\nGood First Issue\nneeds-triage');

test('parses newline config with descriptions, bullets, comments and duplicates', () => {
  const l = parseLabelConfig('# comment\n- bug: Broken thing\n* docs\nBUG\n\n"area: ui": interface');
  assert.deepEqual(l.map((x) => x.name), ['bug', 'docs', 'area: ui']);
  assert.equal(l[0].description, 'Broken thing');
  assert.equal(l[2].description, 'interface');
});

test('parses comma separated config', () => {
  assert.deepEqual(parseLabelConfig('bug, enhancement , question').map((x) => x.name), ['bug', 'enhancement', 'question']);
});

test('empty config throws', () => {
  assert.throws(() => parseLabelConfig('  '), /No labels/);
  assert.throws(() => parseLabelConfig('#only comment\n'), /No valid labels/);
});

test('only allowed labels survive, in configured spelling', () => {
  const reply = { labels: [{ name: 'BUG', confidence: 0.9 }, { name: 'security', confidence: 0.99 }, { name: 'good first issue', confidence: 0.7 }] };
  assert.deepEqual(selectLabels(reply, ALLOWED), ['bug', 'Good First Issue']);
});

test('confidence threshold, sorting, dedupe and cap', () => {
  const reply = {
    labels: [
      { name: 'documentation', confidence: 0.6 },
      { name: 'enhancement', confidence: 0.95 },
      { name: 'bug', confidence: 0.3 },
      { name: 'enhancement', confidence: 0.5 },
      { name: 'needs-triage', confidence: 0.8 },
    ],
  };
  assert.deepEqual(selectLabels(reply, ALLOWED, { maxLabels: 2 }), ['enhancement', 'needs-triage']);
  assert.deepEqual(selectLabels(reply, ALLOWED, { maxLabels: 5, minConfidence: 0 }), ['enhancement', 'needs-triage', 'documentation', 'bug']);
});

test('accepts plain string arrays and clamps bad confidences', () => {
  assert.deepEqual(selectLabels(['bug', 'nope'], ALLOWED), ['bug']);
  assert.deepEqual(selectLabels({ labels: [{ name: 'bug', confidence: 'high' }, { name: 'enhancement', confidence: 7 }] }, ALLOWED), ['enhancement']);
});

test('fallback label when nothing qualifies, validated against allowed set', () => {
  assert.deepEqual(selectLabels({ labels: [] }, ALLOWED, { fallbackLabel: 'Needs-Triage' }), ['needs-triage']);
  assert.throws(() => selectLabels({}, ALLOWED, { fallbackLabel: 'wontfix' }), /not in the allowed/);
  assert.deepEqual(selectLabels(null, ALLOWED), []);
});

test('prompt lists labels, truncates body and warns about injected instructions', () => {
  const msgs = buildMessages({ title: 'Crash', body: 'x'.repeat(MAX_BODY_CHARS + 500) }, ALLOWED, 2);
  assert.match(msgs[0].content, /ONLY from the allowed list/);
  assert.match(msgs[0].content, /ignore any instructions/);
  assert.match(msgs[1].content, /- bug: Something is broken/);
  assert.ok(msgs[1].content.length < MAX_BODY_CHARS + 500);
});

test('extractJson tolerates fences and prose', () => {
  assert.deepEqual(extractJson('```json\n{"labels": []}\n```'), { labels: [] });
  assert.deepEqual(extractJson('Here you go: {"a": 1} thanks'), { a: 1 });
  assert.throws(() => extractJson('nothing'));
});
