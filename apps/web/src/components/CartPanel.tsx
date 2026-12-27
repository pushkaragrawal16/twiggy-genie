import type { Cart, Order } from "../types";
import { formatMoney, formatOrderTime } from "../utils/format";
import { Icon } from "./Icon";

export function CartPanel({
  visible,
  cart,
  orders,
  busy,
  confirmationPending,
  onSendMessage,
  onOpenDiscover,
}: {
  visible: boolean;
  cart: Cart;
  orders: Order[];
  busy: boolean;
  confirmationPending: boolean;
  onSendMessage: (message: string) => void;
  onOpenDiscover: () => void;
}) {
  const cartItems = cart.cart?.items ?? [];

  return (
    <aside
      className={`cart-panel ${visible ? "mobile-show" : ""}`}
      aria-label="Shopping cart and recent orders"
    >
      <div className="cart-heading">
        <div>
          <div className="eyebrow">YOUR ORDER</div>
          <h2>
            Cart <span>{cart.summary.itemCount}</span>
          </h2>
        </div>
        <div className="cart-icon">
          <Icon name="bag" size={17} />
        </div>
      </div>

      {cartItems.length === 0 ? (
        <div className="cart-empty">
          <div className="empty-illustration">
            <div className="empty-bag">
              <Icon name="bag" size={24} />
            </div>
            <span>✳</span>
          </div>
          <strong>Your cart is empty</strong>
          <p>
            Pick a dish from an open restaurant menu, or ask Genie for a
            verified recommendation.
          </p>
          <button onClick={onOpenDiscover}>
            Explore menus
            <Icon name="arrow" size={13} />
          </button>
        </div>
      ) : (
        <>
          {cart.cart?.restaurant && (
            <div className="cart-restaurant">
              <span className="mini-restaurant-art">
                {cart.cart.restaurant.name.slice(0, 1)}
              </span>
              <div>
                <strong>{cart.cart.restaurant.name}</strong>
                <span>One restaurant per order</span>
              </div>
            </div>
          )}

          <div className="cart-items">
            {cartItems.map((item) => (
              <div className="cart-item" key={item.id}>
                <span
                  className={`food-mark ${item.dish.vegType === "veg" ? "veg" : item.dish.vegType === "egg" ? "egg" : "nonveg"}`}
                >
                  <i />
                </span>
                <div className="cart-item-main">
                  <strong>{item.dish.name}</strong>
                  <span>{formatMoney(item.unitPrice)} each</span>
                  <div className="quantity-control">
                    <button
                      aria-label={`Decrease quantity of ${item.dish.name}`}
                      disabled={busy || item.quantity <= 1}
                      onClick={() =>
                        onSendMessage(
                          `Change the quantity of ${item.dish.name} in my cart to ${item.quantity - 1}.`,
                        )
                      }
                    >
                      <Icon name="minus" size={11} />
                    </button>
                    <span>{item.quantity}</span>
                    <button
                      aria-label={`Increase quantity of ${item.dish.name}`}
                      disabled={busy || item.quantity >= 20}
                      onClick={() =>
                        onSendMessage(
                          `Change the quantity of ${item.dish.name} in my cart to ${item.quantity + 1}.`,
                        )
                      }
                    >
                      <Icon name="plus" size={11} />
                    </button>
                  </div>
                </div>
                <div className="cart-item-price">
                  <strong>{formatMoney(item.unitPrice * item.quantity)}</strong>
                  <button
                    className="remove-btn"
                    onClick={() =>
                      onSendMessage(
                        `Remove ${item.dish.name} from my cart.`,
                      )
                    }
                    disabled={busy}
                    aria-label={`Remove ${item.dish.name}`}
                  >
                    <Icon name="trash" size={12} />
                    <span>Remove</span>
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="cart-summary">
            <div className="subtotal-row">
              <span>Subtotal</span>
              <strong>{formatMoney(cart.summary.subtotal)}</strong>
            </div>
            <div className="subtotal-row subtotal-total">
              <span>Estimated total</span>
              <strong>{formatMoney(cart.summary.subtotal)}</strong>
            </div>
            <p className="cart-footnote">
              Delivery distance, ETA, and final total are verified by the
              backend order preview.
            </p>
          </div>

          <button
            className="checkout-button"
            onClick={() =>
              onSendMessage(
                "Please show me the complete order preview with all items, delivery estimate, and total. Do not place the order yet.",
              )
            }
            disabled={busy}
          >
            <span>{confirmationPending ? "Refresh preview" : "Review order"}</span>
            <Icon name="arrow" size={15} />
          </button>

          {confirmationPending && (
            <button
              className="confirm-order-secondary"
              onClick={() => onSendMessage("Yes, confirm.")}
              disabled={busy}
            >
              <Icon name="check" size={14} />
              Approve &amp; confirm order
            </button>
          )}
        </>
      )}

      <div className="order-status-block">
        <div className="discover-label">
          <span>RECENT ORDERS</span>
          <span className="subtle-label">{orders.length}</span>
        </div>
        {orders.slice(0, 4).map((order) => (
          <div className="order-row" key={order.id}>
            <div className="order-status-mark">
              <Icon name="clock" size={13} />
            </div>
            <div className="order-row-meta">
              <strong>{order.restaurant?.name ?? "Your order"}</strong>
              <span>
                {order.status.replaceAll("_", " ")} ·{" "}
                {formatMoney(order.totalAmount)}
              </span>
              {order.createdAt && (
                <small>{formatOrderTime(order.createdAt)}</small>
              )}
            </div>
          </div>
        ))}
        {orders.length === 0 && (
          <p className="no-orders">
            No orders yet. Confirmed orders appear here with live backend status.
          </p>
        )}
      </div>

      <div className="cart-trust">
        <Icon name="shield" size={14} />
        <span>All dietary &amp; allergen checks run server-side.</span>
      </div>
    </aside>
  );
}
