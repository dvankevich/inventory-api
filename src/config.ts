/** Its message names the invalid variables but never contains their values. */
export class InvalidSettingsError extends Error {}

export interface Config {
  port: number;
  databasePath: string;
  /** The only origin whose requests may use the session cookie. */
  publicOrigin: string;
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
