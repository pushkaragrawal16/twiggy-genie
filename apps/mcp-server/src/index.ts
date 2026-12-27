import { pathToFileURL } from "node:url";

import express from "express";
import { randomUUID } from "node:crypto";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import dotenv from "dotenv";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

if (process.env.NODE_ENV !== "production") {
  dotenv.config({
    path: fileURLToPath(new URL("../../../.env", import.meta.url)),
  });
}

const INTERNAL_API_SECRET = process.env.INTERNAL_API_SECRET;
const MCP_AUTH_SECRET = process.env.MCP_AUTH_SECRET ?? INTERNAL_API_SECRET;

if (!INTERNAL_API_SECRET) {
  throw new Error("INTERNAL_API_SECRET is missing from .env");
}
if (!MCP_AUTH_SECRET) {
  throw new Error("MCP_AUTH_SECRET or INTERNAL_API_SECRET is required");
}
const PORT = Number(process.env.PORT ?? process.env.MCP_PORT ?? 5001);
const API_BASE_URL =
  process.env.COMMERCE_API_URL ||
  process.env.API_BASE_URL ||
  (process.env.NODE_ENV === "production" ? undefined : "http://localhost:5000");

if (!API_BASE_URL) {
  throw new Error(
    "COMMERCE_API_URL (or API_BASE_URL) environment variable is required."
  );
}

const app = express();
app.use(express.json());

function hasValidMcpCredential(req: express.Request): boolean {
  const supplied = req.header("x-mcp-server-secret");
  return typeof supplied === "string" && supplied === MCP_AUTH_SECRET;
}

// Create a Commerce API client bound to one user's identity.
// Each MCP session receives its own instance.
function createCommerceRequest(userId: string) {
  return async function commerceRequest<T>(
    path: string,
    options: {
      method?: string;
      body?: unknown;
      internal?: boolean;
    } = {}
  ): Promise<T> {
    const response = await fetch(`${API_BASE_URL}${path}`, {
      method: options.method ?? "GET",
      headers: {
        "Content-Type": "application/json",
        "x-user-id": userId,
        ...(options.internal
    ? { "x-internal-api-secret": INTERNAL_API_SECRET }
    : {}),
      },
      ...(options.body !== undefined
        ? { body: JSON.stringify(options.body) }
        : {}),
    });

    const text = await response.text();
    let data: unknown;

    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      throw new Error("Commerce API returned invalid JSON");
    }

    if (!response.ok) {
      const message =
        typeof data === "object" &&
        data !== null &&
        "error" in data
          ? String(data.error)
          : `Commerce API error: ${response.status}`;

      throw new Error(message);
    }

    return data as T;
  };
}

