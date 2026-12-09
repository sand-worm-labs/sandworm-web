export enum MessageRole {
  USER      = 'user',
  ASSISTANT = 'assistant',
  SYSTEM    = 'system',
  TOOL      = 'tool',
}

export enum FinishReason {
  STOP           = 'stop',
  TOOL_CALLS     = 'tool_calls',
  LENGTH         = 'length',
  CONTENT_FILTER = 'content_filter',
  ERROR          = 'error',
}

export interface MessageUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  reasoningTokens?: number;
  cachedTokens?: number;
}

export interface MessageAttachment {
  type: 'image' | 'file';
  url: string;
  mimeType?: string;
  name?: string;
  size?: number;
}