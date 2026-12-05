'use strict';

async function grokChat({ apiKey, baseUrl, model, messages, fetchImpl = fetch, retries = 2 }) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetchImpl(`${baseUrl.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, messages, temperature: 0, response_format: { type: 'json_object' } }),
      });
      if (!res.ok) {
        const text = await res.text();
        const err = new Error(`Grok API returned HTTP ${res.status}: ${text.slice(0, 300)}`);
        if (res.status < 500 && res.status !== 429) throw Object.assign(err, { fatal: true });
        throw err;
      }
      const data = await res.json();
      return data.choices[0].message.content || '';
    } catch (err) {
      lastErr = err;
      if (err.fatal) break;
    }
  }
  throw lastErr;
}

async function addLabels({ token, repo, issueNumber, labels, fetchImpl = fetch, apiUrl = 'https://api.github.com' }) {
  const res = await fetchImpl(`${apiUrl}/repos/${repo}/issues/${issueNumber}/labels`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
      'User-Agent': 'grok-issue-labeler-action',
    },
    body: JSON.stringify({ labels }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`GitHub API returned HTTP ${res.status} while adding labels: ${text.slice(0, 300)}`);
  }
  return res.json();
}

module.exports = { grokChat, addLabels };