function createMcpServer(userId: string) {
  const commerceRequest = createCommerceRequest(userId);

  const server = new McpServer({
    name: "twiggy-genie",
    version: "1.0.0",
  });

  // TOOL 1: Search restaurants.
  server.registerTool(
    "search_restaurants",
    {
      title: "Search restaurants",
      description:
        "Search restaurants by city, cuisine, minimum rating and availability.",
      inputSchema: {
        city: z.string().optional(),
        cuisine: z.string().optional(),
        minRating: z.number().min(0).max(5).optional(),
        isOpen: z.boolean().optional(),
        vegetarianOnly: z.boolean().optional(),
      },
    },
    async (args) => {
      const params = new URLSearchParams();

      if (args.city) params.set("city", args.city);
      if (args.cuisine) params.set("cuisine", args.cuisine);

      if (args.minRating !== undefined) {
        params.set("minRating", String(args.minRating));
      }

      if (args.isOpen !== undefined) {
        params.set("isOpen", String(args.isOpen));
      }

      if (args.vegetarianOnly !== undefined) {
        params.set("vegetarianOnly", String(args.vegetarianOnly));
      }

      const query = params.toString();
      const path = `/api/restaurants${query ? `?${query}` : ""}`;

      const result = await commerceRequest<unknown>(path);

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(result, null, 2),
          },
        ],
      };
    }
  );

  // TOOL 2: Get restaurant menu.
  server.registerTool(
    "get_restaurant_menu",
    {
      title: "Get restaurant menu",
      description:
        "Retrieve a restaurant menu with optional vegetarian, Jain, price, spice and allergen filters. Saved user allergen restrictions are always enforced and cannot be removed or weakened on retry.",
      inputSchema: {
        restaurantId: z.string().min(1),
        vegType: z.enum(["veg", "egg", "nonveg"]).optional(),
        jainFriendly: z.boolean().optional(),
        maxPrice: z.number().positive().optional(),
        maxSpice: z.number().int().min(1).max(5).optional(),
        excludeAllergens: z.array(z.string()).optional(),
      },
    },
    async (args) => {
      const params = new URLSearchParams();

      if (args.vegType) {
        params.set("vegType", args.vegType);
      }

      if (args.jainFriendly !== undefined) {
        params.set("jainFriendly", String(args.jainFriendly));
      }

      if (args.maxPrice !== undefined) {
        params.set("maxPrice", String(args.maxPrice));
      }

      if (args.maxSpice !== undefined) {
        params.set("maxSpice", String(args.maxSpice));
      }

      // Always merge saved profile allergen restrictions so omitting or
      // weakening excludeAllergens cannot expose unverified or unsafe dishes.
      let profileAllergens: string[] = [];
      try {
        const profileResponse = await commerceRequest<{
          profile?: { allergens?: unknown };
        }>("/api/profile", { internal: true });
        if (Array.isArray(profileResponse.profile?.allergens)) {
          profileAllergens = profileResponse.profile.allergens.filter(
            (value): value is string => typeof value === "string" && value.trim().length > 0,
          );
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (!/user not found/i.test(message)) {
          throw new Error(
            `Unable to verify user allergen profile before loading menu: ${message}`,
          );
        }
      }

      const mergedAllergens = [
        ...new Set(
          [...profileAllergens, ...(args.excludeAllergens ?? [])]
            .map((value) => value.trim().toLowerCase())
            .filter(Boolean),
        ),
      ];

      if (mergedAllergens.length > 0) {
        params.set("excludeAllergens", mergedAllergens.join(","));
      }

      const query = params.toString();

      const result = await commerceRequest<unknown>(
        `/api/restaurants/${encodeURIComponent(args.restaurantId)}/menu${query ? `?${query}` : ""}`
      );

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(result, null, 2),
          },
        ],
      };
    }
  );

  // TOOL 3: Get the current user's cart.
  server.registerTool(
    "get_cart",
    {
      title: "Get shopping cart",
      description:
        "Retrieve the current user's cart, including dishes, quantities and subtotal.",
      inputSchema: {},
    },
    async () => {
      const result = await commerceRequest<unknown>("/api/cart");

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(result, null, 2),
          },
        ],
      };
    }
  );

  // TOOL 4a: Request a one-time budget override token.
  server.registerTool(
    "request_budget_override",
    {
      title: "Request one-time budget override",
      description:
        "Issue a single-use, operation-and-amount-bound budget override token for adding an item that exceeds the user's saved default budget without changing the saved budget. CRITICAL: Only call this after the user explicitly chooses to proceed over budget without updating their saved budget. Never call on generic 'yes', 'okay', or 'sure'.",
      inputSchema: {
        dishId: z.string().min(1),
        quantity: z.number().int().min(1).max(20).default(1),
      },
    },
    async (args) => {
      await commerceRequest<unknown>("/api/cart", {
        method: "POST",
      });

      const result = await commerceRequest<unknown>(
        "/api/cart/items/budget-override",
        {
          method: "POST",
          internal: true,
          body: {
            dishId: args.dishId,
            quantity: args.quantity,
          },
        },
      );

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(result, null, 2),
          },
        ],
      };
    },
  );

  // TOOL 4: Add a dish to the cart.
  server.registerTool(
    "add_to_cart",
    {
      title: "Add dish to cart",
      description:
        "Add a dish to the user's cart. Enforces dietary, allergen, restaurant availability and budget restrictions.",
      inputSchema: {
        dishId: z.string().min(1),
        quantity: z.number().int().min(1).max(20).default(1),
        budgetOverrideToken: z.string().uuid().optional(),
      },
    },
    async (args) => {
      // Ensure the user has a cart before adding an item.
      await commerceRequest<unknown>("/api/cart", {
        method: "POST",
      });

      const result = await commerceRequest<unknown>(
        "/api/cart/items",
        {
          method: "POST",
          body: {
            dishId: args.dishId,
            quantity: args.quantity,
            ...(args.budgetOverrideToken
              ? { budgetOverrideToken: args.budgetOverrideToken }
              : {}),
          },
        }
      );

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(result, null, 2),
          },
        ],
      };
    }
  );

  // TOOL 5: Update the quantity of a cart item.
  server.registerTool(
    "update_cart_item",
    {
      title: "Update cart item quantity",
      description:
        "Change the quantity of an existing cart item.",
      inputSchema: {
        itemId: z.string().min(1),
        quantity: z.number().int().min(1).max(20),
      },
    },
    async (args) => {
      const result = await commerceRequest<unknown>(
        `/api/cart/items/${encodeURIComponent(args.itemId)}`,
        {
          method: "PATCH",
          body: {
            quantity: args.quantity,
          },
        }
      );

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(result, null, 2),
          },
        ],
      };
    }
  );

  // TOOL 6: Remove a dish from the cart.
  server.registerTool(
    "remove_from_cart",
    {
      title: "Remove cart item",
      description:
        "Remove an existing dish from the user's cart.",
      inputSchema: {
        itemId: z.string().min(1),
      },
    },
    async (args) => {
      const result = await commerceRequest<unknown>(
        `/api/cart/items/${encodeURIComponent(args.itemId)}`,
        {
          method: "DELETE",
        }
      );

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(result, null, 2),
          },
        ],
      };
    }
  );

  // TOOL 7: Preview an order before placing it.
  server.registerTool(
    "preview_order",
    {
      title: "Preview order",
      description:
        "Generate an order preview showing cart items, subtotal, delivery estimate and total. This does not place an order. Always show the preview to the user and ask for explicit confirmation before calling confirm_order.",
      inputSchema: {},
    },
    async () => {
      const result = await commerceRequest<unknown>(
        "/api/orders/preview",
        {
          method: "POST",
          body: {},
        }
      );

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(result, null, 2),
          },
        ],
      };
    }
  );

  // TOOL 8: Confirm and place an order.
  server.registerTool(
    "confirm_order",
    {
      title: "Confirm and place order",
      description:
        "Places an order using a valid confirmation token returned by preview_order. CRITICAL: Only call this tool after the user has explicitly approved the displayed order preview. Never infer approval from an earlier request to order food.",
      inputSchema: {
        confirmationToken: z.string().uuid(),
      },
    },
    async (args) => {
      const result = await commerceRequest<unknown>(
        "/api/orders/confirm",
        {
          method: "POST",
          body: {
            confirmationToken: args.confirmationToken,
          },
        }
      );

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(result, null, 2),
          },
        ],
      };
    }
  );

  // TOOL 9: Retrieve order details and status history.
  server.registerTool(
    "get_order_status",
    {
      title: "Get order status",
      description:
        "Retrieve an order's current status, restaurant, ordered items, estimated delivery time and status event history. Only retrieves orders belonging to the authenticated user.",
      inputSchema: {
        orderId: z.string().min(1),
      },
    },
    async (args) => {
      const result = await commerceRequest<unknown>(
        `/api/orders/${encodeURIComponent(args.orderId)}`
      );

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(result, null, 2),
          },
        ],
      };
    }
  );
  
  // TOOL 10: Get the current user's saved profile.
  server.registerTool(
    "get_user_profile",
    {
      title: "Get user profile",
      description:
        "Retrieve the current authenticated user's dietary preferences, allergies, city, delivery address and budget.",
      inputSchema: {},
    },
    async () => {
      const result = await commerceRequest<unknown>(
        "/api/profile",
        { internal: true }
      );

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(result, null, 2),
          },
        ],
      };
    }
  );

  // TOOL 11: Update the current user's saved profile.
  server.registerTool(
    "update_user_profile",
    {
      title: "Update user profile",
      description:
        "Save the current user's explicit dietary preferences, allergies, city, delivery address and default budget. Never invent or assume allergies. Only save information the user explicitly provides or confirms.",
      inputSchema: {
        diet: z.enum([
          "veg",
          "egg",
          "nonveg",
          "vegan",
          "jain",
          "unspecified",
        ]).optional(),
        allergens: z.array(
          z.string().trim().min(1).max(50)
        ).max(30).optional(),
        city: z.string().trim().min(1).max(100).optional(),
        address: z.string().trim().max(300).nullable().optional(),
        addressLat: z.number().min(-90).max(90).nullable().optional(),
        addressLng: z.number().min(-180).max(180).nullable().optional(),
        defaultBudget: z.number().int().min(1).max(100000).optional(),
      },
    },
    async (args) => {
      const result = await commerceRequest<unknown>(
        "/api/profile",
        {
          method: "PATCH",
          body: args,
          internal: true,
        }
      );

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(result, null, 2),
          },
        ],
      };
    }
  );

  return server;
}

