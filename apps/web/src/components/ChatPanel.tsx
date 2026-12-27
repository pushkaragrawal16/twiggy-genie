import { useEffect, useRef } from "react";
import type { FormEvent } from "react";
import type { Message } from "../types";
import { formatMoney } from "../utils/format";
import { Icon } from "./Icon";

const SUGGESTED_PROMPTS = [
  { icon: "leaf" as const, text: "Find a light Jain lunch." },
  { icon: "sliders" as const, text: "Find vegetarian food under ₹350." },
  { icon: "shield" as const, text: "Recommend food without dairy." },
  { icon: "pin" as const, text: "Find highly rated restaurants nearby." },
];

function renderInlineFormatting(text: string) {
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return tokens.map((token, index) => {
    if (token.startsWith("**") && token.endsWith("**")) {
      return <strong key={index}>{token.slice(2, -2)}</strong>;
    }
    if (token.startsWith("`") && token.endsWith("`")) {
      return (
        <code className="inline-code" key={index}>
          {token.slice(1, -1)}
        </code>
      );
    }
    return <span key={index}>{token}</span>;
  });
}

function renderMessageLine(line: string) {
  const trimmed = line.trimStart();
  if (/^#{1,3}\s+/.test(trimmed)) {
    return (
      <strong className="message-heading">
        {renderInlineFormatting(trimmed.replace(/^#{1,3}\s+/, ""))}
      </strong>
    );
  }
  const bulletMatch = trimmed.match(/^[-*]\s+(.*)$/);
  if (bulletMatch) {
    return (
      <span className="message-list-line">
        <span className="message-bullet">•</span>
        <span>{renderInlineFormatting(bulletMatch[1])}</span>
      </span>
    );
  }
  const numberedMatch = trimmed.match(/^(\d+\.)\s+(.*)$/);
  if (numberedMatch) {
    return (
      <span className="message-list-line">
        <span className="message-num">{numberedMatch[1]}</span>
        <span>{renderInlineFormatting(numberedMatch[2])}</span>
      </span>
    );
  }
  return renderInlineFormatting(line);
}

export function ChatPanel({
  visible,
  booting,
  busy,
  messages,
  input,
  error,
  retryMessage,
  confirmationPending,
  cartItemCount,
  cartSubtotal,
  onInputChange,
  onSendMessage,
  onDismissError,
  onNewConversation,
  onOpenDiscover,
}: {
  visible: boolean;
  booting: boolean;
  busy: boolean;
  messages: Message[];
  input: string;
  error: string;
  retryMessage: string;
  confirmationPending: boolean;
  cartItemCount: number;
  cartSubtotal: number;
  onInputChange: (value: string) => void;
  onSendMessage: (message: string, appendUser?: boolean) => void;
  onDismissError: () => void;
  onNewConversation: () => void;
  onOpenDiscover: () => void;
}) {
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, busy]);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSendMessage(input);
  }

  return (
    <section
      className={`chat-panel ${visible ? "mobile-show" : ""}`}
      aria-label="Twiggy Genie chat assistant"
    >
      <div className="chat-head">
        <div className="genie-avatar">
          <Icon name="spark" size={18} />
        </div>
        <div className="chat-head-meta">
          <strong>Twiggy Genie</strong>
          <span>
            <i className={busy ? "busy" : ""} />
            {busy ? "Checking menus & safety rules…" : "Ready when you are"}
          </span>
        </div>
        <div className="chat-head-actions">
          <button
            className="ghost-action-btn"
            onClick={onNewConversation}
            disabled={busy || booting}
            title="Start a new conversation"
          >
            New chat
          </button>
        </div>
      </div>

      <div className="conversation-scroll" role="log" aria-live="polite">
        {booting ? (
          <div className="chat-loading">
            <span className="spinner" />
            Connecting to your concierge…
          </div>
        ) : (
          <>
            {messages.length === 0 && (
              <div className="welcome-block">
                <div className="welcome-kicker">
                  A BETTER KIND OF TAKEAWAY
                </div>
                <h2>
                  What sounds
                  <br />
                  good today?
                </h2>
                <p>
                  Tell me what you’re in the mood for. I’ll check your saved
                  dietary profile, allergies, and budget before suggesting
                  verified options.
                </p>
                <div className="suggestion-grid">
                  {SUGGESTED_PROMPTS.map((suggestion) => (
                    <button
                      key={suggestion.text}
                      onClick={() => onSendMessage(suggestion.text)}
                      disabled={busy}
                    >
                      <span className="suggestion-icon">
                        <Icon name={suggestion.icon} size={15} />
                      </span>
                      <span className="suggestion-text">{suggestion.text}</span>
                      <Icon name="arrow" size={13} />
                    </button>
                  ))}
                </div>
                <button className="welcome-browse-link" onClick={onOpenDiscover}>
                  <Icon name="search" size={13} />
                  Or browse restaurants directly
                </button>
              </div>
            )}

            {messages.map((message, index) => (
              <div
                className={`message-row ${message.role}`}
                key={`${index}-${message.role}`}
              >
                {message.role === "assistant" && (
                  <div className="message-avatar">
                    <Icon name="spark" size={13} />
                  </div>
                )}
                <div className="message-bubble">
                  <div className="message-content">
                    {message.content.split(/\n/).map((line, lineIndex) => (
                      <p key={lineIndex}>
                        {line ? renderMessageLine(line) : <br />}
                      </p>
                    ))}
                  </div>
                  <span className="message-time">
                    {message.role === "assistant" ? "GENIE" : "YOU"}
                  </span>
                </div>
              </div>
            ))}

            {busy && (
              <div className="message-row assistant" aria-label="Genie is thinking">
                <div className="message-avatar">
                  <Icon name="spark" size={13} />
                </div>
                <div className="typing-card">
                  <div className="typing-bubble">
                    <span />
                    <span />
                    <span />
                  </div>
                  <span className="typing-label">
                    Checking saved preferences &amp; backend tools…
                  </span>
                </div>
              </div>
            )}
            <div ref={endRef} />
          </>
        )}
      </div>

      {error && (
        <div className="error-banner" role="alert">
          <div className="error-banner-text">
            <Icon name="alert" size={15} />
            <span>{error}</span>
          </div>
          <div className="error-banner-actions">
            {retryMessage && (
              <button onClick={() => onSendMessage(retryMessage, false)}>
                Retry
              </button>
            )}
            <button onClick={onDismissError} aria-label="Dismiss error">
              Dismiss
            </button>
          </div>
        </div>
      )}

      {confirmationPending && (
        <div className="confirm-bar" role="region" aria-label="Order confirmation">
          <div className="confirm-bar-info">
            <span className="confirm-dot" />
            <div>
              <strong>Your order preview is ready</strong>
              <span>
                Review the items, address, and total above before approving.
              </span>
            </div>
          </div>
          <button
            onClick={() => onSendMessage("Yes, confirm.")}
            disabled={busy}
          >
            Confirm order
            <Icon name="arrow" size={14} />
          </button>
        </div>
      )}

      <div className="composer-wrap">
        {cartItemCount > 0 && (
          <button
            className="review-link"
            onClick={() =>
              onSendMessage(
                "Please show me the complete order preview with all items, delivery estimate, and total. Do not place the order yet.",
              )
            }
            disabled={busy}
          >
            <Icon name="bag" size={13} />
            Review cart · {cartItemCount} {cartItemCount === 1 ? "item" : "items"}{" "}
            <span>·</span> {formatMoney(cartSubtotal)}
            <Icon name="arrow" size={12} />
          </button>
        )}
        <form className="composer" onSubmit={onSubmit}>
          <textarea
            value={input}
            onChange={(event) => onInputChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                onSendMessage(input);
              }
            }}
            placeholder="Ask for a dish, cuisine, budget, or dietary preference…"
            aria-label="Message Twiggy Genie"
            rows={1}
            disabled={booting || busy}
          />
          <div className="composer-footer">
            <span>
              <Icon name="shield" size={12} /> Saved dietary &amp; allergen rules
              always enforced
            </span>
            <button
              type="submit"
              aria-label="Send message"
              disabled={!input.trim() || busy || booting}
            >
              <Icon name="send" size={16} />
            </button>
          </div>
        </form>
        <div className="safety-note">
          <span>✳</span> Nothing is ordered without your explicit approval.
        </div>
      </div>
    </section>
  );
}
