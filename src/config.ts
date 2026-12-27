export interface Config {
  port: number;
  databasePath: string;
  initialAdministrator: InitialAdministratorConfig;
}

/** Raw `ADMIN_*` values. They are checked only when they are needed. */
export interface InitialAdministratorConfig {
  username?: string;
  password?: string;
  displayName?: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    port: Number(env.PORT ?? 3000),
    databasePath: env.DATABASE_PATH ?? "./data/inventory.db",
    initialAdministrator: {
      username: env.ADMIN_USERNAME,
      password: env.ADMIN_PASSWORD,
      displayName: env.ADMIN_DISPLAY_NAME,
    },
  };
}