// Each client session receives its own MCP server and transport.
const transports = new Map<
  string,
  StreamableHTTPServerTransport
>();

app.post("/mcp", async (req, res) => {
  let transport: StreamableHTTPServerTransport | undefined;

  try {
    if (!hasValidMcpCredential(req)) {
      res.status(401).json({ error: "Unauthorized MCP client" });
      return;
    }

    const sessionId = req.headers["mcp-session-id"];

    // Existing session: retain the identity captured at creation.
    if (typeof sessionId === "string") {
      transport = transports.get(sessionId);

      if (!transport) {
        res.status(404).json({
          error: "MCP session not found",
        });
        return;
      }

      await transport.handleRequest(req, res, req.body);
      return;
    }

    // New session: require a valid development user identity.
    const userId = req.headers["x-user-id"];

    if (
      typeof userId !== "string" ||
      !/^[a-zA-Z0-9_-]{1,100}$/.test(userId)
    ) {
      res.status(400).json({
        error: "A valid x-user-id header is required",
      });
      return;
    }

    transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      onsessioninitialized: (newSessionId) => {
        transports.set(newSessionId, transport!);
      },
    });

    transport.onclose = () => {
      const currentSessionId = transport?.sessionId;

      if (currentSessionId) {
        transports.delete(currentSessionId);
      }
    };

    const server = createMcpServer(userId);

    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (error) {
    console.error("MCP request failed:", error);

    if (!res.headersSent) {
      res.status(500).json({
        error: "Internal MCP server error",
      });
    }
  }
});

