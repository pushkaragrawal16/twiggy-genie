export type Session = {
  conversationId: string;
  conversationToken: string;
};

export type Message = {
  role: "assistant" | "user";
  content: string;
};

export type DietPreference =
  | "unspecified"
  | "veg"
  | "jain"
  | "vegan"
  | "egg"
  | "nonveg";

export type Profile = {
  id?: string;
  diet: DietPreference | string;
  allergens: string[];
  city: string;
  defaultBudget: number;
  address?: string | null;
  addressLat?: number | null;
  addressLng?: number | null;
};

export type Restaurant = {
  id: string;
  name: string;
  cuisine: string;
  city: string;
  rating: number;
  isOpen: boolean;
  priceBand: number;
  description?: string;
};

export type Dish = {
  id: string;
  name: string;
  price: number;
  rating: number;
  spiceLevel: number;
  vegType: string;
  jainFriendly: boolean;
  allergens: string[];
  allergenInfoStatus: string;
  veganStatus: string;
  prepMinutes: number;
};

export type CartItem = {
  id: string;
  dishId: string;
  quantity: number;
  unitPrice: number;
  dish: Dish;
};

export type Cart = {
  cart: {
    id: string;
    items: CartItem[];
    restaurant?: Restaurant | null;
  } | null;
  summary: {
    itemCount: number;
    subtotal: number;
    currency: string;
  };
};

export type Order = {
  id: string;
  status: string;
  totalAmount: number;
  restaurant?: { name: string };
  createdAt: string;
};

export type MenuResponse = {
  restaurant: Restaurant;
  dishes: Dish[];
  count: number;
  enforcedExcludeAllergens?: string[];
};

export type ChatResponse = {
  conversationId: string;
  reply: string;
  confirmationPending?: boolean;
};

export type MobilePanel = "chat" | "discover" | "cart";

export const EMPTY_CART: Cart = {
  cart: null,
  summary: { itemCount: 0, subtotal: 0, currency: "INR" },
};

export const SUPPORTED_CITIES = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Chennai",
  "Pune",
] as const;

export const COMMON_ALLERGENS = [
  "peanut",
  "dairy",
  "gluten",
  "soy",
  "egg",
  "shellfish",
  "tree_nut",
] as const;

export const DIET_OPTIONS: Array<{ value: DietPreference; label: string; desc: string }> = [
  { value: "unspecified", label: "Not set yet", desc: "Ask before filtering" },
  { value: "veg", label: "Vegetarian", desc: "No meat, poultry, or seafood" },
  { value: "jain", label: "Jain", desc: "Vegetarian & Jain friendly only" },
  { value: "vegan", label: "Vegan", desc: "Verified vegan dishes only" },
  { value: "egg", label: "Egg friendly", desc: "Vegetarian plus egg dishes" },
  { value: "nonveg", label: "No restriction", desc: "All verified menu items" },
];
