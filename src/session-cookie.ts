import type { CookieOptions, Request, Response } from "express";

const name = "__Host-session";

// Browsers accept the `__Host-` prefix only with `Secure`, `Path=/` and no
// `Domain`, so there is deliberately no switch to turn `Secure` off.
const options: CookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: "lax",
  path: "/",
};

export function setSessionCookie(res: Response, token: string) {
  res.cookie(name, token, options);
}

export function clearSessionCookie(res: Response) {
  res.clearCookie(name, options);
}

/** The token in the session cookie, if the request has one. */
export function readSessionCookie(req: Request): string | undefined {
  // Tokens are base64url, so there is nothing to unquote or decode.
  const prefix = `${name}=`;
  // Not `trim()`: it also strips characters that browsers treat as part of the
  // name, so a cookie without the `__Host-` guarantees could pass for ours.
  return req
    .get("Cookie")
    ?.split(/;[ \t]*/)
    .find((pair) => pair.startsWith(prefix))
    ?.slice(prefix.length);
}