app.get("/mcp", async (req, res) => {
  if (!hasValidMcpCredential(req)) {
    res.status(401).json({ error: "Unauthorized MCP client" });
    return;
  }

  const sessionId = req.headers["mcp-session-id"];

  if (typeof sessionId !== "string") {
    res.status(400).json({
      error: "Missing MCP session ID",
    });
    return;
  }

  const transport = transports.get(sessionId);

  if (!transport) {
    res.status(404).json({
      error: "MCP session not found",
    });
    return;
  }

  await transport.handleRequest(req, res);
});

app.delete("/mcp", async (req, res) => {
  if (!hasValidMcpCredential(req)) {
    res.status(401).json({ error: "Unauthorized MCP client" });
    return;
  }

  const sessionId = req.headers["mcp-session-id"];

  if (typeof sessionId !== "string") {
    res.status(400).json({
      error: "Missing MCP session ID",
    });
    return;
  }

  const transport = transports.get(sessionId);

  if (!transport) {
    res.status(404).json({
      error: "MCP session not found",
    });
    return;
  }

  await transport.handleRequest(req, res);
});

app.get("/health", (_req, res) => {
  res.json({
    status: "healthy",
    service: "twiggy-mcp-server",
  });
});

export { app };

const isMainModule =
  process.argv[1] !== undefined &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url;

if (isMainModule) {
  app.listen(PORT, () => {
    console.log(`Twiggy MCP Server running on port ${PORT}`);
    console.log(`Commerce API: ${API_BASE_URL}`);
  });
}
