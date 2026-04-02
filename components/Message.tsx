"use client";

import ReactMarkdown from "react-markdown";
import { ChatMessage } from "@/lib/types";

interface MessageProps {
  message: ChatMessage;
}

export default function Message({ message }: MessageProps) {
  const isUser = message.role === "user";

  return (
    <div className={`flex ${isUser ? "justify-end" : "justify-start"} mb-4`}>
      {!isUser && (
        <div className="flex-shrink-0 w-8 h-8 rounded-full bg-xero-blue flex items-center justify-center mr-3 mt-1">
          <span className="text-white text-xs font-bold">X</span>
        </div>
      )}

      <div
        className={`max-w-[80%] rounded-2xl px-4 py-3 ${
          isUser
            ? "bg-xero-blue text-white rounded-br-sm"
            : "bg-white text-xero-navy border border-xero-border rounded-bl-sm shadow-sm"
        }`}
      >
        {isUser ? (
          <p className="text-sm leading-relaxed whitespace-pre-wrap">
            {message.content}
          </p>
        ) : (
          <div className="prose prose-sm max-w-none text-xero-navy prose-headings:text-xero-navy prose-strong:text-xero-navy prose-ul:my-1 prose-li:my-0.5">
            <ReactMarkdown
              components={{
                // Heading styles
                h3: ({ children }) => (
                  <h3 className="text-base font-bold text-xero-navy mt-4 mb-2 first:mt-0">
                    {children}
                  </h3>
                ),
                h2: ({ children }) => (
                  <h2 className="text-lg font-bold text-xero-navy mt-4 mb-2 first:mt-0">
                    {children}
                  </h2>
                ),
                // Paragraph
                p: ({ children }) => (
                  <p className="text-sm leading-relaxed mb-2 last:mb-0">
                    {children}
                  </p>
                ),
                // Bold
                strong: ({ children }) => (
                  <strong className="font-semibold text-xero-navy">
                    {children}
                  </strong>
                ),
                // Lists
                ul: ({ children }) => (
                  <ul className="list-disc list-inside space-y-1 my-2 text-sm">
                    {children}
                  </ul>
                ),
                ol: ({ children }) => (
                  <ol className="list-decimal list-inside space-y-1 my-2 text-sm">
                    {children}
                  </ol>
                ),
                li: ({ children }) => (
                  <li className="text-sm leading-relaxed">{children}</li>
                ),
                // Horizontal rule
                hr: () => (
                  <hr className="border-xero-border my-4" />
                ),
                // Inline code
                code: ({ children }) => (
                  <code className="bg-xero-gray px-1.5 py-0.5 rounded text-xs font-mono">
                    {children}
                  </code>
                ),
              }}
            >
              {message.content}
            </ReactMarkdown>
          </div>
        )}
      </div>

      {isUser && (
        <div className="flex-shrink-0 w-8 h-8 rounded-full bg-xero-navy flex items-center justify-center ml-3 mt-1">
          <span className="text-white text-xs font-bold">You</span>
        </div>
      )}
    </div>
  );
}
