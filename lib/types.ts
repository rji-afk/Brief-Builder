export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface ExportRequest {
  briefContent: string;
  campaignName: string;
}

export interface ExportResponse {
  success: boolean;
  docUrl?: string;
  error?: string;
}
