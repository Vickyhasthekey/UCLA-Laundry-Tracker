export const OUTCOMES = [
  "worked_fine",
  "problem",
] as const;

export const SETTINGS = {
  washer: [
    "cold",
    "warm",
    "hot",
    "delicate",
    "normal",
  ],
  dryer: [
    "low_heat",
    "medium_heat",
    "high_heat",
    "no_heat",
  ],
} as const;

export const SYMPTOMS = {
  washer: [
    "wont_start",
    "wont_drain",
    "clothes_still_dirty",
    "leaking",
    "unusual_noise",
  ],
  dryer: [
    "wont_start",
    "no_heat",
    "clothes_still_wet",
    "overheating",
    "unusual_noise",
  ],
} as const;

export const RATE_LIMITS = {
  machineCooldownSeconds: 180,
  deviceDailyLimit: 30,
  ipDailyLimit: 300,
} as const;
