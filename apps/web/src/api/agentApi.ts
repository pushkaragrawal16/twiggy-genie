import type {
  Cart,
  ChatResponse,
  MenuResponse,
  Message,
  Order,
  Profile,
  Restaurant,
  Session,
} from "../types";

export const AGENT_URL =
  import.meta.env.VITE_AGENT_API_URL ?? "http://localhost:5002";

const STORAGE_KEY = "twiggy-genie-conversation-v1";

export function readStoredSession(): Session | null {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return null;
    const parsed = JSON.parse(saved) as Partial<Session>;
    return parsed.conversationId && parsed.conversationToken
      ? {
          conversationId: parsed.conversationId,
          conversationToken: parsed.conversationToken,
        }
      : null;
  } catch {
    return null;
  }
}

export function storeSession(session: Session): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}

export function clearStoredSession(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage restrictions.
  }
}

async function parseResponse<T>(response: Response): Promise<T> {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new Error(
      `The server returned an unreadable response (${response.status}).`,
    );
  }

  if (!response.ok) {
    const message =
      typeof body === "object" && body !== null && "error" in body
        ? String((body as { error: unknown }).error)
        : `Request failed (${response.status}).`;
    throw new Error(message);
  }

  return body as T;
}

function authHeaders(session: Session): Record<string, string> {
  return {
    "Content-Type": "application/json",
    "x-conversation-token": session.conversationToken,
  };
}

export async function createConversation(): Promise<Session> {
  const response = await fetch(`${AGENT_URL}/api/conversations`, {
    method: "POST",
  });
  return parseResponse<Session>(response);
}

export async function fetchConversation(session: Session): Promise<{
  messages: Message[];
  confirmationPending: boolean;
}> {
  const response = await fetch(
    `${AGENT_URL}/api/conversations/${session.conversationId}`,
    { headers: { "x-conversation-token": session.conversationToken } },
  );
  return parseResponse<{ messages: Message[]; confirmationPending: boolean }>(
    response,
  );
}

export async function fetchProfile(session: Session): Promise<Profile> {
  const response = await fetch(
    `${AGENT_URL}/api/conversations/${session.conversationId}/profile`,
    { headers: { "x-conversation-token": session.conversationToken } },
  );
  const data = await parseResponse<{ profile: Profile }>(response);
  return data.profile;
}

export async function updateProfile(
  session: Session,
  profile: Profile,
): Promise<Profile> {
  const response = await fetch(
    `${AGENT_URL}/api/conversations/${session.conversationId}/profile`,
    {
      method: "PATCH",
      headers: authHeaders(session),
      body: JSON.stringify({
        diet: profile.diet,
        city: profile.city,
        defaultBudget: Number(profile.defaultBudget),
        allergens: profile.allergens,
        address: profile.address?.trim() ? profile.address.trim() : null,
        addressLat: profile.addressLat ?? null,
        addressLng: profile.addressLng ?? null,
      }),
    },
  );
  const data = await parseResponse<{ profile: Profile }>(response);
  return data.profile;
}

export async function fetchCart(session: Session): Promise<Cart> {
  const response = await fetch(
    `${AGENT_URL}/api/conversations/${session.conversationId}/cart`,
    { headers: { "x-conversation-token": session.conversationToken } },
  );
  return parseResponse<Cart>(response);
}

export async function fetchOrders(session: Session): Promise<Order[]> {
  const response = await fetch(
    `${AGENT_URL}/api/conversations/${session.conversationId}/orders`,
    { headers: { "x-conversation-token": session.conversationToken } },
  );
  const data = await parseResponse<{ orders: Order[] }>(response);
  return data.orders ?? [];
}

export async function fetchRestaurants(
  session: Session,
  filters: {
    city?: string;
    cuisine?: string;
    minRating?: number;
    isOpen?: boolean;
    vegetarianOnly?: boolean;
  } = {},
): Promise<Restaurant[]> {
  const url = new URL(
    `${AGENT_URL}/api/conversations/${session.conversationId}/restaurants`,
  );
  if (filters.city) url.searchParams.set("city", filters.city);
  if (filters.cuisine) url.searchParams.set("cuisine", filters.cuisine);
  if (filters.minRating !== undefined) {
    url.searchParams.set("minRating", String(filters.minRating));
  }
  if (filters.isOpen !== undefined) {
    url.searchParams.set("isOpen", String(filters.isOpen));
  }
  if (filters.vegetarianOnly !== undefined) {
    url.searchParams.set("vegetarianOnly", String(filters.vegetarianOnly));
  }
  const response = await fetch(url, {
    headers: { "x-conversation-token": session.conversationToken },
  });
  const data = await parseResponse<{ restaurants: Restaurant[] }>(response);
  return data.restaurants ?? [];
}

export async function fetchRestaurantMenu(
  session: Session,
  restaurantId: string,
  profile: Profile | null,
): Promise<MenuResponse> {
  const url = new URL(
    `${AGENT_URL}/api/conversations/${session.conversationId}/restaurants/${encodeURIComponent(restaurantId)}/menu`,
  );
  if (profile?.diet === "veg" || profile?.diet === "vegan") {
    url.searchParams.set("vegType", "veg");
  }
  if (profile?.diet === "jain") {
    url.searchParams.set("vegType", "veg");
    url.searchParams.set("jainFriendly", "true");
  }
  if (profile?.defaultBudget) {
    url.searchParams.set("maxPrice", String(profile.defaultBudget));
  }
  if (profile?.allergens.length) {
    url.searchParams.set("excludeAllergens", profile.allergens.join(","));
  }
  const response = await fetch(url, {
    headers: { "x-conversation-token": session.conversationToken },
  });
  return parseResponse<MenuResponse>(response);
}

export async function sendChatMessage(
  session: Session,
  message: string,
): Promise<ChatResponse> {
  const response = await fetch(`${AGENT_URL}/api/chat`, {
    method: "POST",
    headers: authHeaders(session),
    body: JSON.stringify({
      conversationId: session.conversationId,
      message,
    }),
  });
  return parseResponse<ChatResponse>(response);
}

export async function checkAgentHealth(): Promise<boolean> {
  try {
    const response = await fetch(`${AGENT_URL}/health`);
    return response.ok;
  } catch {
    return false;
  }
}
