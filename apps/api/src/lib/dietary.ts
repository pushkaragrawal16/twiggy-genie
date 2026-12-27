export type VeganStatus =
  | "UNKNOWN"
  | "VERIFIED_VEGAN"
  | "NOT_VEGAN";

export interface VeganDish {
  vegType: string;
  veganStatus: VeganStatus;
}

export interface JainDish {
  vegType: string;
  jainFriendly: boolean;
}

export function validateDishVegetarianStatus(
  dish: { vegType: string },
  userDiet: string,
) {
  if (userDiet.trim().toLowerCase() !== "veg") {
    return { safe: true, statusCode: 200, body: {} };
  }

  if (dish.vegType !== "veg") {
    return {
      safe: false,
      statusCode: 403,
      body: { error: "This dish violates your vegetarian preference" },
    };
  }

  return { safe: true, statusCode: 200, body: {} };
}

export function validateDishJainStatus(
  dish: JainDish,
  userDiet: string,
) {
  if (userDiet.trim().toLowerCase() !== "jain") {
    return { safe: true, statusCode: 200, body: {} };
  }

  if (dish.vegType !== "veg" || !dish.jainFriendly) {
    return {
      safe: false,
      statusCode: 403,
      body: { error: "This dish does not satisfy your Jain preference" },
    };
  }

  return { safe: true, statusCode: 200, body: {} };
}

export function validateDishVeganStatus(
  dish: VeganDish,
  userDiet: string
) {
  if (userDiet.trim().toLowerCase() !== "vegan") {
    return {
      safe: true,
      statusCode: 200,
      body: {},
    };
  }

  if (dish.veganStatus === "UNKNOWN") {
    return {
      safe: false,
      statusCode: 403,
      body: {
        error:
          "Cannot use this dish because its vegan information is unverified",
        veganStatus: dish.veganStatus,
      },
    };
  }

  if (
    dish.vegType !== "veg" ||
    dish.veganStatus !== "VERIFIED_VEGAN"
  ) {
    return {
      safe: false,
      statusCode: 403,
      body: {
        error: "This dish does not satisfy your vegan preference",
        veganStatus: dish.veganStatus,
      },
    };
  }

  return {
    safe: true,
    statusCode: 200,
    body: {},
  };
}
