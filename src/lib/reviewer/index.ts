/**
 * CodeSentinel review agent.
 *
 * The monolithic reviewer.ts was split into focused modules:
 * - types.ts          shared interfaces
 * - prompts.ts        tool catalogue, output schema, system prompts
 * - ai-client.ts      provider config + chat completion with retries
 * - tools.ts          tool execution (fetch_file, search_pattern, ...) and token lookup
 * - hallucination.ts  diff line ranges + comment validation against the diff
 * - output.ts         result parsing, comment cap and summary fallback
 * - agent.ts          the reviewPR agent loop
 *
 * This barrel keeps every existing `@/lib/reviewer` import working.
 */
export * from './types';
export * from './output';
export * from './hallucination';
export { reviewPR } from './agent';
export { AGENT_TOOLS, REVIEW_OUTPUT_SCHEMA, AGENT_SYSTEM_PROMPT } from './prompts';
export { getModelDisplayName } from './ai-client';
