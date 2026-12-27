import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import {
  COMMON_ALLERGENS,
  DIET_OPTIONS,
  SUPPORTED_CITIES,
} from "../types";
import type { Profile } from "../types";
import { formatAllergenLabel } from "../utils/format";
import { Icon } from "./Icon";

export function ProfileDrawer({
  open,
  profile,
  saving,
  error,
  saveSuccess,
  onClose,
  onChange,
  onSave,
  onUseLocation,
  locationLoading,
}: {
  open: boolean;
  profile: Profile | null;
  saving: boolean;
  error: string;
  saveSuccess: boolean;
  onClose: () => void;
  onChange: (next: Profile) => void;
  onSave: (event: FormEvent<HTMLFormElement>) => void;
  onUseLocation: () => void;
  locationLoading: boolean;
}) {
  const [allergenDraft, setAllergenDraft] = useState("");

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  function toggleAllergen(allergen: string) {
    if (!profile) return;
    const exists = profile.allergens.some(
      (item) => item.toLowerCase() === allergen.toLowerCase(),
    );
    onChange({
      ...profile,
      allergens: exists
        ? profile.allergens.filter(
            (item) => item.toLowerCase() !== allergen.toLowerCase(),
          )
        : [...profile.allergens, allergen],
    });
  }

  function addCustomAllergen() {
    const value = allergenDraft.trim().toLowerCase();
    if (
      !value ||
      !profile ||
      profile.allergens.some((item) => item.toLowerCase() === value)
    ) {
      return;
    }
    onChange({ ...profile, allergens: [...profile.allergens, value] });
    setAllergenDraft("");
  }

  return (
    <div
      className="drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-drawer-title"
      onClick={onClose}
    >
      <div
        className="drawer-sheet"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="drawer-head">
          <div className="drawer-title-group">
            <div className="preferences-icon">
              <Icon name="leaf" size={18} />
            </div>
            <div>
              <div className="eyebrow">USER PROFILE</div>
              <h2 id="profile-drawer-title">Food &amp; delivery preferences</h2>
            </div>
          </div>
          <button
            className="icon-button"
            onClick={onClose}
            aria-label="Close profile preferences"
          >
            <Icon name="close" size={18} />
          </button>
        </div>

        <div className="drawer-body">
          {!profile ? (
            <div className="inline-loading">
              <span className="spinner" />
              Loading your saved profile…
            </div>
          ) : (
            <form className="profile-form" onSubmit={onSave}>
              <div className="form-section">
                <label className="form-section-label">Dietary preference</label>
                <div className="diet-grid">
                  {DIET_OPTIONS.map((option) => (
                    <button
                      type="button"
                      key={option.value}
                      className={`diet-option ${profile.diet === option.value ? "selected" : ""}`}
                      onClick={() => onChange({ ...profile, diet: option.value })}
                    >
                      <strong>{option.label}</strong>
                      <span>{option.desc}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="form-section">
                <label className="form-section-label">
                  Allergen restrictions
                </label>
                <p className="form-hint">
                  When set, only dishes with verified allergen records free of
                  these items are allowed.
                </p>
                <div className="allergen-presets">
                  {COMMON_ALLERGENS.map((allergen) => {
                    const active = profile.allergens.some(
                      (item) => item.toLowerCase() === allergen,
                    );
                    return (
                      <button
                        type="button"
                        key={allergen}
                        className={`preset-chip ${active ? "active" : ""}`}
                        onClick={() => toggleAllergen(allergen)}
                        aria-pressed={active}
                      >
                        {active && <Icon name="check" size={11} />}
                        {formatAllergenLabel(allergen)}
                      </button>
                    );
                  })}
                </div>
                <div className="allergen-input">
                  <input
                    value={allergenDraft}
                    onChange={(event) => setAllergenDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        addCustomAllergen();
                      }
                    }}
                    placeholder="Add another allergen (e.g. peanuts, milk)"
                    aria-label="Add allergen"
                  />
                  <button
                    type="button"
                    onClick={addCustomAllergen}
                    aria-label="Add allergen"
                  >
                    <Icon name="plus" size={15} />
                  </button>
                </div>
                {profile.allergens.length > 0 && (
                  <div className="allergen-tags">
                    {profile.allergens.map((allergen) => (
                      <button
                        type="button"
                        key={allergen}
                        onClick={() => toggleAllergen(allergen)}
                        aria-label={`Remove ${allergen}`}
                      >
                        {formatAllergenLabel(allergen)}
                        <span>×</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="form-section">
                <div className="preference-grid">
                  <label className="field-label">
                    City
                    <select
                      value={profile.city}
                      onChange={(event) =>
                        onChange({ ...profile, city: event.target.value })
                      }
                    >
                      {SUPPORTED_CITIES.map((city) => (
                        <option key={city} value={city}>
                          {city}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field-label">
                    Default budget (₹)
                    <input
                      type="number"
                      min="1"
                      max="100000"
                      value={profile.defaultBudget || ""}
                      onChange={(event) =>
                        onChange({
                          ...profile,
                          defaultBudget:
                            event.target.value === ""
                              ? 0
                              : Number(event.target.value),
                        })
                      }
                    />
                  </label>
                </div>
              </div>

              <div className="form-section">
                <label className="field-label">
                  Delivery address
                  <input
                    value={profile.address ?? ""}
                    onChange={(event) =>
                      onChange({ ...profile, address: event.target.value })
                    }
                    placeholder="Street, building, landmark"
                  />
                </label>
                <div className="preference-grid">
                  <label className="field-label">
                    Latitude
                    <input
                      type="number"
                      min="-90"
                      max="90"
                      step="any"
                      value={profile.addressLat ?? ""}
                      onChange={(event) =>
                        onChange({
                          ...profile,
                          addressLat:
                            event.target.value === ""
                              ? null
                              : Number(event.target.value),
                        })
                      }
                      placeholder="12.9716"
                    />
                  </label>
                  <label className="field-label">
                    Longitude
                    <input
                      type="number"
                      min="-180"
                      max="180"
                      step="any"
                      value={profile.addressLng ?? ""}
                      onChange={(event) =>
                        onChange({
                          ...profile,
                          addressLng:
                            event.target.value === ""
                              ? null
                              : Number(event.target.value),
                        })
                      }
                      placeholder="77.5946"
                    />
                  </label>
                </div>
                <button
                  className="location-button"
                  type="button"
                  onClick={onUseLocation}
                  disabled={locationLoading}
                >
                  <span>
                    {locationLoading
                      ? "Getting location…"
                      : "Use current location for delivery estimate"}
                  </span>
                  <Icon name="pin" size={14} />
                </button>
              </div>

              {error && (
                <div className="drawer-feedback drawer-error" role="alert">
                  <Icon name="alert" size={14} />
                  <span>{error}</span>
                </div>
              )}

              {saveSuccess && (
                <div className="drawer-feedback drawer-success" role="status">
                  <Icon name="check" size={14} />
                  <span>Preferences saved to your profile.</span>
                </div>
              )}

              <div className="drawer-footer">
                <button
                  type="button"
                  className="btn-ghost-sm"
                  onClick={onClose}
                >
                  Close
                </button>
                <button
                  className="btn-primary-md"
                  type="submit"
                  disabled={saving}
                >
                  {saving ? "Saving…" : "Save preferences"}
                  <Icon name="arrow" size={15} />
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
