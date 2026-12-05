# Grok Issue Labeler (GitHub Action)

**A GitHub Action that reads each new issue and applies labels using the xAI Grok API, choosing only from the label set you configure.**

It never invents labels. Whatever Grok replies, the action keeps only names from your allow-list (case-insensitive, returned in your spelling), drops low-confidence picks, caps the count, and can fall back to a triage label. Zero runtime dependencies: plain Node.js with built-in `fetch`.

## Features

- **Restricted label set**: a hard allow-list. Unknown labels in the model reply are discarded.
- **Label descriptions** (`bug: Something is broken`) give Grok context for better choices.
- **Confidence threshold** (`min-confidence`) and **max labels** (`max-labels`).
- **Fallback label** (for example `needs-triage`) when nothing qualifies.
- **Prompt-injection aware**: the issue text is passed as untrusted data and the system prompt tells Grok to ignore instructions inside it. The allow-list filter means a malicious issue still cannot add labels outside your set.
- **Dry-run** mode and **outputs** (`labels` as JSON, `reasoning`) for chaining steps.
- Skips pull requests, masks the API key in logs, retries on 429/5xx only.

## Usage

1. Add your xAI key as a repository secret named `XAI_API_KEY` (Settings → Secrets and variables → Actions).
2. Create `.github/workflows/issue-labeler.yml` (also in [`examples/issue-labeler.yml`](examples/issue-labeler.yml)):

```yaml
name: Label new issues with Grok
on:
  issues:
    types: [opened]
permissions:
  issues: write
  contents: read
jobs:
  label:
    runs-on: ubuntu-latest
    steps:
      - uses: lowemalone141-afk/grok-issue-labeler-action@v1
        with:
          xai-api-key: ${{ secrets.XAI_API_KEY }}
          labels: |
            bug: Something is broken or crashes
            enhancement: New feature or improvement request
            documentation: Docs are missing, wrong or unclear
            question: Usage question rather than a defect
            needs-triage: Unclear, needs a maintainer to look
          max-labels: 2
          fallback-label: needs-triage
```

The labels must already exist in the repository (GitHub creates unknown labels automatically when added, but defining them first keeps colors and descriptions consistent).

### Example log

For an issue titled *"App crashes when saving a file with emoji in the name"*, a run logs something like this (the labels and reasoning come from the model):

```
Selected labels for #42: bug
Reasoning: The reporter describes a crash with a reproducible trigger.
Applied 1 label(s).
```

## Inputs

| Input | Required | Default | Description |
|---|---|---|---|
| `xai-api-key` | yes | – | xAI API key (use a secret) |
| `labels` | yes | – | Allowed labels, one per line (`name: description`) or comma separated. Quote names that contain a colon: `"area: ui": Interface` |
| `github-token` | no | `${{ github.token }}` | Token with `issues: write` |
| `model` | no | `grok-4` | Grok model |
| `max-labels` | no | `3` | Maximum labels to apply |
| `min-confidence` | no | `0.5` | Minimum confidence (0–1) per label |
| `fallback-label` | no | `""` | Applied when nothing qualifies; must be in `labels` |
| `dry-run` | no | `false` | Only compute and output labels |
| `base-url` | no | `https://api.x.ai/v1` | OpenAI-compatible endpoint |

## Outputs

| Output | Description |
|---|---|
| `labels` | JSON array of selected labels, e.g. `["bug"]` |
| `reasoning` | One-sentence explanation from Grok |

```yaml
      - id: grok
        uses: lowemalone141-afk/grok-issue-labeler-action@v1
        with: { xai-api-key: "${{ secrets.XAI_API_KEY }}", labels: "bug, question", dry-run: true }
      - run: echo "Grok suggests ${{ steps.grok.outputs.labels }}"
```

## How label selection works

1. Parse the allow-list (descriptions, bullets and `#` comments are supported, and duplicates are removed).
2. Send the title + body (truncated to 6,000 characters) and the allow-list to Grok in JSON mode.
3. Parse the reply as `{"labels":[{"name","confidence"}], "reasoning"}`. Plain string arrays are also accepted.
4. Keep only allowed names, clamp confidences to 0–1, drop anything under `min-confidence`, keep the highest confidence per label, sort, and cap at `max-labels`.
5. If nothing is left, use `fallback-label` (if set).
6. Add the labels with the GitHub REST API (`POST /repos/{owner}/{repo}/issues/{number}/labels`).

## Development

```bash
npm test     # node:test, no dependencies, no network, no API key
```

`src/labels.js` holds the pure selection logic, `src/clients.js` the Grok/GitHub HTTP calls, and `src/main.js` the wiring. `fetch`, file reads and output writes are injected in tests.

## Built with the xAI Grok API

Label choices come from Grok through the OpenAI-compatible chat completions API at `https://api.x.ai/v1`.

## License

MIT © 2026 Lowe Malone
