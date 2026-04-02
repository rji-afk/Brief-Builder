"use client";

import { useState, useRef, useEffect } from "react";

interface PostEntry {
  rank: number;
  url: string;
  date: string | null;
  likes: number;
  comments: number;
  caption: string;
  imageText: string;
}

interface Result {
  totalFetched: number;
  handle: string;
  byLikes: PostEntry[];
  byComments: PostEntry[];
}

function formatDate(iso: string | null): string {
  if (!iso) return "Unknown date";
  try {
    return new Date(iso).toLocaleDateString("en-AU", {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  } catch {
    return iso;
  }
}

function formatNumber(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString();
}

function PostCard({ post }: { post: PostEntry }) {
  const [captionExpanded, setCaptionExpanded] = useState(false);
  const captionPreview =
    post.caption.length > 200
      ? post.caption.slice(0, 200) + "…"
      : post.caption;

  return (
    <div className="bg-white border border-xero-border rounded-xl p-4 shadow-sm">
      {/* Rank + meta row */}
      <div className="flex items-start gap-3">
        <div className="flex-shrink-0 w-9 h-9 rounded-lg bg-xero-navy text-white text-sm font-bold flex items-center justify-center">
          {post.rank}
        </div>
        <div className="flex-1 min-w-0">
          <a
            href={post.url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-xero-blue hover:underline text-sm font-medium truncate block"
          >
            {post.url}
          </a>
          <p className="text-xs text-gray-400 mt-0.5">{formatDate(post.date)}</p>
        </div>
      </div>

      {/* Stats */}
      <div className="flex gap-4 mt-3">
        <div className="flex items-center gap-1.5 text-sm text-gray-600">
          <svg viewBox="0 0 20 20" fill="currentColor" className="w-4 h-4 text-rose-400">
            <path
              fillRule="evenodd"
              d="M3.172 5.172a4 4 0 015.656 0L10 6.343l1.172-1.171a4 4 0 115.656 5.656L10 17.657l-6.828-6.829a4 4 0 010-5.656z"
              clipRule="evenodd"
            />
          </svg>
          <span className="font-semibold text-gray-800">{formatNumber(post.likes)}</span>
          <span className="text-gray-400">likes</span>
        </div>
        <div className="flex items-center gap-1.5 text-sm text-gray-600">
          <svg viewBox="0 0 20 20" fill="currentColor" className="w-4 h-4 text-xero-blue">
            <path
              fillRule="evenodd"
              d="M18 10c0 3.866-3.582 7-8 7a8.841 8.841 0 01-4.083-.98L2 17l1.338-3.123C2.493 12.767 2 11.434 2 10c0-3.866 3.582-7 8-7s8 3.134 8 7zM7 9H5v2h2V9zm8 0h-2v2h2V9zM9 9h2v2H9V9z"
              clipRule="evenodd"
            />
          </svg>
          <span className="font-semibold text-gray-800">{formatNumber(post.comments)}</span>
          <span className="text-gray-400">comments</span>
        </div>
      </div>

      {/* Caption */}
      {post.caption && (
        <div className="mt-3">
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">
            Caption
          </p>
          <p className="text-sm text-gray-700 whitespace-pre-wrap leading-relaxed">
            {captionExpanded ? post.caption : captionPreview}
          </p>
          {post.caption.length > 200 && (
            <button
              onClick={() => setCaptionExpanded((v) => !v)}
              className="text-xs text-xero-blue mt-1 hover:underline"
            >
              {captionExpanded ? "Show less" : "Show more"}
            </button>
          )}
        </div>
      )}

      {/* Image text */}
      <div className="mt-3">
        <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">
          Text in image
        </p>
        <p className="text-sm text-gray-700 whitespace-pre-wrap bg-xero-gray rounded-lg px-3 py-2">
          {post.imageText}
        </p>
      </div>
    </div>
  );
}

function ResultsSection({
  posts,
  label,
  icon,
}: {
  posts: PostEntry[];
  label: string;
  icon: React.ReactNode;
}) {
  return (
    <div>
      <div className="flex items-center gap-2 mb-4">
        {icon}
        <h2 className="text-lg font-semibold text-xero-navy">{label}</h2>
        <span className="ml-auto text-sm text-gray-400">
          {posts.length} posts
        </span>
      </div>
      <div className="space-y-3">
        {posts.map((p) => (
          <PostCard key={p.url} post={p} />
        ))}
      </div>
    </div>
  );
}

export default function InstagramFetcher() {
  const [handle, setHandle] = useState("");
  const [apifyKey, setApifyKey] = useState("");
  const [isRunning, setIsRunning] = useState(false);
  const [progressLog, setProgressLog] = useState<string[]>([]);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"likes" | "comments">("likes");
  const progressEndRef = useRef<HTMLDivElement>(null);

  // Persist Apify key in localStorage
  useEffect(() => {
    const saved = localStorage.getItem("apify_key");
    if (saved) setApifyKey(saved);
  }, []);

  useEffect(() => {
    if (apifyKey) localStorage.setItem("apify_key", apifyKey);
  }, [apifyKey]);

  useEffect(() => {
    progressEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [progressLog]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!handle.trim() || !apifyKey.trim() || isRunning) return;

    setIsRunning(true);
    setProgressLog([]);
    setResult(null);
    setError(null);

    try {
      const res = await fetch("/api/instagram", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          handle: handle.trim(),
          apifyApiKey: apifyKey.trim(),
        }),
      });

      if (!res.ok || !res.body) {
        setError(`Request failed: ${res.status}`);
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        // Parse SSE lines
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          try {
            const evt = JSON.parse(line.slice(6));
            if (evt.type === "progress") {
              setProgressLog((prev) => [...prev, evt.message]);
            } else if (evt.type === "result") {
              setResult(evt as Result);
              setProgressLog((prev) => [
                ...prev,
                `Done! Fetched ${evt.totalFetched} posts total.`,
              ]);
            } else if (evt.type === "error") {
              setError(evt.message);
            }
          } catch {
            // ignore malformed lines
          }
        }
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Network error");
    } finally {
      setIsRunning(false);
    }
  };

  return (
    <div className="min-h-screen bg-xero-gray">
      {/* Header */}
      <header className="bg-xero-navy text-white px-6 py-4 shadow-lg">
        <div className="max-w-5xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 bg-xero-teal rounded-lg flex items-center justify-center">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                className="w-5 h-5 text-white"
              >
                <rect x="2" y="2" width="20" height="20" rx="5" ry="5" />
                <circle cx="12" cy="12" r="3" />
                <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
              </svg>
            </div>
            <div>
              <h1 className="font-semibold text-lg leading-tight">
                Instagram Post Fetcher
              </h1>
              <p className="text-xero-teal text-xs">Xero Marketing</p>
            </div>
          </div>
          <a
            href="/"
            className="text-white/60 hover:text-white text-sm transition-colors"
          >
            ← Brief Builder
          </a>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 py-8">
        {/* Input Form */}
        <div className="bg-white border border-xero-border rounded-2xl p-6 shadow-sm mb-6">
          <h2 className="text-xero-navy font-semibold text-base mb-4">
            Fetch Instagram Posts
          </h2>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="handle"
                  className="block text-sm font-medium text-gray-700 mb-1"
                >
                  Instagram Handle
                </label>
                <input
                  id="handle"
                  type="text"
                  value={handle}
                  onChange={(e) => setHandle(e.target.value)}
                  placeholder="@username or username"
                  disabled={isRunning}
                  className="w-full rounded-xl border border-xero-border bg-xero-gray px-4 py-2.5 text-sm text-xero-navy placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-xero-blue focus:border-transparent disabled:opacity-50"
                />
              </div>
              <div>
                <label
                  htmlFor="apify-key"
                  className="block text-sm font-medium text-gray-700 mb-1"
                >
                  Apify API Key
                </label>
                <input
                  id="apify-key"
                  type="password"
                  value={apifyKey}
                  onChange={(e) => setApifyKey(e.target.value)}
                  placeholder="apify_api_…"
                  disabled={isRunning}
                  className="w-full rounded-xl border border-xero-border bg-xero-gray px-4 py-2.5 text-sm text-xero-navy placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-xero-blue focus:border-transparent disabled:opacity-50"
                />
                <p className="text-xs text-gray-400 mt-1">
                  Saved locally in your browser. Get one at{" "}
                  <span className="text-xero-blue">apify.com</span>.
                </p>
              </div>
            </div>
            <button
              type="submit"
              disabled={!handle.trim() || !apifyKey.trim() || isRunning}
              className="w-full sm:w-auto px-6 py-2.5 bg-xero-blue text-white text-sm font-medium rounded-xl hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors flex items-center gap-2"
            >
              {isRunning ? (
                <>
                  <svg
                    className="w-4 h-4 animate-spin"
                    viewBox="0 0 24 24"
                    fill="none"
                  >
                    <circle
                      className="opacity-25"
                      cx="12"
                      cy="12"
                      r="10"
                      stroke="currentColor"
                      strokeWidth="4"
                    />
                    <path
                      className="opacity-75"
                      fill="currentColor"
                      d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
                    />
                  </svg>
                  Running…
                </>
              ) : (
                <>
                  <svg
                    viewBox="0 0 20 20"
                    fill="currentColor"
                    className="w-4 h-4"
                  >
                    <path
                      fillRule="evenodd"
                      d="M3 3a1 1 0 000 2v8a2 2 0 002 2h2.586l-1.293 1.293a1 1 0 101.414 1.414L10 15.414l2.293 2.293a1 1 0 001.414-1.414L12.414 15H15a2 2 0 002-2V5a1 1 0 100-2H3zm11 4a1 1 0 10-2 0v4a1 1 0 102 0V7zm-3 1a1 1 0 10-2 0v3a1 1 0 102 0V8zM8 9a1 1 0 00-2 0v2a1 1 0 102 0V9z"
                      clipRule="evenodd"
                    />
                  </svg>
                  Fetch &amp; Rank Posts
                </>
              )}
            </button>
          </form>
        </div>

        {/* Progress log */}
        {progressLog.length > 0 && (
          <div className="bg-xero-navy text-white rounded-2xl p-4 mb-6 shadow-sm">
            <p className="text-xero-teal text-xs font-semibold uppercase tracking-wide mb-2">
              Progress
            </p>
            <div className="space-y-1 max-h-40 overflow-y-auto">
              {progressLog.map((msg, i) => (
                <p key={i} className="text-sm font-mono opacity-80">
                  <span className="text-xero-teal mr-2">›</span>
                  {msg}
                </p>
              ))}
              <div ref={progressEndRef} />
            </div>
          </div>
        )}

        {/* Error */}
        {error && (
          <div className="bg-red-50 border border-red-200 rounded-2xl p-4 mb-6">
            <p className="text-sm text-red-700">
              <span className="font-semibold">Error:</span> {error}
            </p>
          </div>
        )}

        {/* Results */}
        {result && (
          <div>
            {/* Summary banner */}
            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl px-5 py-4 mb-6 flex items-center gap-3">
              <svg
                viewBox="0 0 20 20"
                fill="currentColor"
                className="w-5 h-5 text-emerald-600 flex-shrink-0"
              >
                <path
                  fillRule="evenodd"
                  d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z"
                  clipRule="evenodd"
                />
              </svg>
              <p className="text-sm text-emerald-800">
                <span className="font-semibold">@{result.handle}</span> —
                analysed{" "}
                <span className="font-semibold">{result.totalFetched}</span>{" "}
                posts, ranked top 50 by likes and comments.
              </p>
            </div>

            {/* Tab switcher */}
            <div className="flex gap-2 mb-6">
              <button
                onClick={() => setActiveTab("likes")}
                className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium transition-colors ${
                  activeTab === "likes"
                    ? "bg-xero-navy text-white"
                    : "bg-white border border-xero-border text-xero-navy hover:bg-xero-light"
                }`}
              >
                <svg
                  viewBox="0 0 20 20"
                  fill="currentColor"
                  className="w-4 h-4 text-rose-400"
                >
                  <path
                    fillRule="evenodd"
                    d="M3.172 5.172a4 4 0 015.656 0L10 6.343l1.172-1.171a4 4 0 115.656 5.656L10 17.657l-6.828-6.829a4 4 0 010-5.656z"
                    clipRule="evenodd"
                  />
                </svg>
                Top 50 by Likes
              </button>
              <button
                onClick={() => setActiveTab("comments")}
                className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium transition-colors ${
                  activeTab === "comments"
                    ? "bg-xero-navy text-white"
                    : "bg-white border border-xero-border text-xero-navy hover:bg-xero-light"
                }`}
              >
                <svg
                  viewBox="0 0 20 20"
                  fill="currentColor"
                  className="w-4 h-4 text-xero-blue"
                >
                  <path
                    fillRule="evenodd"
                    d="M18 10c0 3.866-3.582 7-8 7a8.841 8.841 0 01-4.083-.98L2 17l1.338-3.123C2.493 12.767 2 11.434 2 10c0-3.866 3.582-7 8-7s8 3.134 8 7zM7 9H5v2h2V9zm8 0h-2v2h2V9zM9 9h2v2H9V9z"
                    clipRule="evenodd"
                  />
                </svg>
                Top 50 by Comments
              </button>
            </div>

            {activeTab === "likes" && (
              <ResultsSection
                posts={result.byLikes}
                label="Top 50 Posts by Likes"
                icon={
                  <svg
                    viewBox="0 0 20 20"
                    fill="currentColor"
                    className="w-5 h-5 text-rose-400"
                  >
                    <path
                      fillRule="evenodd"
                      d="M3.172 5.172a4 4 0 015.656 0L10 6.343l1.172-1.171a4 4 0 115.656 5.656L10 17.657l-6.828-6.829a4 4 0 010-5.656z"
                      clipRule="evenodd"
                    />
                  </svg>
                }
              />
            )}

            {activeTab === "comments" && (
              <ResultsSection
                posts={result.byComments}
                label="Top 50 Posts by Comments"
                icon={
                  <svg
                    viewBox="0 0 20 20"
                    fill="currentColor"
                    className="w-5 h-5 text-xero-blue"
                  >
                    <path
                      fillRule="evenodd"
                      d="M18 10c0 3.866-3.582 7-8 7a8.841 8.841 0 01-4.083-.98L2 17l1.338-3.123C2.493 12.767 2 11.434 2 10c0-3.866 3.582-7 8-7s8 3.134 8 7zM7 9H5v2h2V9zm8 0h-2v2h2V9zM9 9h2v2H9V9z"
                      clipRule="evenodd"
                    />
                  </svg>
                }
              />
            )}
          </div>
        )}
      </main>
    </div>
  );
}
