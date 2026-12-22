import ZAI from 'z-ai-web-dev-sdk';
import { db } from '@/lib/db';
import { AI_API_TIMEOUT } from '@/lib/constants';
import type { AIProviderConfig } from './types';

// --- Helper: Get AI config ---

export async function getAIConfig(): Promise<AIProviderConfig> {
  try {
    const { readConfigValue } = await import('../config-store');
    const [provider, model, apiKey, baseUrl, tempConfig, stepsConfig] = await Promise.all([
      readConfigValue('ai_provider'),
      readConfigValue('ai_model'),
      readConfigValue('ai_api_key'),
      readConfigValue('ai_base_url'),
      readConfigValue('ai_temperature'),
      readConfigValue('ai_max_steps'),
    ]);
    const providerValue = (provider as AIProviderConfig['provider']) || 'z-ai';
    return {
      provider: providerValue,
      model: model || 'default',
      apiKey: apiKey || undefined,
      baseUrl: baseUrl || undefined,
      temperature: parseFloat(tempConfig || '0.3'),
      maxSteps: parseInt(stepsConfig || '5', 10),
    };
  } catch {
    return { provider: 'z-ai', model: 'default', temperature: 0.3, maxSteps: 5 };
  }
}

// --- Helper: OpenAI-compatible completion ---

export interface CompletionResponse {
  content: string;
  usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
}

export async function openAICompatibleCompletion(
  config: AIProviderConfig,
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>
): Promise<CompletionResponse> {
  if (!config.baseUrl) {
    throw new Error('Base URL is required for OpenAI-compatible provider');
  }
  if (!config.apiKey) throw new Error('API key is required for OpenAI-compatible provider');

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), AI_API_TIMEOUT);

  try {
    const response = await fetch(`${config.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: config.model === 'default' ? 'default' : config.model,
        messages,
        temperature: config.temperature,
      }),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`OpenAI-compatible API error: ${response.status} - ${errorText}`);
    }
    const data = await response.json();
    const content = data.choices?.[0]?.message?.content || '';
    const usage = data.usage ? {
      prompt_tokens: data.usage.prompt_tokens || 0,
      completion_tokens: data.usage.completion_tokens || 0,
      total_tokens: data.usage.total_tokens || 0,
    } : undefined;
    return { content, usage };
  } catch (err) {
    clearTimeout(timeoutId);
    throw err;
  }
}

// --- Agent Context Management ---

export const AGENT_CONTEXT_LIMIT_CHARS = 32000;

// --- Unified chat completion with retry ---

export const MAX_RETRIES = 2;
export const RETRY_DELAY_MS = 1000;

export async function chatCompletion(
  config: AIProviderConfig,
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  zaiInstance?: ZAI | null
): Promise<CompletionResponse> {
  let lastError: Error | null = null;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      if (config.provider === 'openai-compatible') {
        return await openAICompatibleCompletion(config, messages);
      }
      const zai = zaiInstance || await ZAI.create();
      const completion = await zai.chat.completions.create({ messages });
      const content = completion.choices?.[0]?.message?.content || '';
      // Extract actual token usage from z-ai SDK response
      const usage = completion.usage ? {
        prompt_tokens: (completion.usage as { prompt_tokens?: number }).prompt_tokens || 0,
        completion_tokens: (completion.usage as { completion_tokens?: number }).completion_tokens || 0,
        total_tokens: (completion.usage as { total_tokens?: number }).total_tokens || 0,
      } : undefined;
      return { content, usage };
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      if (attempt < MAX_RETRIES) {
        await new Promise(resolve => setTimeout(resolve, RETRY_DELAY_MS * (attempt + 1)));
      }
    }
  }
  throw lastError || new Error('Chat completion failed after retries');
}

export function getModelDisplayName(config: AIProviderConfig): string {
  if (config.provider === 'openai-compatible') {
    const model = config.model === 'default' ? 'unknown' : config.model;
    const provider = config.baseUrl?.includes('oencode') ? 'oencode' : 'openai-compatible';
    return `${model} via ${provider}`;
  }
  return config.model === 'advanced' ? 'z-ai-advanced' : 'z-ai-default';
}
