"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import Message from "./Message";
import { ChatMessage } from "@/lib/types";

// Web Speech API types
interface SpeechRecognitionEvent extends Event {
  results: SpeechRecognitionResultList;
}
interface SpeechRecognitionResultList {
  length: number;
  [index: number]: SpeechRecognitionResult;
}
interface SpeechRecognitionResult {
  isFinal: boolean;
  [index: number]: SpeechRecognitionAlternative;
}
interface SpeechRecognitionAlternative {
  transcript: string;
}
interface SpeechRecognition extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEvent) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start(): void;
  stop(): void;
}
declare global {
  interface Window {
    SpeechRecognition: new () => SpeechRecognition;
    webkitSpeechRecognition: new () => SpeechRecognition;
  }
}

const BRIEF_MARKER = "### CREATIVE BRIEF";

function extractBriefContent(messages: ChatMessage[]): string | null {
  for (const msg of [...messages].reverse()) {
    if (msg.role === "assistant" && msg.content.includes(BRIEF_MARKER)) {
      const idx = msg.content.indexOf(BRIEF_MARKER);
      return msg.content.slice(idx);
    }
  }
  return null;
}

function extractCampaignName(briefContent: string): string {
  const match = briefContent.match(/\*\*Campaign Name:\*\*\s*(.+)/);
  return match ? match[1].trim() : "Campaign";
}

