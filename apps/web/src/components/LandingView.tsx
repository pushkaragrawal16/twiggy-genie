import { Icon } from "./Icon";

const HIGHLIGHTS = [
  {
    icon: "shield" as const,
    title: "Allergen & dietary safety",
    description:
      "Every menu search, cart update, and preview enforces your saved vegetarian, Jain, vegan, and allergen rules on the backend.",
  },
  {
    icon: "sliders" as const,
    title: "Budget-aware discovery",
    description:
      "Tell Genie your budget in plain language. It compares exact menu prices and never silently stretches your limit.",
  },
  {
    icon: "check" as const,
    title: "Explicit order approval",
    description:
      "Always inspect the full itemised preview, address, ETA, and total. Nothing is ever placed without your approval.",
  },
  {
    icon: "spark" as const,
    title: "Conversational concierge",
    description:
      "Ask for comfort food, light Jain lunches, or quick picks nearby—switch freely between chat and visual browsing.",
  },
];

const SAMPLE_PROMPTS = [
  "Find a light Jain lunch.",
  "Find vegetarian food under ₹350.",
  "Recommend food without dairy.",
  "Find highly rated restaurants nearby.",
];

export function LandingView({
  onStartOrdering,
  onStartWithPrompt,
  backendOnline,
  hasExistingSession,
}: {
  onStartOrdering: () => void;
  onStartWithPrompt: (prompt: string) => void;
  backendOnline: boolean | null;
  hasExistingSession: boolean;
}) {
  return (
    <div className="landing-shell">
      <header className="landing-nav">
        <div className="wordmark">
          <span className="brand-mark brand-mark-sm">
            <Icon name="spark" size={16} />
          </span>
          <span>
            twiggy<span className="wordmark-light">genie</span>
          </span>
        </div>
        <div className="landing-nav-right">
          {backendOnline !== null && (
            <span className={`service-pill ${backendOnline ? "online" : "offline"}`}>
              <i />
              {backendOnline ? "Concierge online" : "Backend offline"}
            </span>
          )}
          <button className="btn-ghost-sm" onClick={onStartOrdering}>
            {hasExistingSession ? "Resume session" : "Open workspace"}
          </button>
        </div>
      </header>

      <main className="landing-main">
        <section className="hero-grid">
          <div className="hero-copy">
            <div className="hero-kicker">
              <Icon name="spark" size={13} />
              <span>AI-POWERED FOOD ORDERING FOR INDIA</span>
            </div>
            <h1>
              Good food,
              <br />
              <em>thoughtfully</em> found.
            </h1>
            <p className="hero-subtitle">
              Meet Twiggy Genie—your personal food concierge that understands
              cravings, respects dietary and allergen restrictions at the API
              level, and shows a verified preview before anything is ordered.
            </p>
            <div className="hero-actions">
              <button className="btn-primary-lg" onClick={onStartOrdering}>
                {hasExistingSession ? "Continue ordering" : "Start ordering"}
                <Icon name="arrow" size={18} />
              </button>
              <a className="btn-secondary-lg" href="#features">
                How it works
              </a>
            </div>
            <div className="hero-trust-row">
              <span>
                <Icon name="shield" size={14} /> Server-side allergen checks
              </span>
              <span>
                <Icon name="check" size={14} /> Approval-gated checkout
              </span>
            </div>
          </div>

          <div className="hero-visual" aria-label="Product interface illustration">
            <div className="visual-glow" />
            <div className="showcase-card showcase-chat">
              <div className="showcase-header">
                <span className="genie-avatar genie-avatar-sm">
                  <Icon name="spark" size={13} />
                </span>
                <div>
                  <strong>Twiggy Genie</strong>
                  <span>Dietary profile active</span>
                </div>
              </div>
              <div className="showcase-user-msg">
                Find vegetarian food under ₹350.
              </div>
              <div className="showcase-dish-card">
                <div className="showcase-dish-art art-1">
                  <span>I</span>
                  <span className="showcase-veg-badge">
                    <i />
                  </span>
                </div>
                <div className="showcase-dish-body">
                  <strong>Idli Sambar (Regular)</strong>
                  <span>South Indian · Mild · 4.6 ★</span>
                  <div className="showcase-dish-meta">
                    <span className="badge badge-jain">Jain</span>
                    <span className="badge badge-price">₹272</span>
                  </div>
                </div>
              </div>
              <div className="showcase-preview-strip">
                <span className="confirm-dot" />
                <span>Preview ready · Confirm when you’re set</span>
              </div>
            </div>

            <div className="showcase-card showcase-floating-card">
              <div className="showcase-float-icon">
                <Icon name="shield" size={16} />
              </div>
              <div>
                <strong>Verified safety</strong>
                <span>Allergens checked before checkout</span>
              </div>
            </div>

            <div className="showcase-card showcase-floating-pill">
              <Icon name="leaf" size={14} />
              <span>Veg · Jain · Vegan · Budget</span>
            </div>
          </div>
        </section>

        <section className="prompt-strip" aria-label="Try a starter prompt">
          <span className="eyebrow">TRY ASKING</span>
          <div className="prompt-strip-grid">
            {SAMPLE_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                className="prompt-chip"
                onClick={() => onStartWithPrompt(prompt)}
              >
                <Icon name="spark" size={13} />
                <span>{prompt}</span>
                <Icon name="arrow" size={13} className="prompt-chip-arrow" />
              </button>
            ))}
          </div>
        </section>

        <section id="features" className="features-section">
          <div className="features-head">
            <span className="eyebrow">BUILT FOR TRUST</span>
            <h2>Everything you expect from a food app, guided by an assistant that respects your rules.</h2>
          </div>
          <div className="features-grid">
            {HIGHLIGHTS.map((item) => (
              <article className="feature-card" key={item.title}>
                <div className="feature-icon">
                  <Icon name={item.icon} size={20} />
                </div>
                <h3>{item.title}</h3>
                <p>{item.description}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="steps-section">
          <div className="step-card">
            <span className="step-num">01</span>
            <h3>Set your profile</h3>
            <p>Choose diet, allergens, city, delivery address, and default budget once.</p>
          </div>
          <div className="step-card">
            <span className="step-num">02</span>
            <h3>Discover safely</h3>
            <p>Chat with Genie or browse menus filtered strictly to your saved profile.</p>
          </div>
          <div className="step-card">
            <span className="step-num">03</span>
            <h3>Review &amp; confirm</h3>
            <p>Inspect the backend-verified order preview, ETA, and total before approving.</p>
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <div className="wordmark">
          <span className="wordmark-symbol">✳</span>
          <span>
            twiggy<span className="wordmark-light">genie</span>
          </span>
        </div>
        <p>Nothing is ordered without your explicit approval.</p>
      </footer>
    </div>
  );
}
