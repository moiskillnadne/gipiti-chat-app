export type WebSearchResult = {
  title: string;
  url: string;
  content: string;
  score: number;
  publishedDate?: string;
  rawContent?: string;
};

export type WebSearchResponse = {
  query: string;
  results: WebSearchResult[];
  responseTime: number;
  cached: boolean;
};

export type UrlExtractParams = {
  urls: string[];
  maxContentLength?: number;
};

export type UrlExtractResult = {
  url: string;
  title: string;
  content: string;
  author?: string;
  publishedDate?: string;
  success: boolean;
  error?: string;
};

export type UrlExtractResponse = {
  results: UrlExtractResult[];
  responseTime: number;
  successCount: number;
  failedCount: number;
};
