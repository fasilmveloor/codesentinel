import ZAI from 'z-ai-web-dev-sdk';
import { db } from '@/lib/db';
import { DIFF_MAX_LENGTH } from '@/lib/constants';
import { logger } from '@/lib/logger';
import {
  AGENT_SYSTEM_PROMPT,
  FOCUSED_REVIEW_PROMPT,
  FIX_SUGGESTION_PROMPT,
  EXPLAIN_CODE_PROMPT,
  REVIEW_OUTPUT_SCHEMA,
} from './prompts';
import { getAIConfig, chatCompletion, getModelDisplayName, AGENT_CONTEXT_LIMIT_CHARS } from './ai-client';
import { executeTool, escapeRegex } from './tools';
import { extractDiffLineRanges, validateReviewAgainstDiff } from './hallucination';
import { parseReviewFromContent, buildReviewResult, MAX_REVIEW_COMMENTS } from './output';
import type { AgentStep, TokenUsage, ReviewResult, ToolContext } from './types';

// --- Main Review Function ---

export async function reviewPR(
  diff: string,
  prInfo: {
    title: string;
    author: string;
    body: string;
    baseBranch: string;
    headBranch: string;
    additions: number;
    deletions: number;
    changedFiles: number;
  },
  context?: ToolContext
): Promise<ReviewResult> {
  const aiConfig = await getAIConfig();
  const modelUsed = getModelDisplayName(aiConfig);
  const agentSteps: AgentStep[] = [];
  const reviewStartTime = Date.now();

  let zaiInstance: ZAI | null = null;
  if (aiConfig.provider === 'z-ai') {
    zaiInstance = await ZAI.create();
  }

  // Determine if this is a focused re-review
  const isFocused = !!context?.focusQuestion || !!context?.focusFile;

  const analyzeStartTime = Date.now();
  agentSteps.push({
    step: 'analyze',
    description: isFocused
      ? `Re-reviewing PR (focused): ${context?.focusFile || 'specific question'}`
      : `Analyzing PR: ${prInfo.title} (+${prInfo.additions} -${prInfo.deletions} across ${prInfo.changedFiles} files)`,
    timestamp: new Date().toISOString(),
    reasoning: isFocused
      ? `Re-examining the PR with focus on ${context?.focusFile || 'a specific question'} to address the developer's concern`
      : `Starting review of a PR with ${prInfo.changedFiles} file(s) changed (+${prInfo.additions}/-${prInfo.deletions}). Will identify critical areas that need deeper investigation.`,
    conclusion: isFocused
      ? `Focusing re-review on: ${context?.focusFile || context?.focusQuestion || 'specific concern'}`
      : `Initial assessment: PR has ${prInfo.changedFiles} file(s) with ${prInfo.additions} additions and ${prInfo.deletions} deletions. Will investigate critical changes.`,
  });

  // Apply ignore patterns if configured
  let filteredDiff = diff;
  try {
    const ignoreConfig = await db.appConfig.findUnique({ where: { key: 'ignore_patterns' } });
    if (ignoreConfig?.value) {
      const patterns: string[] = JSON.parse(ignoreConfig.value);
      if (patterns.length > 0) {
        // Filter out diff sections for ignored file patterns
        const diffLines = filteredDiff.split('\n');
        const resultLines: string[] = [];
        let skipFile = false;
        for (const line of diffLines) {
          if (line.startsWith('diff --git')) {
            skipFile = false;
            for (const pattern of patterns) {
              // Convert glob to regex: * matches anything except /, ** matches everything including /
              const globRegex = new RegExp(
                '^' + escapeRegex(pattern)
                  .replace(/\\\*\\\*/g, '.*')  // ** matches everything including /
                  .replace(/\\\*/g, '[^/]*')    // * matches everything except /
                  .replace(/\\\?/g, '[^/]')     // ? matches single non-/ char
                + '$'
              );
              if (globRegex.test(line)) {
                skipFile = true;
                break;
              }
            }
          }
          if (!skipFile) resultLines.push(line);
        }
        filteredDiff = resultLines.join('\n');
      }
    }
  } catch { /* Gracefully skip if ignore patterns fail to parse */ }

  // Comment cap from settings (0 or unset = unlimited)
  let maxComments = MAX_REVIEW_COMMENTS;
  try {
    const capConfig = await db.appConfig.findUnique({ where: { key: 'max_review_comments' } });
    if (capConfig?.value) {
      const parsed = parseInt(capConfig.value, 10);
      if (Number.isFinite(parsed) && parsed >= 0) maxComments = parsed;
    }
  } catch { /* Gracefully fall back to the default cap */ }

  // Build messages - truncate diff to a reasonable size
  const truncatedDiff = filteredDiff.substring(0, DIFF_MAX_LENGTH);
  const wasTruncated = filteredDiff.length > DIFF_MAX_LENGTH;

  const systemPrompt = context?.reviewMode === 'fix'
    ? FIX_SUGGESTION_PROMPT
    : context?.reviewMode === 'explain'
      ? EXPLAIN_CODE_PROMPT
      : isFocused ? FOCUSED_REVIEW_PROMPT : AGENT_SYSTEM_PROMPT;
  const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
    { role: 'system', content: systemPrompt },
    {
      role: 'user',
      content: isFocused
        ? `Re-review this Pull Request with a specific focus:\n\n**Title**: ${prInfo.title}\n**Author**: ${prInfo.author}\n\n${context?.focusFile ? `**Focus File**: ${context.focusFile}\n` : ''}${context?.focusQuestion ? `**Developer's Question/Request**: ${context.focusQuestion}\n` : ''}\n**Diff**:\n\`\`\`diff\n${truncatedDiff}\n\`\`\`}`
        : `Review this Pull Request:\n\n**Title**: ${prInfo.title}\n**Author**: ${prInfo.author}\n**Branch**: ${prInfo.headBranch} → ${prInfo.baseBranch}\n**Changes**: +${prInfo.additions} -${prInfo.deletions} across ${prInfo.changedFiles} file(s)\n\n${prInfo.body ? `**Description**:\n${prInfo.body}\n` : ''}\n**Diff**:\n\`\`\`diff\n${truncatedDiff}\n\`\`\`${wasTruncated ? '\n\n(Note: Diff was truncated due to size)' : ''}`,
    },
  ];

  let totalTokens = 0;
  let totalPromptTokens = 0;
  let totalCompletionTokens = 0;
  let hasRealTokenUsage = false;
  let prunedMessages = 0;

  // Estimate prompt token count from the initial messages
  // This provides a baseline even when the API doesn't return usage data
  const estimatePromptTokens = (msgs: Array<{ role: string; content: string }>): number => {
    let charCount = 0;
    for (const msg of msgs) {
      charCount += msg.content.length;
      // Account for role overhead and formatting
      charCount += msg.role.length + 10;
    }
    return Math.ceil(charCount / 4); // ~4 chars per token
  };

  const pruneMessages = () => {
    const totalChars = messages.reduce((sum, m) => sum + m.content.length, 0);
    if (totalChars <= AGENT_CONTEXT_LIMIT_CHARS) return;

    const KEEP_LAST = 3;
    const keepCount = 1 + KEEP_LAST;
    if (messages.length <= keepCount) return;

    const removedCount = messages.length - keepCount;
    const systemMsg = messages[0];
    const lastMessages = messages.slice(-KEEP_LAST);

    messages.length = 0;
    messages.push(systemMsg);
    messages.push({
      role: 'system' as const,
      content: `[Previous tool results pruned — ${removedCount} messages removed]`,
    });
    for (const msg of lastMessages) {
      messages.push(msg);
    }

    prunedMessages += removedCount;
    logger.warn(`Agent context pruned: removed ${removedCount} messages (${totalChars} chars > ${AGENT_CONTEXT_LIMIT_CHARS} limit)`);
  };

  const maxSteps = Math.min(Math.max(aiConfig.maxSteps, 1), 10);

  // Extract diff line ranges for hallucination validation
  const diffRanges = extractDiffLineRanges(filteredDiff);

  for (let step = 0; step < maxSteps; step++) {
    const stepStartTime = Date.now();
    const response = await chatCompletion(aiConfig, messages, zaiInstance);
    if (!response.content) throw new Error('No response from LLM');

    // Track actual token usage from API when available, estimate otherwise
    if (response.usage && response.usage.total_tokens > 0) {
      totalPromptTokens += response.usage.prompt_tokens;
      totalCompletionTokens += response.usage.completion_tokens;
      totalTokens += response.usage.total_tokens;
      hasRealTokenUsage = true;
    } else {
      // Fallback estimation: ~4 chars per token for English/code
      const estimatedCompletion = Math.ceil(response.content.length / 4);
      const estimatedPrompt = estimatePromptTokens(messages);
      totalTokens += estimatedPrompt + estimatedCompletion;
      totalPromptTokens += estimatedPrompt;
      totalCompletionTokens += estimatedCompletion;
    }

    // Extract reasoning from the LLM response (text before JSON block)
    const content = response.content;
    const reasoningMatch = content.match(/^([\s\S]*?)```json/);
    const extractedReasoning = reasoningMatch ? reasoningMatch[1].trim().replace(/^(Before calling a tool|I need to|Let me|I'll|I will|To understand|To check|To verify|To investigate)\s*/i, '$1').trim() : undefined;

    const parsed = parseReviewFromContent(content);

    if (parsed) {
      // Check for tool call
      if (parsed.action === 'tool_call' && context && step < maxSteps - 2) {
        const toolName = parsed.tool as string;
        const toolParams = (parsed.parameters || {}) as Record<string, string>;
        const toolReasoning = (parsed.reasoning as string) || extractedReasoning || `Investigating ${toolName} to gather more context for the review`;

        agentSteps.push({
          step: 'tool_call',
          description: `Called ${toolName} with ${JSON.stringify(toolParams)}`,
          tool: toolName,
          timestamp: new Date().toISOString(),
          reasoning: toolReasoning,
        });

        const toolResult = await executeTool(toolName, toolParams, { ...context, diff });

        // Extract key evidence from tool result (first meaningful lines)
        const evidenceLines = toolResult.split('\n').slice(0, 5).join('\n').trim();
        const isToolError = toolResult.startsWith('Error');
        const toolConclusion = isToolError
          ? `Tool call failed: ${toolResult}`
          : toolResult.length > 200
            ? `Found relevant information (${toolResult.length} chars). Key snippet: ${evidenceLines}...`
            : toolResult;

        // Update the last agent step with conclusion and evidence
        const lastStep = agentSteps[agentSteps.length - 1];
        if (lastStep && lastStep.step === 'tool_call') {
          lastStep.conclusion = toolConclusion;
          lastStep.evidence = toolResult.length > 500 ? toolResult.substring(0, 500) + '...' : toolResult;
          lastStep.durationMs = Date.now() - stepStartTime;
        }

        messages.push({ role: 'assistant', content });
        messages.push({
          role: 'user',
          content: `Tool result for ${toolName}:\n\`\`\`\n${toolResult}\n\`\`\`\n\nContinue your review. Briefly note what you learned from this result.`,
        });
        pruneMessages();
        continue;
      }

      if (parsed.action === 'final_review' || parsed.overallScore) {
        // Compute duration for the initial analyze step
        if (agentSteps.length > 0 && agentSteps[0].step === 'analyze') {
          agentSteps[0].durationMs = Date.now() - analyzeStartTime;
        }

        agentSteps.push({
          step: 'reflect',
          description: 'Review findings validated',
          timestamp: new Date().toISOString(),
          reasoning: extractedReasoning || 'Synthesizing all findings into a final review assessment',
          conclusion: `Overall assessment: ${parsed.overallScore || 'comment'}. ${((parsed.comments || []) as Array<unknown>).length} issue(s) identified.`,
          durationMs: Date.now() - stepStartTime,
        });

        // Add synthesis step
        const totalDuration = Date.now() - reviewStartTime;
        const stepsSummary = agentSteps.map((s, i) => {
          const parts = [`${i + 1}. **${s.step === 'tool_call' ? s.tool : s.step}**: ${s.description}`];
          if (s.reasoning) parts.push(`   Reason: ${s.reasoning}`);
          if (s.conclusion) parts.push(`   Result: ${s.conclusion}`);
          return parts.join('\n');
        }).join('\n');

        agentSteps.push({
          step: 'synthesis',
          description: 'Complete reasoning trace',
          timestamp: new Date().toISOString(),
          reasoning: `The agent followed a ${agentSteps.length}-step investigation process taking ${totalDuration}ms total.`,
          conclusion: stepsSummary,
          durationMs: Date.now() - stepStartTime,
        });

        logger.warn('Agent review completed', { totalDuration, steps: agentSteps.length });

        // Run hallucination validation against the actual diff
        const hallucinationResult = validateReviewAgainstDiff(parsed, diffRanges);
        if (hallucinationResult.warnings.length > 0) {
          logger.warn('Hallucination guard', { count: hallucinationResult.warnings.length, warnings: hallucinationResult.warnings });
        }

        const tokenUsage: TokenUsage = {
          promptTokens: totalPromptTokens,
          completionTokens: totalCompletionTokens,
          totalTokens,
          isEstimated: !hasRealTokenUsage,
        };

        return buildReviewResult(
          parsed, agentSteps, modelUsed, totalTokens,
          tokenUsage,
          hallucinationResult.warnings.length > 0 ? hallucinationResult.warnings : undefined,
          maxComments
        );
      }
    }

    // No structured output found
    messages.push({ role: 'assistant', content });

    if (step === maxSteps - 1) {
      // Force final review on last step
      agentSteps.push({ step: 'force_final', description: 'Forcing structured output', timestamp: new Date().toISOString(), reasoning: 'Max steps reached without final review, forcing structured output', durationMs: Date.now() - stepStartTime });
      messages.push({
        role: 'user',
        content: `Please provide your final review now. You MUST respond with ONLY a JSON block:\n\`\`\`json\n${REVIEW_OUTPUT_SCHEMA}\n\`\`\``,
      });
      try {
        const finalResponse = await chatCompletion(aiConfig, messages, zaiInstance);
        // Track token usage for force-final step
        if (finalResponse.usage && finalResponse.usage.total_tokens > 0) {
          totalPromptTokens += finalResponse.usage.prompt_tokens;
          totalCompletionTokens += finalResponse.usage.completion_tokens;
          totalTokens += finalResponse.usage.total_tokens;
          hasRealTokenUsage = true;
        } else {
          const estimatedCompletion = Math.ceil(finalResponse.content.length / 4);
          const estimatedPrompt = estimatePromptTokens(messages);
          totalTokens += estimatedPrompt + estimatedCompletion;
          totalPromptTokens += estimatedPrompt;
          totalCompletionTokens += estimatedCompletion;
        }
        const finalParsed = parseReviewFromContent(finalResponse.content);
        if (finalParsed) {
          // Run hallucination validation
          const hallucinationResult = validateReviewAgainstDiff(finalParsed, diffRanges);
          if (hallucinationResult.warnings.length > 0) {
            logger.warn('Hallucination guard (force_final)', { count: hallucinationResult.warnings.length, warnings: hallucinationResult.warnings });
          }
          const tokenUsage: TokenUsage = {
            promptTokens: totalPromptTokens,
            completionTokens: totalCompletionTokens,
            totalTokens,
            isEstimated: !hasRealTokenUsage,
          };
          return buildReviewResult(
            finalParsed, agentSteps, modelUsed, totalTokens,
            tokenUsage,
            hallucinationResult.warnings.length > 0 ? hallucinationResult.warnings : undefined,
            maxComments
          );
        }
      } catch { /* */ }
    } else {
      messages.push({
        role: 'user',
        content: 'Please continue. Either call a tool or provide your final review as JSON.',
      });
      pruneMessages();
    }
  }

  // Fallback
  agentSteps.push({ step: 'fallback', description: 'Used fallback parsing', timestamp: new Date().toISOString(), reasoning: 'Agent could not produce structured output, using fallback parsing' });
  return {
    summary: 'Review completed using fallback parsing.',
    overallScore: 'comment',
    comments: [],
    agentSteps,
    modelUsed,
    tokensUsed: totalTokens,
    tokenUsage: {
      promptTokens: totalPromptTokens,
      completionTokens: totalCompletionTokens,
      totalTokens,
      isEstimated: !hasRealTokenUsage,
    },
  };
}