export default function ChatInterface() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState("");
  const [exportStatus, setExportStatus] = useState<
    "idle" | "exporting" | "success" | "error"
  >("idle");
  const [exportUrl, setExportUrl] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [voiceSupported, setVoiceSupported] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const recognitionRef = useRef<SpeechRecognition | null>(null);
  const hasGreeted = useRef(false);

  const briefContent = extractBriefContent(messages);
  const briefReady = briefContent !== null;

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, interimTranscript]);

  // Check voice support on mount
  useEffect(() => {
    setVoiceSupported(
      typeof window !== "undefined" &&
        ("SpeechRecognition" in window || "webkitSpeechRecognition" in window)
    );
  }, []);

  // Voice recording
  const startRecording = useCallback(() => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return;

    const recognition = new SR();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = "en-US";

    recognition.onresult = (event: SpeechRecognitionEvent) => {
      let finalText = "";
      let interimText = "";
      for (let i = 0; i < event.results.length; i++) {
        if (event.results[i].isFinal) {
          finalText += event.results[i][0].transcript;
        } else {
          interimText += event.results[i][0].transcript;
        }
      }
      if (finalText) setInput((prev) => prev + finalText);
      setInterimTranscript(interimText);
    };

    recognition.onend = () => {
      setIsRecording(false);
      setInterimTranscript("");
    };

    recognition.onerror = () => {
      setIsRecording(false);
      setInterimTranscript("");
    };

    recognition.start();
    recognitionRef.current = recognition;
    setIsRecording(true);
  }, []);

  const stopRecording = useCallback(() => {
    if (recognitionRef.current) {
      recognitionRef.current.stop();
      recognitionRef.current = null;
    }
    setIsRecording(false);
    setInterimTranscript("");
  }, []);

  const toggleRecording = () => {
    if (isRecording) {
      stopRecording();
    } else {
      startRecording();
    }
  };

  // Trigger initial greeting from the AI
  const sendGreeting = useCallback(async () => {
    if (hasGreeted.current) return;
    hasGreeted.current = true;

    setIsStreaming(true);
    setMessages([{ role: "assistant", content: "" }]);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: [] }),
      });

      if (!res.ok || !res.body) throw new Error("Failed to start conversation");

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let accumulated = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        accumulated += decoder.decode(value, { stream: true });
        setMessages([{ role: "assistant", content: accumulated }]);
      }
    } catch (err) {
      console.error(err);
      setMessages([
        {
          role: "assistant",
          content:
            "Hi! I'm your Xero Creative Brief Builder. I'm here to help you build a clear, sharp creative brief. Let's start — what's the name of this campaign or project?",
        },
      ]);
    } finally {
      setIsStreaming(false);
      inputRef.current?.focus();
    }
  }, []);

  useEffect(() => {
    sendGreeting();
  }, [sendGreeting]);

  const sendMessage = async (overrideText?: string) => {
    const userText = (overrideText ?? input).trim();
    if (!userText || isStreaming) return;

    if (isRecording) stopRecording();
    setInput("");
    setInterimTranscript("");

    const updatedMessages: ChatMessage[] = [
      ...messages,
      { role: "user", content: userText },
      { role: "assistant", content: "" },
    ];
    setMessages(updatedMessages);
    setIsStreaming(true);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: updatedMessages.slice(0, -1),
        }),
      });

      if (!res.ok || !res.body) throw new Error("Request failed");

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let accumulated = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        accumulated += decoder.decode(value, { stream: true });
        setMessages((prev) => {
          const next = [...prev];
          next[next.length - 1] = { role: "assistant", content: accumulated };
          return next;
        });
      }
    } catch (err) {
      console.error(err);
      setMessages((prev) => {
        const next = [...prev];
        next[next.length - 1] = {
          role: "assistant",
          content: "Sorry, something went wrong. Please try again.",
        };
        return next;
      });
    } finally {
      setIsStreaming(false);
      inputRef.current?.focus();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  const handleCopyBrief = async () => {
    if (!briefContent) return;
    await navigator.clipboard.writeText(briefContent);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleExportToGoogleDocs = async () => {
    if (!briefContent) return;
    setExportStatus("exporting");
    setExportError(null);

    try {
      const res = await fetch("/api/export-doc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          briefContent,
          campaignName: extractCampaignName(briefContent),
        }),
      });

      const data = await res.json();

      if (data.success && data.docUrl) {
        setExportUrl(data.docUrl);
        setExportStatus("success");
      } else {
        setExportError(data.error ?? "Export failed.");
        setExportStatus("error");
      }
    } catch (err) {
      console.error(err);
      setExportError("Network error. Please try again.");
      setExportStatus("error");
    }
  };

  const handleReset = () => {
    if (isRecording) stopRecording();
    hasGreeted.current = false;
    setMessages([]);
    setInput("");
    setInterimTranscript("");
    setExportStatus("idle");
    setExportUrl(null);
    setExportError(null);
    setCopied(false);
    sendGreeting();
  };

  const displayInput = input + interimTranscript;

  return (
    <div className="flex flex-col h-screen bg-xero-gray">
      {/* Header */}
      <header className="bg-xero-navy text-white px-6 py-4 flex items-center justify-between shadow-lg flex-shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 bg-xero-teal rounded-lg flex items-center justify-center">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              className="w-5 h-5 text-white"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
              />
            </svg>
          </div>
          <div>
            <h1 className="font-semibold text-lg leading-tight">
              Creative Brief Builder
            </h1>
            <p className="text-xero-teal text-xs">Xero Marketing</p>
          </div>
        </div>

        <button
          onClick={handleReset}
          className="text-white/60 hover:text-white text-sm flex items-center gap-1.5 transition-colors"
          title="Start a new brief"
        >
          <svg viewBox="0 0 20 20" fill="currentColor" className="w-4 h-4">
            <path
              fillRule="evenodd"
              d="M4 2a1 1 0 011 1v2.101a7.002 7.002 0 0111.601 2.566 1 1 0 11-1.885.666A5.002 5.002 0 005.999 7H9a1 1 0 010 2H4a1 1 0 01-1-1V3a1 1 0 011-1zm.008 9.057a1 1 0 011.276.61A5.002 5.002 0 0014.001 13H11a1 1 0 110-2h5a1 1 0 011 1v5a1 1 0 11-2 0v-2.101a7.002 7.002 0 01-11.601-2.566 1 1 0 01.61-1.276z"
              clipRule="evenodd"
            />
          </svg>
          New Brief
        </button>
      </header>

      {/* Brief Ready Banner */}
      {briefReady && (
        <div className="bg-emerald-50 border-b border-emerald-200 px-6 py-3 flex items-center justify-between flex-shrink-0">
          <div className="flex items-center gap-2 text-emerald-800">
            <svg
              viewBox="0 0 20 20"
              fill="currentColor"
              className="w-5 h-5 text-emerald-600"
            >
              <path
                fillRule="evenodd"
                d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z"
                clipRule="evenodd"
              />
            </svg>
            <span className="text-sm font-medium">Your brief is ready!</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handleCopyBrief}
              className="flex items-center gap-1.5 text-sm text-emerald-700 hover:text-emerald-900 bg-white border border-emerald-300 px-3 py-1.5 rounded-lg transition-colors"
            >
              {copied ? (
                <>
                  <svg viewBox="0 0 20 20" fill="currentColor" className="w-4 h-4">
                    <path
                      fillRule="evenodd"
                      d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                      clipRule="evenodd"
                    />
                  </svg>
                  Copied!
                </>
              ) : (
                <>
                  <svg viewBox="0 0 20 20" fill="currentColor" className="w-4 h-4">
                    <path d="M8 3a1 1 0 011-1h2a1 1 0 110 2H9a1 1 0 01-1-1z" />
                    <path d="M6 3a2 2 0 00-2 2v11a2 2 0 002 2h8a2 2 0 002-2V5a2 2 0 00-2-2 3 3 0 01-3 3H9a3 3 0 01-3-3z" />
                  </svg>
                  Copy Brief
                </>
              )}
            </button>

            {exportStatus === "success" && exportUrl ? (
              <a
                href={exportUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1.5 text-sm text-white bg-xero-blue hover:bg-blue-700 px-3 py-1.5 rounded-lg transition-colors"
              >
                <svg viewBox="0 0 20 20" fill="currentColor" className="w-4 h-4">
                  <path d="M11 3a1 1 0 100 2h2.586l-6.293 6.293a1 1 0 101.414 1.414L15 6.414V9a1 1 0 102 0V4a1 1 0 00-1-1h-5z" />
                  <path d="M5 5a2 2 0 00-2 2v8a2 2 0 002 2h8a2 2 0 002-2v-3a1 1 0 10-2 0v3H5V7h3a1 1 0 000-2H5z" />
                </svg>
                Open in Google Docs
              </a>
            ) : (
              <button
                onClick={handleExportToGoogleDocs}
                disabled={exportStatus === "exporting"}
                className="flex items-center gap-1.5 text-sm text-white bg-xero-blue hover:bg-blue-700 disabled:opacity-60 disabled:cursor-not-allowed px-3 py-1.5 rounded-lg transition-colors"
              >
                {exportStatus === "exporting" ? (
                  <>
                    <svg className="w-4 h-4 animate-spin" viewBox="0 0 24 24" fill="none">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                    </svg>
                    Exporting…
                  </>
                ) : (
                  <>
                    <svg viewBox="0 0 20 20" fill="currentColor" className="w-4 h-4">
                      <path fillRule="evenodd" d="M3 17a1 1 0 011-1h12a1 1 0 110 2H4a1 1 0 01-1-1zm3.293-7.707a1 1 0 011.414 0L9 10.586V3a1 1 0 112 0v7.586l1.293-1.293a1 1 0 111.414 1.414l-3 3a1 1 0 01-1.414 0l-3-3a1 1 0 010-1.414z" clipRule="evenodd" />
                    </svg>
                    Export to Google Docs
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Export error */}
      {exportStatus === "error" && exportError && (
        <div className="bg-red-50 border-b border-red-200 px-6 py-2 flex-shrink-0">
          <p className="text-sm text-red-700">
            <span className="font-medium">Export failed:</span> {exportError}
          </p>
        </div>
      )}

      {/* Messages */}
      <main className="flex-1 overflow-y-auto px-4 py-6">
        <div className="max-w-3xl mx-auto">
          {messages.map((msg, i) => (
            <Message key={i} message={msg} />
          ))}

          {/* Streaming indicator */}
          {isStreaming &&
            messages.length > 0 &&
            messages[messages.length - 1].content === "" && (
              <div className="flex justify-start mb-4">
                <div className="flex-shrink-0 w-8 h-8 rounded-full bg-xero-blue flex items-center justify-center mr-3">
                  <span className="text-white text-xs font-bold">X</span>
                </div>
                <div className="bg-white border border-xero-border rounded-2xl rounded-bl-sm px-4 py-3 shadow-sm">
                  <div className="flex gap-1.5 items-center h-5">
                    <span className="w-2 h-2 bg-xero-blue rounded-full animate-bounce [animation-delay:-0.3s]" />
                    <span className="w-2 h-2 bg-xero-blue rounded-full animate-bounce [animation-delay:-0.15s]" />
                    <span className="w-2 h-2 bg-xero-blue rounded-full animate-bounce" />
                  </div>
                </div>
              </div>
            )}

          <div ref={messagesEndRef} />
        </div>
      </main>

      {/* Recording indicator */}
      {isRecording && (
        <div className="bg-red-50 border-t border-red-200 px-6 py-2 flex items-center gap-2 flex-shrink-0">
          <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse" />
          <span className="text-sm text-red-700 font-medium">Listening…</span>
          {interimTranscript && (
            <span className="text-sm text-red-500 italic truncate">
              {interimTranscript}
            </span>
          )}
        </div>
      )}

      {/* Input area */}
      <footer className="bg-white border-t border-xero-border px-4 py-4 flex-shrink-0">
        <div className="max-w-3xl mx-auto flex gap-2 items-end">
          {/* Microphone button */}
          {voiceSupported && (
            <button
              onClick={toggleRecording}
              disabled={isStreaming}
              title={isRecording ? "Stop recording" : "Speak your answer"}
              className={`flex-shrink-0 w-11 h-11 rounded-xl flex items-center justify-center transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                isRecording
                  ? "bg-red-500 hover:bg-red-600 text-white"
                  : "bg-xero-gray border border-xero-border text-xero-navy hover:bg-xero-light"
              }`}
            >
              {isRecording ? (
                /* Stop icon */
                <svg viewBox="0 0 20 20" fill="currentColor" className="w-4 h-4">
                  <rect x="4" y="4" width="12" height="12" rx="1" />
                </svg>
              ) : (
                /* Mic icon */
                <svg viewBox="0 0 20 20" fill="currentColor" className="w-4 h-4">
                  <path
                    fillRule="evenodd"
                    d="M7 4a3 3 0 016 0v4a3 3 0 11-6 0V4zm4 10.93A7.001 7.001 0 0017 8a1 1 0 10-2 0A5 5 0 015 8a1 1 0 00-2 0 7.001 7.001 0 006 6.93V17H6a1 1 0 100 2h8a1 1 0 100-2h-3v-2.07z"
                    clipRule="evenodd"
                  />
                </svg>
              )}
            </button>
          )}

          <textarea
            ref={inputRef}
            value={displayInput}
            onChange={(e) => {
              if (!isRecording) setInput(e.target.value);
            }}
            onKeyDown={handleKeyDown}
            placeholder={
              isStreaming
                ? "Waiting for response…"
                : isRecording
                ? "Speak now — or type…"
                : voiceSupported
                ? "Type your answer, or use the mic →"
                : "Type your answer…"
            }
            disabled={isStreaming}
            rows={1}
            className="flex-1 resize-none rounded-xl border border-xero-border bg-xero-gray px-4 py-3 text-sm text-xero-navy placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-xero-blue focus:border-transparent disabled:opacity-50 disabled:cursor-not-allowed max-h-40 overflow-y-auto"
            style={{ minHeight: "48px" }}
            onInput={(e) => {
              const el = e.currentTarget;
              el.style.height = "auto";
              el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
            }}
          />

          <button
            onClick={() => sendMessage()}
            disabled={!displayInput.trim() || isStreaming}
            className="flex-shrink-0 w-11 h-11 rounded-xl bg-xero-blue text-white flex items-center justify-center hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            aria-label="Send message"
          >
            <svg viewBox="0 0 20 20" fill="currentColor" className="w-5 h-5">
              <path d="M10.894 2.553a1 1 0 00-1.788 0l-7 14a1 1 0 001.169 1.409l5-1.429A1 1 0 009 15.571V11a1 1 0 112 0v4.571a1 1 0 00.725.962l5 1.428a1 1 0 001.17-1.408l-7-14z" />
            </svg>
          </button>
        </div>

        <p className="max-w-3xl mx-auto mt-2 text-xs text-gray-400 text-center">
          {voiceSupported
            ? "Tap the mic to speak · Enter to send · Shift+Enter for new line"
            : "Press Enter to send · Shift+Enter for new line"}
        </p>
      </footer>
    </div>
  );
}
