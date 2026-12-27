import { useMemo, useState } from "react";
import type { Dish, MenuResponse, Profile, Restaurant } from "../types";
import {
  describeAllergenStatus,
  formatDietLabel,
  formatMoney,
  formatSpiceLevel,
} from "../utils/format";
import { Icon } from "./Icon";

export function DiscoverPanel({
  visible,
  booting,
  restaurants,
  selectedCity,
  profile,
  menu,
  menuLoading,
  busy,
  onSelectRestaurant,
  onCloseMenu,
  onAddDish,
  onOpenProfile,
  onRefreshRestaurants,
}: {
  visible: boolean;
  booting: boolean;
  restaurants: Restaurant[];
  selectedCity: string;
  profile: Profile | null;
  menu: MenuResponse | null;
  menuLoading: boolean;
  busy: boolean;
  onSelectRestaurant: (restaurant: Restaurant) => void;
  onCloseMenu: () => void;
  onAddDish: (dish: Dish, restaurant: Restaurant) => void;
  onOpenProfile: () => void;
  onRefreshRestaurants: () => void;
}) {
  const [query, setQuery] = useState("");
  const [filterMode, setFilterMode] = useState<"all" | "open" | "top">("all");

  const filteredRestaurants = useMemo(() => {
    const q = query.trim().toLowerCase();
    return restaurants.filter((restaurant) => {
      if (filterMode === "open" && !restaurant.isOpen) return false;
      if (filterMode === "top" && restaurant.rating < 4.2) return false;
      if (!q) return true;
      return (
        restaurant.name.toLowerCase().includes(q) ||
        restaurant.cuisine.toLowerCase().includes(q)
      );
    });
  }, [restaurants, query, filterMode]);

  return (
    <section
      className={`discover-panel ${visible ? "mobile-show" : ""}`}
      aria-label="Discover restaurants and menus"
    >
      <div className="section-heading">
        <div>
          <div className="eyebrow">DISCOVER</div>
          <h1>
            Good food,
            <br />
            <em>good feeling.</em>
          </h1>
        </div>
        <button
          className="icon-button"
          onClick={onRefreshRestaurants}
          aria-label="Refresh restaurants"
          title="Refresh restaurants"
          disabled={booting}
        >
          <Icon name="refresh" size={16} />
        </button>
      </div>
      <p className="intro-copy">
        Browse open kitchens in {selectedCity} or let Genie narrow down the menu.
      </p>

      <div className="discover-search">
        <Icon name="search" size={14} />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search restaurant or cuisine…"
          aria-label="Search restaurants"
        />
      </div>

      <div className="filter-pills" role="tablist" aria-label="Filter restaurants">
        <button
          role="tab"
          aria-selected={filterMode === "all"}
          className={filterMode === "all" ? "active" : ""}
          onClick={() => setFilterMode("all")}
        >
          All ({restaurants.length})
        </button>
        <button
          role="tab"
          aria-selected={filterMode === "open"}
          className={filterMode === "open" ? "active" : ""}
          onClick={() => setFilterMode("open")}
        >
          Open
        </button>
        <button
          role="tab"
          aria-selected={filterMode === "top"}
          className={filterMode === "top" ? "active" : ""}
          onClick={() => setFilterMode("top")}
        >
          4.2+ ★
        </button>
      </div>

      {!menu && (
        <>
          <div className="discover-label">
            <span>NEAR YOU · {selectedCity.toUpperCase()}</span>
            <span className="subtle-label">{filteredRestaurants.length} spots</span>
          </div>
          <div className="restaurant-list">
            {booting && (
              <div className="inline-loading">
                <span className="spinner" />
                Loading restaurants…
              </div>
            )}
            {!booting &&
              filteredRestaurants.slice(0, 12).map((restaurant, index) => (
                <button
                  className="restaurant-card"
                  key={restaurant.id}
                  onClick={() => onSelectRestaurant(restaurant)}
                >
                  <div className={`restaurant-art art-${index % 4}`}>
                    <span>{restaurant.name.slice(0, 1)}</span>
                    <i>✳</i>
                  </div>
                  <div className="restaurant-info">
                    <strong>{restaurant.name}</strong>
                    <span>
                      {restaurant.cuisine} <b>·</b>{" "}
                      <Icon name="star" size={10} className="inline-star" />{" "}
                      {restaurant.rating.toFixed(1)}
                    </span>
                  </div>
                  <span
                    className={`open-indicator ${restaurant.isOpen ? "" : "closed"}`}
                  >
                    {restaurant.isOpen ? "Open" : "Closed"}
                  </span>
                </button>
              ))}
            {!booting && filteredRestaurants.length === 0 && (
              <div className="empty-card">
                No restaurants match your filter in {selectedCity}.
              </div>
            )}
          </div>
        </>
      )}

      {menuLoading && (
        <div className="inline-loading menu-loading">
          <span className="spinner" />
          Loading filtered menu…
        </div>
      )}

      {menu && (
        <div className="menu-block">
          <button className="back-link" onClick={onCloseMenu}>
            <Icon name="arrowLeft" size={13} />
            Back to restaurants
          </button>
          <div className="menu-heading">
            <div>
              <div className="eyebrow">
                MENU · {menu.restaurant.cuisine.toUpperCase()}
              </div>
              <h2>{menu.restaurant.name}</h2>
              <span className="menu-submeta">
                {menu.restaurant.rating.toFixed(1)} ★ ·{" "}
                {menu.restaurant.isOpen ? "Open now" : "Currently closed"} ·{" "}
                {menu.count} matching {menu.count === 1 ? "dish" : "dishes"}
              </span>
            </div>
            <button
              className="icon-button"
              onClick={onCloseMenu}
              aria-label="Close menu"
            >
              <Icon name="close" size={16} />
            </button>
          </div>

          {menu.enforcedExcludeAllergens &&
            menu.enforcedExcludeAllergens.length > 0 && (
              <div className="menu-safety-banner">
                <Icon name="shield" size={13} />
                <span>
                  Filtered for verified dishes without{" "}
                  {menu.enforcedExcludeAllergens.join(", ")}
                </span>
              </div>
            )}

          <div className="dish-card-list">
            {menu.dishes.slice(0, 12).map((dish) => {
              const allergen = describeAllergenStatus(dish);
              return (
                <article className="dish-card" key={dish.id}>
                  <div className="dish-card-top">
                    <span
                      className={`food-mark ${dish.vegType === "veg" ? "veg" : dish.vegType === "egg" ? "egg" : "nonveg"}`}
                      title={dish.vegType}
                    >
                      <i />
                    </span>
                    <div className="dish-card-title">
                      <strong>{dish.name}</strong>
                      <span className="dish-card-meta">
                        {dish.rating.toFixed(1)} ★ · {dish.prepMinutes}m ·{" "}
                        {formatSpiceLevel(dish.spiceLevel)}
                      </span>
                    </div>
                    <strong className="dish-card-price">
                      {formatMoney(dish.price)}
                    </strong>
                  </div>

                  <div className="dish-card-badges">
                    {dish.jainFriendly && (
                      <span className="badge badge-jain">Jain</span>
                    )}
                    {dish.veganStatus === "VERIFIED_VEGAN" && (
                      <span className="badge badge-vegan">Verified Vegan</span>
                    )}
                    <span className={`badge badge-allergen-${allergen.tone}`}>
                      {allergen.label}
                    </span>
                  </div>

                  <div className="dish-card-footer">
                    <span className="dish-id">{dish.id}</span>
                    <button
                      className="dish-add-btn"
                      onClick={() => onAddDish(dish, menu.restaurant)}
                      disabled={busy || !menu.restaurant.isOpen}
                      aria-label={`Ask Genie to add ${dish.name} to cart`}
                    >
                      <Icon name="plus" size={13} />
                      <span>Add via Genie</span>
                    </button>
                  </div>
                </article>
              );
            })}
            {menu.dishes.length === 0 && (
              <div className="empty-card">
                No verified dishes match your active dietary, allergen, and
                budget preferences here.
              </div>
            )}
          </div>
        </div>
      )}

      <button className="profile-summary-card" onClick={onOpenProfile}>
        <div className="preferences-icon">
          <Icon name="leaf" size={17} />
        </div>
        <div className="profile-summary-text">
          <strong>Your food profile</strong>
          <span>
            {profile
              ? `${formatDietLabel(profile.diet)} · ${profile.city} · ${formatMoney(profile.defaultBudget)}`
              : "Loading profile…"}
          </span>
          {profile && profile.allergens.length > 0 && (
            <span className="profile-summary-allergens">
              Excluding: {profile.allergens.join(", ")}
            </span>
          )}
        </div>
        <Icon name="arrow" size={15} className="profile-summary-arrow" />
      </button>
    </section>
  );
}
