import Anthropic from "@anthropic-ai/sdk";
import { NextRequest } from "next/server";

const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

const APIFY_BASE = "https://api.apify.com/v2";
const ACTOR_ID = "apify~instagram-scraper";
const OCR_CONCURRENCY = 5;
const POLL_INTERVAL_MS = 6000;
const MAX_POLL_ATTEMPTS = 60; // up to 6 minutes

async function pollRunCompletion(
  runId: string,
  apiKey: string
): Promise<string> {
  for (let i = 0; i < MAX_POLL_ATTEMPTS; i++) {
    await new Promise((res) => setTimeout(res, POLL_INTERVAL_MS));
    const res = await fetch(
      `${APIFY_BASE}/actor-runs/${runId}?token=${apiKey}`
    );
    if (!res.ok) throw new Error(`Failed to poll run status: ${res.status}`);
    const data = await res.json();
    const status: string = data.data?.status ?? "";
    if (status === "SUCCEEDED") return data.data.defaultDatasetId as string;
    if (["FAILED", "ABORTED", "TIMED-OUT"].includes(status)) {
      throw new Error(
        `Apify run ${status}: ${data.data?.statusMessage ?? "no details"}`
      );
    }
  }
  throw new Error("Timed out waiting for Apify run to complete");
}

async function ocrImage(imageUrl: string): Promise<string> {
  try {
    const response = await anthropic.messages.create({
      model: "claude-haiku-4-5-20251001",
      max_tokens: 400,
      messages: [
        {
          role: "user",
          content: [
            {
              type: "image",
              source: { type: "url", url: imageUrl },
            },
            {
              type: "text",
              text: 'Transcribe any visible text in this image exactly as written. If there is no readable text, respond with exactly: [no text]',
            },
          ],
        },
      ],
    });
    const block = response.content[0];
    return block.type === "text" ? block.text.trim() : "[no text]";
  } catch {
    return "[OCR failed]";
  }
}

export async function POST(req: NextRequest) {
  const { handle, apifyApiKey } = await req.json();

  if (!handle || !apifyApiKey) {
    return new Response(
      JSON.stringify({ error: "handle and apifyApiKey are required" }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  const encoder = new TextEncoder();

  const readable = new ReadableStream({
    async start(controller) {
      const send = (data: object) => {
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify(data)}\n\n`)
        );
      };

      try {
        const username = handle.replace(/^@/, "").trim();
        send({ type: "progress", message: `Starting scrape for @${username}…` });

        // Start the Apify run
        const startRes = await fetch(
          `${APIFY_BASE}/acts/${ACTOR_ID}/runs?token=${apifyApiKey}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              usernames: [username],
              resultsType: "posts",
              resultsLimit: 300,
            }),
          }
        );

        if (!startRes.ok) {
          const errText = await startRes.text();
          send({
            type: "error",
            message: `Apify failed to start run (${startRes.status}): ${errText}`,
          });
          controller.close();
          return;
        }

        const startData = await startRes.json();
        const runId: string | undefined = startData.data?.id;
        if (!runId) {
          send({ type: "error", message: "Apify returned no run ID." });
          controller.close();
          return;
        }

        send({
          type: "progress",
          message: `Scraping Instagram… (run ID: ${runId}). This may take 1–3 minutes.`,
        });

        // Poll until done
        let datasetId: string;
        try {
          datasetId = await pollRunCompletion(runId, apifyApiKey);
        } catch (e: unknown) {
          send({
            type: "error",
            message: e instanceof Error ? e.message : String(e),
          });
          controller.close();
          return;
        }

        send({ type: "progress", message: "Scrape complete. Fetching post data…" });

        // Fetch dataset items (up to 500)
        const dataRes = await fetch(
          `${APIFY_BASE}/datasets/${datasetId}/items?token=${apifyApiKey}&limit=500`
        );
        if (!dataRes.ok) {
          send({
            type: "error",
            message: `Failed to fetch dataset (${dataRes.status})`,
          });
          controller.close();
          return;
        }

        const posts: Record<string, unknown>[] = await dataRes.json();

        if (!Array.isArray(posts) || posts.length === 0) {
          send({
            type: "error",
            message:
              "No posts returned. The account may be private, the handle incorrect, or the scrape timed out.",
          });
          controller.close();
          return;
        }

        send({
          type: "progress",
          message: `Fetched ${posts.length} posts. Ranking by likes and comments…`,
        });

        const getLikes = (p: Record<string, unknown>) =>
          typeof p.likesCount === "number" ? p.likesCount : 0;
        const getComments = (p: Record<string, unknown>) =>
          typeof p.commentsCount === "number" ? p.commentsCount : 0;

        const byLikes = [...posts]
          .sort((a, b) => getLikes(b) - getLikes(a))
          .slice(0, 50);

        const byComments = [...posts]
          .sort((a, b) => getComments(b) - getComments(a))
          .slice(0, 50);

        // Deduplicate for OCR
        const seen = new Set<string>();
        const toOcr: Record<string, unknown>[] = [];
        for (const p of [...byLikes, ...byComments]) {
          const url = String(
            p.url ?? `https://www.instagram.com/p/${p.shortCode}/`
          );
          if (!seen.has(url)) {
            seen.add(url);
            toOcr.push(p);
          }
        }

        send({
          type: "progress",
          message: `Running OCR on ${toOcr.length} unique posts via Claude Vision…`,
        });

        // OCR in concurrent batches
        const ocrMap: Record<string, string> = {};
        for (let i = 0; i < toOcr.length; i += OCR_CONCURRENCY) {
          const batch = toOcr.slice(i, i + OCR_CONCURRENCY);
          const end = Math.min(i + OCR_CONCURRENCY, toOcr.length);
          send({
            type: "progress",
            message: `OCR: posts ${i + 1}–${end} of ${toOcr.length}…`,
          });
          await Promise.all(
            batch.map(async (post) => {
              const postUrl = String(
                post.url ?? `https://www.instagram.com/p/${post.shortCode}/`
              );
              const imageUrl =
                typeof post.displayUrl === "string"
                  ? post.displayUrl
                  : typeof post.thumbnailUrl === "string"
                  ? post.thumbnailUrl
                  : null;
              ocrMap[postUrl] = imageUrl
                ? await ocrImage(imageUrl)
                : "[no image available]";
            })
          );
        }

        send({ type: "progress", message: "Building final report…" });

        const formatPost = (
          post: Record<string, unknown>,
          rank: number
        ) => {
          const url = String(
            post.url ?? `https://www.instagram.com/p/${post.shortCode}/`
          );
          return {
            rank,
            url,
            date: post.timestamp ?? null,
            likes: getLikes(post),
            comments: getComments(post),
            caption: typeof post.caption === "string" ? post.caption : "",
            imageText: ocrMap[url] ?? "[not processed]",
          };
        };

        send({
          type: "result",
          totalFetched: posts.length,
          handle: username,
          byLikes: byLikes.map(formatPost),
          byComments: byComments.map(formatPost),
        });
      } catch (e: unknown) {
        send({
          type: "error",
          message: e instanceof Error ? e.message : "An unexpected error occurred",
        });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(readable, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      "X-Accel-Buffering": "no",
    },
  });
}
