import { isIP } from "node:net";

/** Its message names the invalid variables but never contains their values. */
export class InvalidSettingsError extends Error {}

export interface Config {
  port: number;
  databasePath: string;
  /** The only origin whose requests may use the session cookie. */
  publicOrigin: string;
  /** The proxies whose `X-Forwarded-For` header gives the client address. */
  trustedProxy: string[];
  initialAdministrator: InitialAdministratorConfig;
}

/** Raw `ADMIN_*` values. They are checked only when they are needed. */
export interface InitialAdministratorConfig {
  username?: string;
  password?: string;
  displayName?: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const port = Number(env.PORT ?? 3000);
  return {
    port,
    databasePath: env.DATABASE_PATH ?? "./data/inventory.db",
    publicOrigin:
      env.PUBLIC_ORIGIN === undefined
        ? localOrigin(port)
        : checkedOrigin(env.PUBLIC_ORIGIN),
    trustedProxy: checkedProxies(env.TRUSTED_PROXY ?? "loopback"),
    initialAdministrator: {
      username: env.ADMIN_USERNAME,
      password: env.ADMIN_PASSWORD,
      displayName: env.ADMIN_DISPLAY_NAME,
    },
  };
}

/** Browsers leave the default port out of the origin. */
function localOrigin(port: number) {
  return port === 80 ? "http://localhost" : `http://localhost:${port}`;
}

/**
 * Returns the value if it is an origin exactly as browsers send it. Any other
 * value would never match and refuse every request that uses the cookie.
 */
function checkedOrigin(value: string) {
  if (!/^https?:/.test(value) || URL.parse(value)?.origin !== value) {
    throw new InvalidSettingsError(
      "PUBLIC_ORIGIN must be an origin as browsers send it, such as https://inventory.example: http or https, a host in lower case, no default port, no path and no trailing slash",
    );
  }
  return value;
}

/** Splits a comma-separated list of proxies in the notation of Express. */
function checkedProxies(value: string) {
  const proxies = value.split(",").map((proxy) => proxy.trim());
  if (!proxies.every(isProxy)) {
    throw new InvalidSettingsError(
      "TRUSTED_PROXY must be a comma-separated list of IP addresses, subnets such as 10.0.0.0/8, or the names loopback, linklocal and uniquelocal",
    );
  }
  return proxies;
}

function isProxy(value: string) {
  if (["loopback", "linklocal", "uniquelocal"].includes(value)) {
    return true;
  }
  const [address = "", prefix, ...rest] = value.split("/");
  const version = isIP(address);
  if (version === 0 || rest.length > 0) {
    return false;
  }
  // Express rejects some IPv6 addresses with a zone or an embedded IPv4
  // address, and silently never matches others.
  if (version === 6 && /[%.]/.test(address)) {
    return false;
  }
  return (
    prefix === undefined ||
    (/^[1-9]\d*$/.test(prefix) && Number(prefix) <= (version === 4 ? 32 : 128))
  );
}
