import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import {
  checkAgentHealth,
  clearStoredSession,
  createConversation,
  fetchCart,
  fetchConversation,
  fetchOrders,
  fetchProfile,
  fetchRestaurantMenu,
  fetchRestaurants,
  readStoredSession,
  sendChatMessage,
  storeSession,
  updateProfile,
} from "./api/agentApi";
import { CartPanel } from "./components/CartPanel";
import { ChatPanel } from "./components/ChatPanel";
import { DiscoverPanel } from "./components/DiscoverPanel";
import { Icon } from "./components/Icon";
import { LandingView } from "./components/LandingView";
import { ProfileDrawer } from "./components/ProfileDrawer";
import { EMPTY_CART } from "./types";
import type {
  Cart,
  Dish,
  MenuResponse,
  Message,
  MobilePanel,
  Order,
  Profile,
  Restaurant,
  Session,
} from "./types";
import { formatDietLabel } from "./utils/format";

export default function App() {
  const [view, setView] = useState<"landing" | "workspace">(() =>
    readStoredSession() ? "workspace" : "landing",
  );
  const [backendOnline, setBackendOnline] = useState<boolean | null>(null);
  const [session, setSession] = useState<Session | null>(readStoredSession);
  const [messages, setMessages] = useState<Message[]>([]);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [menu, setMenu] = useState<MenuResponse | null>(null);
  const [cart, setCart] = useState<Cart>(EMPTY_CART);
  const [orders, setOrders] = useState<Order[]>([]);
  const [input, setInput] = useState("");
  const [pendingPrompt, setPendingPrompt] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [booting, setBooting] = useState(false);
  const [menuLoading, setMenuLoading] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileError, setProfileError] = useState("");
  const [profileSaveSuccess, setProfileSaveSuccess] = useState(false);
  const [locationLoading, setLocationLoading] = useState(false);
  const [confirmationPending, setConfirmationPending] = useState(false);
  const [error, setError] = useState("");
  const [retryMessage, setRetryMessage] = useState("");
  const [mobilePanel, setMobilePanel] = useState<MobilePanel>("chat");

  useEffect(() => {
    let active = true;
    void checkAgentHealth().then((ok) => {
      if (active) setBackendOnline(ok);
    });
    return () => {
      active = false;
    };
  }, []);

  const refreshState = useCallback(async (activeSession: Session) => {
    const [profileResult, cartResult, orderResult] = await Promise.all([
      fetchProfile(activeSession),
      fetchCart(activeSession),
      fetchOrders(activeSession),
    ]);
    setProfile(profileResult);
    setCart(cartResult);
    setOrders(orderResult);
    return profileResult;
  }, []);

  const loadRestaurants = useCallback(
    async (activeSession: Session, city: string) => {
      const list = await fetchRestaurants(activeSession, { city });
      setRestaurants(list);
    },
    [],
  );

  const bootWorkspace = useCallback(
    async (forceNew = false) => {
      setBooting(true);
      setError("");
      try {
        let activeSession = forceNew ? null : session;
        if (!activeSession) {
          activeSession = await createConversation();
          storeSession(activeSession);
          setSession(activeSession);
        }
        let restored: { messages: Message[]; confirmationPending: boolean };
        try {
          restored = await fetchConversation(activeSession);
        } catch (restoreError) {
          const msg = restoreError instanceof Error ? restoreError.message : "";
          if (/not found|expired|revoked|invalid conversation/i.test(msg)) {
            clearStoredSession();
            activeSession = await createConversation();
            storeSession(activeSession);
            setSession(activeSession);
            restored = await fetchConversation(activeSession);
          } else {
            throw restoreError;
          }
        }
        const profileResult = await refreshState(activeSession);
        setMessages(restored.messages ?? []);
        setConfirmationPending(restored.confirmationPending);
        setBackendOnline(true);
        await loadRestaurants(activeSession, profileResult.city);
      } catch (caught) {
        setBackendOnline(false);
        setError(
          caught instanceof Error
            ? caught.message
            : "Could not connect to Twiggy Genie. Make sure the Agent API is running on port 5002.",
        );
      } finally {
        setBooting(false);
      }
    },
    [loadRestaurants, refreshState, session],
  );

  useEffect(() => {
    if (view !== "workspace") return;
    if (profile && session) return;
    void bootWorkspace(false);
    // Boot once when entering the workspace or when session is missing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  const sendMessage = useCallback(
    async (message: string, appendUser = true) => {
      const trimmed = message.trim();
      if (!trimmed || !session || busy) return;
      setError("");
      setRetryMessage("");
      setMobilePanel("chat");
      if (appendUser) {
        setMessages((current) => [...current, { role: "user", content: trimmed }]);
      }
      setInput("");
      setBusy(true);
      try {
        const response = await sendChatMessage(session, trimmed);
        setMessages((current) => [
          ...current,
          { role: "assistant", content: response.reply },
        ]);
        setConfirmationPending(Boolean(response.confirmationPending));
        try {
          await refreshState(session);
        } catch (caught) {
          setError(
            caught instanceof Error
              ? `Reply received, but order details could not refresh: ${caught.message}`
              : "Reply received, but order details could not refresh.",
          );
        }
      } catch (caught) {
        const detail =
          caught instanceof Error
            ? caught.message
            : "The message could not be sent.";
        setError(detail);
        setRetryMessage(trimmed);
      } finally {
        setBusy(false);
      }
    },
    [busy, refreshState, session],
  );

  useEffect(() => {
    if (view === "workspace" && pendingPrompt && session && !booting && !busy) {
      const prompt = pendingPrompt;
      setPendingPrompt(null);
      void sendMessage(prompt);
    }
  }, [booting, busy, pendingPrompt, sendMessage, session, view]);

  async function handleSelectRestaurant(restaurant: Restaurant) {
    if (!session) return;
    setMenuLoading(true);
    setError("");
    setMenu(null);
    setMobilePanel("discover");
    try {
      const loaded = await fetchRestaurantMenu(session, restaurant.id, profile);
      setMenu(loaded);
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not load this menu.",
      );
    } finally {
      setMenuLoading(false);
    }
  }

  function handleAddDish(dish: Dish, restaurant: Restaurant) {
    void sendMessage(
      `Add ${dish.name} (dish ID ${dish.id}) from ${restaurant.name} to my cart.`,
    );
  }

  async function handleSaveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profile || !session) return;
    const budget = Number(profile.defaultBudget);
    if (!Number.isInteger(budget) || budget < 1 || budget > 100000) {
      setProfileError("Default budget must be a whole number between ₹1 and ₹1,00,000.");
      return;
    }
    setProfileSaving(true);
    setProfileError("");
    setProfileSaveSuccess(false);
    try {
      const updated = await updateProfile(session, profile);
      setProfile(updated);
      setProfileSaveSuccess(true);
      setMenu(null);
      await loadRestaurants(session, updated.city);
    } catch (caught) {
      setProfileError(
        caught instanceof Error
          ? caught.message
          : "Could not save your preferences.",
      );
    } finally {
      setProfileSaving(false);
    }
  }

  function handleUseLocation() {
    if (!navigator.geolocation || !profile) {
      setProfileError("Location access is unavailable in this browser.");
      return;
    }
    setLocationLoading(true);
    setProfileError("");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setProfile((current) =>
          current
            ? {
                ...current,
                addressLat: Number(coords.latitude.toFixed(6)),
                addressLng: Number(coords.longitude.toFixed(6)),
              }
            : current,
        );
        setLocationLoading(false);
      },
      () => {
        setLocationLoading(false);
        setProfileError(
          "Location was not shared. You can enter coordinates manually.",
        );
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 },
    );
  }

  function handleNewConversation() {
    clearStoredSession();
    setMessages([]);
    setMenu(null);
    setCart(EMPTY_CART);
    setOrders([]);
    setConfirmationPending(false);
    setError("");
    setRetryMessage("");
    setSession(null);
    void bootWorkspace(true);
  }

  function handleRefreshRestaurants() {
    if (!session || !profile) return;
    void loadRestaurants(session, profile.city).catch((caught) => {
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not refresh restaurants.",
      );
    });
  }

  if (view === "landing") {
    return (
      <LandingView
        backendOnline={backendOnline}
        hasExistingSession={Boolean(session)}
        onStartOrdering={() => setView("workspace")}
        onStartWithPrompt={(prompt) => {
          setPendingPrompt(prompt);
          setView("workspace");
        }}
      />
    );
  }

  const selectedCity = profile?.city ?? "Bengaluru";

  return (
    <div className="app-shell">
      <aside className="rail" aria-label="Workspace navigation">
        <button
          className="brand-mark"
          onClick={() => setView("landing")}
          aria-label="Twiggy Genie home"
          title="Back to overview"
        >
          <Icon name="spark" size={18} />
        </button>
        <div className="rail-line" />
        <button
          className={`rail-button ${mobilePanel === "chat" ? "active" : ""}`}
          onClick={() => setMobilePanel("chat")}
          aria-label="Open chat"
          title="Genie chat"
        >
          <Icon name="spark" size={18} />
        </button>
        <button
          className={`rail-button ${mobilePanel === "discover" ? "active" : ""}`}
          onClick={() => setMobilePanel("discover")}
          aria-label="Browse restaurants"
          title="Discover restaurants"
        >
          <Icon name="search" size={18} />
        </button>
        <button
          className={`rail-button ${mobilePanel === "cart" ? "active" : ""}`}
          onClick={() => setMobilePanel("cart")}
          aria-label="Open cart"
          title="Your cart"
        >
          <Icon name="bag" size={18} />
          {cart.summary.itemCount > 0 && (
            <span className="rail-badge">{cart.summary.itemCount}</span>
          )}
        </button>
        <button
          className="rail-button"
          onClick={() => {
            setProfileSaveSuccess(false);
            setProfileError("");
            setProfileOpen(true);
          }}
          aria-label="Open food preferences"
          title="My preferences"
        >
          <Icon name="user" size={18} />
        </button>
        <div className="rail-spacer" />
        <button
          className="rail-button"
          onClick={() => setView("landing")}
          aria-label="Landing page"
          title="Overview"
        >
          <Icon name="home" size={17} />
        </button>
      </aside>

      <main className="workspace">
        <header className="topbar">
          <button
            className="wordmark wordmark-btn"
            onClick={() => setView("landing")}
          >
            <span className="wordmark-symbol">✳</span>
            <span>
              twiggy<span className="wordmark-light">genie</span>
            </span>
          </button>

          <div className="topbar-center">
            <span
              className={`status-dot ${backendOnline === false ? "offline" : ""}`}
            />
            {backendOnline === false
              ? "Agent API unreachable"
              : "Your personal food concierge"}
          </div>

          <div className="topbar-actions">
            <span className="city-pill">
              <Icon name="pin" size={13} />
              {selectedCity}
            </span>
            <button
              className="tablet-cart-btn"
              onClick={() => setMobilePanel("cart")}
              aria-label="Open cart"
            >
              <Icon name="bag" size={14} />
              <span>{cart.summary.itemCount}</span>
            </button>
            <button
              className="profile-button"
              onClick={() => {
                setProfileSaveSuccess(false);
                setProfileError("");
                setProfileOpen(true);
              }}
            >
              <span className="profile-avatar">
                <Icon name="user" size={12} />
              </span>
              <span className="profile-label">
                {profile ? formatDietLabel(profile.diet) : "My preferences"}
              </span>
            </button>
          </div>
        </header>

        <div className="layout-grid">
          <DiscoverPanel
            visible={mobilePanel === "discover"}
            booting={booting}
            restaurants={restaurants}
            selectedCity={selectedCity}
            profile={profile}
            menu={menu}
            menuLoading={menuLoading}
            busy={busy}
            onSelectRestaurant={(restaurant) =>
              void handleSelectRestaurant(restaurant)
            }
            onCloseMenu={() => setMenu(null)}
            onAddDish={handleAddDish}
            onOpenProfile={() => {
              setProfileSaveSuccess(false);
              setProfileError("");
              setProfileOpen(true);
            }}
            onRefreshRestaurants={handleRefreshRestaurants}
          />

          <ChatPanel
            visible={mobilePanel === "chat"}
            booting={booting}
            busy={busy}
            messages={messages}
            input={input}
            error={error}
            retryMessage={retryMessage}
            confirmationPending={confirmationPending}
            cartItemCount={cart.summary.itemCount}
            cartSubtotal={cart.summary.subtotal}
            onInputChange={setInput}
            onSendMessage={(msg, append) => void sendMessage(msg, append)}
            onDismissError={() => {
              setError("");
              setRetryMessage("");
            }}
            onNewConversation={handleNewConversation}
            onOpenDiscover={() => setMobilePanel("discover")}
          />

          <CartPanel
            visible={mobilePanel === "cart"}
            cart={cart}
            orders={orders}
            busy={busy}
            confirmationPending={confirmationPending}
            onSendMessage={(msg) => void sendMessage(msg)}
            onOpenDiscover={() => setMobilePanel("discover")}
          />
        </div>

        <nav className="mobile-nav" aria-label="Primary mobile navigation">
          <button
            className={mobilePanel === "discover" ? "active" : ""}
            onClick={() => setMobilePanel("discover")}
          >
            <Icon name="search" size={17} />
            <span>Discover</span>
          </button>
          <button
            className={mobilePanel === "chat" ? "active" : ""}
            onClick={() => setMobilePanel("chat")}
          >
            <Icon name="spark" size={17} />
            <span>Genie</span>
          </button>
          <button
            className={mobilePanel === "cart" ? "active" : ""}
            onClick={() => setMobilePanel("cart")}
          >
            <Icon name="bag" size={17} />
            <span>Cart</span>
            {cart.summary.itemCount > 0 && <b>{cart.summary.itemCount}</b>}
          </button>
          <button
            onClick={() => {
              setProfileSaveSuccess(false);
              setProfileError("");
              setProfileOpen(true);
            }}
          >
            <Icon name="user" size={17} />
            <span>Profile</span>
          </button>
        </nav>
      </main>

      <ProfileDrawer
        open={profileOpen}
        profile={profile}
        saving={profileSaving}
        error={profileError}
        saveSuccess={profileSaveSuccess}
        locationLoading={locationLoading}
        onClose={() => setProfileOpen(false)}
        onChange={(next) => {
          setProfileSaveSuccess(false);
          setProfile(next);
        }}
        onSave={(event) => void handleSaveProfile(event)}
        onUseLocation={handleUseLocation}
      />
    </div>
  );
}
