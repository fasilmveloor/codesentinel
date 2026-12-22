/**
 * Shared type definitions for the CodeSentinel review agent.
 */

// --- Types ---

export interface ReviewCommentResult {
  filePath: string;
  line: number | null;
  side: 'LEFT' | 'RIGHT' | null;
  body: string;
  severity: 'info' | 'warning' | 'error' | 'critical';
}

export interface AgentStep {
  step: string;
  description: string;
  tool?: string;
  timestamp: string;
  reasoning?: string;     // WHY the agent decided to take this step
  conclusion?: string;    // WHAT the agent concluded from this step
  evidence?: string;      // KEY evidence/snippet that informed the conclusion
  durationMs?: number;    // How long this step took
}

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  /** Whether these are actual API-reported values or estimates */
  isEstimated: boolean;
}

export interface ReviewResult {
  summary: string;
  overallScore: 'approve' | 'request_changes' | 'comment';
  comments: ReviewCommentResult[];
  agentSteps: AgentStep[];
  modelUsed: string;
  tokensUsed: number;
  tokenUsage?: TokenUsage;
  hallucinationWarnings?: string[];
}

export interface ToolContext {
  platform: 'github' | 'gitlab';
  owner: string;
  repo: string;
  prNumber: number;
  diff: string;
  installationId?: number;
  gitlabHost?: string;
  // For targeted re-reviews triggered by comment commands
  focusFile?: string;
  focusQuestion?: string;
  // Repository ID for historical context lookups
  repositoryId?: string;
  // Review mode: 'fix' for fix suggestions, 'explain' for code explanation
  reviewMode?: 'fix' | 'explain';
}

// AI Provider configuration
export interface AIProviderConfig {
  provider: 'z-ai' | 'openai-compatible';
  model: string;
  apiKey?: string;
  baseUrl?: string;
  temperature: number;
  maxSteps: number;
}

