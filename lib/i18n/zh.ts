import { zhSite } from "./zh-site";
import { zhAdmin } from "./zh-admin";

/** Chinese dictionary, keyed by the Mongolian source string. */
export const zh: Record<string, string> = { ...zhSite, ...zhAdmin };
