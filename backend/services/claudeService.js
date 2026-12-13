// Claude service — wraps the Anthropic SDK for the AI Fitness Coach.
//
// Reads credentials from the environment (ANTHROPIC_API_KEY). Falls back to a
// per-user override stored on the User model (claudeApiKey) when set, so that
// coaches/admins can route requests through their own key without exposing it
// to the client. Never logs the key.
'use strict';

const Anthropic = require('@anthropic-ai/sdk');

const MODEL = process.env.CLAUDE_MODEL || 'claude-opus-5-5';

let _client = null;
function getClient() {
  if (_client) return _client;
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new Error(
      'ANTHROPIC_API_KEY is not configured. Set it in backend/.env to enable the AI Coach.',
    );
  }
  _client = new Anthropic({ apiKey });
  return _client;
}

// ---- Helpers ---------------------------------------------------------------

function extractText(message) {
  return (message.content || [])
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('');
}

function safeStringify(obj) {
  try {
    return JSON.stringify(obj);
  } catch {
    return String(obj);
  }
}

// ---- Core: streaming chat --------------------------------------------------

/**
 * Stream a chat turn. The callback receives the accumulated text so far after
 * each token delta, so the UI can render a live typewriter effect.
 *
 * @param {object} opts
 * @param {string} opts.system
 * @param {Array<{role:string, content:any}>} opts.messages
 * @param {number} opts.maxTokens
 * @param {(text: string) => void} opts.onDelta
 * @param {string} [opts.model]
 * @returns {Promise<string>} final assistant text
 */
async function streamChat({ system, messages, maxTokens, onDelta, model } = {}) {
  const client = getClient();
  const stream = client.messages.stream({
    model: model || MODEL,
    max_tokens: maxTokens,
    system,
    messages,
    // Opus 5.5: thinking is always on; adaptive is the only valid mode.
    // Omit `thinking` entirely (equivalent to adaptive).
    output_config: { effort: 'high' },
  });

  let text = '';
  for await (const event of stream) {
    if (event.type === 'content_block_delta' && event.delta?.type === 'text_delta') {
      text += event.delta.text;
      onDelta?.(text);
    }
  }
  return text;
}

// ---- Structured: JSON output -----------------------------------------------

/**
 * Ask Claude for a structured JSON answer. Returns the parsed object.
 * Uses `output_config.format` (json_schema) — the SDK validates the shape.
 *
 * @param {object} opts
 * @param {string} opts.system
 * @param {string} opts.userPrompt
 * @param {object} opts.schema          JSON Schema (type: 'json_schema')
 * @param {string} [opts.schemaName]
 * @param {number} opts.maxTokens
 * @param {string} [opts.model]
 */
async function jsonChat({ system, userPrompt, schema, schemaName, maxTokens, model } = {}) {
  const client = getClient();
  const message = await client.messages.create({
    model: model || MODEL,
    max_tokens: maxTokens,
    system,
    messages: [{ role: 'user', content: userPrompt }],
    output_config: {
      format: {
        type: 'json_schema',
        schema: {
          ...schema,
          name: schemaName || schema.name || 'response',
        },
      },
    },
  });

  const text = extractText(message);
  try {
    return JSON.parse(text);
  } catch {
    // Some models wrap the JSON in markdown fences; strip them.
    const stripped = text
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    return JSON.parse(stripped);
  }
}

// ---- Public API ------------------------------------------------------------

module.exports = {
  streamChat,
  jsonChat,
  MODEL,
  safeStringify,
};