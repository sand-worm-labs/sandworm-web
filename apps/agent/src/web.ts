import type { ToolsInput } from '@mastra/core/agent';
import { createTool } from '@mastra/core/tools';
import { Browserbase } from '@browserbasehq/sdk';
import { chromium } from 'playwright-core';
import { z } from 'zod';

// Web research through Exa, as Sandworm Stocks does it. Only offered when EXA_API_KEY is set.
// The key goes in a header, so it is never in an address or an error.
type ExaResult = { url: string; title?: string | null; publishedDate?: string | null; text?: string | null };

async function exa(path: string, body: object, signal?: AbortSignal) {
  const response = await fetch(`https://api.exa.ai${path}`, {
    method: 'POST',
    headers: { 'x-api-key': process.env.EXA_API_KEY!, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.any([AbortSignal.timeout(60_000), ...(signal ? [signal] : [])]),
  });
  if (!response.ok) throw new Error(`Exa answered ${response.status}`);
  return ((await response.json()) as { results: ExaResult[] }).results;
}

// Each result with its address and date, which the agent has to give as the source.
const format = ({ title, url, publishedDate, text }: ExaResult) =>
  `## ${title ?? url}\n${url}\nPublished: ${publishedDate?.slice(0, 10) ?? 'no date given'}\n\n${text ?? ''}`;

// A page read in a real browser (Browserbase's), for pages the usual read gets nothing from. It only reads: no clicking or
// typing, since a page's own words could talk the model into either. Each read has its own browser, closed straight after.
async function browserRead(url: string) {
  const session = await new Browserbase({ apiKey: process.env.BROWSERBASE_API_KEY! }).sessions.create({
    projectId: process.env.BROWSERBASE_PROJECT_ID!,
    api_timeout: 120, // Browserbase ends the session itself, should closing it ever fail
  });
  const browser = await chromium.connectOverCDP(session.connectUrl);
  try {
    const page = browser.contexts()[0]?.pages()[0] ?? (await (browser.contexts()[0] ?? (await browser.newContext())).newPage());
    await page.goto(url, { timeout: 45_000 });
    return (await page.innerText('body')).slice(0, 20_000);
  } finally {
    await browser.close();
  }
}

const browserTools = (): ToolsInput =>
  process.env.BROWSERBASE_API_KEY && process.env.BROWSERBASE_PROJECT_ID
    ? {
        browser_read: createTool({
          id: 'browser_read',
          description: 'Read one public web page in a real browser and get its text. Slow and costly: use it only when web_read gave nothing useful.',
          inputSchema: z.object({ url: z.url({ protocol: /^https?$/ }) }),
          // The error is not passed on: it can carry the browser's address, which has the key in it
          execute: ({ url }) => browserRead(url).catch(() => "The browser could not read that page. Say so, and don't guess what it says."),
        }),
      }
    : {};

const exaTools = (): ToolsInput =>
  process.env.EXA_API_KEY
    ? {
        web_search: createTool({
          id: 'web_search',
          description: "Search the web. Gives each page's title, address, date and the start of its text. Cite the address of anything you use.",
          inputSchema: z.object({ query: z.string().min(1) }),
          execute: async ({ query }, context) => {
            const results = await exa('/search', { query, numResults: 8, contents: { text: { maxCharacters: 1500 } } }, context?.abortSignal);
            return results.length ? results.map(format).join('\n\n') : 'Nothing was found. Try other words.';
          },
        }),
        web_read: createTool({
          id: 'web_read',
          description: 'Read one web page and get its text.',
          inputSchema: z.object({ url: z.url({ protocol: /^https?$/ }) }),
          execute: async ({ url }, context) => {
            const [page] = await exa('/contents', { urls: [url], text: { maxCharacters: 20_000 } }, context?.abortSignal);
            return page?.text ? format(page) : "That page could not be read. Say so, and don't guess what it says.";
          },
        }),
      }
    : {};

export const webTools = (): ToolsInput => ({ ...exaTools(), ...browserTools() });
