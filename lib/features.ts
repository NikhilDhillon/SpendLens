/**
 * Ask SpendLens is only available in local development for now. Builds replace
 * NODE_ENV with "production", which hides its UI and makes its API return 404.
 */
export const ASK_ENABLED = process.env.NODE_ENV !== "production";
