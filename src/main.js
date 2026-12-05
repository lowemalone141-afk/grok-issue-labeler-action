'use strict';

const fs = require('node:fs');
const { parseLabelConfig, buildMessages, extractJson, selectLabels } = require('./labels');
const { grokChat, addLabels } = require('./clients');

function getInput(env, name, { required = false, fallback = '' } = {}) {
  const key = `INPUT_${name.replace(/ /g, '_').toUpperCase()}`;
  const val = (env[key] ?? '').trim();
  if (required && !val) throw new Error(`Input required and not supplied: ${name}`);
  return val || fallback;
}

function setOutput(env, name, value, write = fs.appendFileSync) {
  if (!env.GITHUB_OUTPUT) return;
  const delim = `ghadelimiter_${Math.random().toString(36).slice(2)}`;
  write(env.GITHUB_OUTPUT, `${name}<<${delim}\n${value}\n${delim}\n`);
}

/** Main logic, with all side effects injectable for tests. Returns the selected labels. */
async function run({ env = process.env, fetchImpl = fetch, readFile = fs.readFileSync, log = console.log, write = fs.appendFileSync } = {}) {
  const apiKey = getInput(env, 'xai-api-key', { required: true });
  log(`::add-mask::${apiKey}`);
  const allowed = parseLabelConfig(getInput(env, 'labels', { required: true }));
  const maxLabels = parseInt(getInput(env, 'max-labels', { fallback: '3' }), 10);
  const minConfidence = parseFloat(getInput(env, 'min-confidence', { fallback: '0.5' }));
  const fallbackLabel = getInput(env, 'fallback-label');
  const dryRun = getInput(env, 'dry-run', { fallback: 'false' }).toLowerCase() === 'true';
  const model = getInput(env, 'model', { fallback: 'grok-4' });
  const baseUrl = getInput(env, 'base-url', { fallback: 'https://api.x.ai/v1' });
  if (!Number.isInteger(maxLabels) || maxLabels < 1) throw new Error('max-labels must be a positive integer');
  if (!(minConfidence >= 0 && minConfidence <= 1)) throw new Error('min-confidence must be between 0 and 1');

  const event = JSON.parse(readFile(env.GITHUB_EVENT_PATH, 'utf8'));
  const issue = event.issue;
  if (!issue || issue.pull_request) {
    log('No issue in this event (or it is a pull request); nothing to do.');
    setOutput(env, 'labels', '[]', write);
    return [];
  }

  const messages = buildMessages(issue, allowed, maxLabels);
  const reply = await grokChat({ apiKey, baseUrl, model, messages, fetchImpl });
  let parsed;
  try {
    parsed = extractJson(reply);
  } catch (err) {
    log(`::warning::Could not parse Grok reply as JSON (${err.message}); no labels applied.`);
    parsed = { labels: [] };
  }
  const labels = selectLabels(parsed, allowed, { maxLabels, minConfidence, fallbackLabel });
  const reasoning = typeof parsed.reasoning === 'string' ? parsed.reasoning : '';
  log(`Selected labels for #${issue.number}: ${labels.length ? labels.join(', ') : '(none)'}`);
  if (reasoning) log(`Reasoning: ${reasoning}`);

  if (labels.length && !dryRun) {
    const token = getInput(env, 'github-token', { required: true });
    await addLabels({ token, repo: env.GITHUB_REPOSITORY, issueNumber: issue.number, labels, fetchImpl, apiUrl: env.GITHUB_API_URL || 'https://api.github.com' });
    log(`Applied ${labels.length} label(s).`);
  } else if (dryRun) {
    log('Dry run: issue not modified.');
  }
  setOutput(env, 'labels', JSON.stringify(labels), write);
  setOutput(env, 'reasoning', reasoning, write);
  return labels;
}

module.exports = { run, getInput, setOutput };

if (require.main === module) {
  run().catch((err) => {
    console.log(`::error::${err.message}`);
    process.exitCode = 1;
  });
}
