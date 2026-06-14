// Shared auth constants for the session/presentation gate (Item 10). Kept in a plain module so the
// Edge middleware and the Node route handlers can both import it without coupling to either runtime.
export const SESSION_COOKIE = "loop_session";
