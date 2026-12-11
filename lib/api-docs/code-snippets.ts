/** What a snippet sends as `model` when the price list could not be read. */
export const FALLBACK_MODEL_ID = "model-id";

/** The environment variable the snippets read the key from. */
export const API_KEY_ENV_NAME = "GIPITI_API_KEY";

/** A `curl` call of the chat endpoint, ready to paste into a terminal. */
export const buildCurlSnippet = (baseUrl: string, modelId: string): string =>
  [
    `curl ${baseUrl}/chat/completions \\`,
    `  -H "Authorization: Bearer $${API_KEY_ENV_NAME}" \\`,
    '  -H "Content-Type: application/json" \\',
    "  -d '{",
    `    "model": "${modelId}",`,
    '    "messages": [{"role": "user", "content": "Hi!"}]',
    "  }'",
  ].join("\n");

/** The official OpenAI SDK for JavaScript pointed at this API. */
export const buildSdkSnippet = (baseUrl: string, modelId: string): string =>
  [
    'import OpenAI from "openai";',
    "",
    "const client = new OpenAI({",
    `  baseURL: "${baseUrl}",`,
    `  apiKey: process.env.${API_KEY_ENV_NAME},`,
    "});",
    "",
    "const reply = await client.chat.completions.create({",
    `  model: "${modelId}",`,
    '  messages: [{ role: "user", content: "Hi!" }],',
    "});",
  ].join("\n");
