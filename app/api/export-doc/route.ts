import { google } from "googleapis";
import { ExportRequest, ExportResponse } from "@/lib/types";

// Google Docs export using a Service Account.
// Required environment variables:
//   GOOGLE_SERVICE_ACCOUNT_EMAIL  — service account email
//   GOOGLE_SERVICE_ACCOUNT_KEY    — service account private key (PEM, with \n for newlines)
//   GOOGLE_DRIVE_FOLDER_ID        — (optional) Drive folder ID to create docs in
//
// If credentials are not configured, returns a "not configured" error so the
// frontend can fall back to copy-to-clipboard gracefully.

function getGoogleAuth() {
  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
  const key = process.env.GOOGLE_SERVICE_ACCOUNT_KEY;

  if (!email || !key) return null;

  const auth = new google.auth.GoogleAuth({
    credentials: {
      client_email: email,
      private_key: key.replace(/\\n/g, "\n"),
    },
    scopes: [
      "https://www.googleapis.com/auth/documents",
      "https://www.googleapis.com/auth/drive",
    ],
  });

  return auth;
}

export async function POST(req: Request): Promise<Response> {
  try {
    const { briefContent, campaignName }: ExportRequest = await req.json();

    if (!briefContent || !campaignName) {
      return Response.json(
        { success: false, error: "Missing briefContent or campaignName" },
        { status: 400 }
      );
    }

    const auth = getGoogleAuth();
    if (!auth) {
      return Response.json({
        success: false,
        error:
          "Google Docs export is not configured. Set GOOGLE_SERVICE_ACCOUNT_EMAIL and GOOGLE_SERVICE_ACCOUNT_KEY in your environment variables.",
      } satisfies ExportResponse);
    }

    const docs = google.docs({ version: "v1", auth });
    const drive = google.drive({ version: "v3", auth });

    // Format title: "Campaign Name — Creative Brief — YYYY-MM-DD"
    const today = new Date().toISOString().split("T")[0];
    const docTitle = `${campaignName} — Creative Brief — ${today}`;

    // Create the document
    const createRes = await docs.documents.create({
      requestBody: { title: docTitle },
    });

    const docId = createRes.data.documentId;
    if (!docId) throw new Error("Failed to create Google Doc");

    // Move to folder if configured
    const folderId = process.env.GOOGLE_DRIVE_FOLDER_ID;
    if (folderId) {
      const fileRes = await drive.files.get({
        fileId: docId,
        fields: "parents",
      });
      const prevParents = (fileRes.data.parents ?? []).join(",");
      await drive.files.update({
        fileId: docId,
        addParents: folderId,
        removeParents: prevParents,
        fields: "id, parents",
      });
    }

    // Build the document content as a series of insert requests
    const requests = buildDocRequests(briefContent);

    await docs.documents.batchUpdate({
      documentId: docId,
      requestBody: { requests },
    });

    const docUrl = `https://docs.google.com/document/d/${docId}/edit`;

    return Response.json({ success: true, docUrl } satisfies ExportResponse);
  } catch (error) {
    console.error("Export API error:", error);
    const message =
      error instanceof Error ? error.message : "Unknown error occurred";
    return Response.json(
      { success: false, error: message } satisfies ExportResponse,
      { status: 500 }
    );
  }
}

// Converts the markdown-ish brief content into Google Docs API requests.
// Handles bold headings (**text**) and bullet points.
function buildDocRequests(
  content: string
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): any[] {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const requests: any[] = [];
  const lines = content.split("\n");
  let index = 1; // Google Docs body starts at index 1

  for (const line of lines) {
    if (!line.trim()) {
      // Empty line → insert newline
      requests.push({
        insertText: { location: { index }, text: "\n" },
      });
      index += 1;
      continue;
    }

    // Heading: ### CREATIVE BRIEF or ## heading
    if (line.startsWith("### ") || line.startsWith("## ")) {
      const text = line.replace(/^#{2,3}\s+/, "") + "\n";
      requests.push({ insertText: { location: { index }, text } });
      requests.push({
        updateParagraphStyle: {
          range: { startIndex: index, endIndex: index + text.length },
          paragraphStyle: { namedStyleType: "HEADING_2" },
          fields: "namedStyleType",
        },
      });
      index += text.length;
      continue;
    }

    // Bold field label: **Field Name:** rest of text
    const boldLabelMatch = line.match(/^\*\*(.+?)\*\*(.*)$/);
    if (boldLabelMatch) {
      const label = boldLabelMatch[1];
      const rest = boldLabelMatch[2];
      const fullText = label + rest + "\n";

      requests.push({ insertText: { location: { index }, text: fullText } });

      // Bold just the label portion
      requests.push({
        updateTextStyle: {
          range: { startIndex: index, endIndex: index + label.length },
          textStyle: { bold: true },
          fields: "bold",
        },
      });

      index += fullText.length;
      continue;
    }

    // Bullet point: - item
    if (line.startsWith("- ") || line.startsWith("• ")) {
      const text = line.replace(/^[-•]\s+/, "") + "\n";
      requests.push({ insertText: { location: { index }, text } });
      requests.push({
        createParagraphBullets: {
          range: { startIndex: index, endIndex: index + text.length },
          bulletPreset: "BULLET_DISC_CIRCLE_SQUARE",
        },
      });
      index += text.length;
      continue;
    }

    // Horizontal rule: ---
    if (/^-{3,}$/.test(line.trim())) {
      const text = "\n";
      requests.push({ insertText: { location: { index }, text } });
      index += text.length;
      continue;
    }

    // Plain text
    const text = line + "\n";
    requests.push({ insertText: { location: { index }, text } });
    index += text.length;
  }

  return requests;
}
