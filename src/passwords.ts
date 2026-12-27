import {
  argon2,
  type Argon2Parameters,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";

const argon2Async = promisify(argon2);

type Cost = Pick<Argon2Parameters, "memory" | "passes" | "parallelism">;

const cost: Cost = { memory: 19 * 1024, passes: 2, parallelism: 1 };
const saltLength = 16;
const hashLength = 32;

/** Never matches any password, but costs as much to check as a real hash. */
const decoyHash = encode(
  cost,
  randomBytes(saltLength),
  randomBytes(hashLength),
);

/** Hashes a password into a string that also holds its salt and parameters. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(saltLength);
  return encode(cost, salt, await derive(password, salt, cost, hashLength));
}

/**
 * Checks a password against a hash from `hashPassword`. Without a hash the
 * result is always false, but the check takes as long as a real one.
 */
export async function verifyPassword(
  password: string,
  storedHash: string = decoyHash,
): Promise<boolean> {
  const { cost, salt, hash } = decode(storedHash);
  return timingSafeEqual(await derive(password, salt, cost, hash.length), hash);
}

function derive(password: string, salt: Buffer, cost: Cost, tagLength: number) {
  return argon2Async("argon2id", {
    message: password,
    nonce: salt,
    tagLength,
    ...cost,
  });
}

// The standard PHC string format. Version 19 (0x13) is the current Argon2.
function encode(cost: Cost, salt: Buffer, hash: Buffer) {
  const base64 = (bytes: Buffer) => bytes.toString("base64").replace(/=+$/, "");
  return `$argon2id$v=19$m=${cost.memory},t=${cost.passes},p=${cost.parallelism}$${base64(salt)}$${base64(hash)}`;
}

function decode(encoded: string) {
  const match =
    /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([^$]+)\$([^$]+)$/.exec(
      encoded,
    );
  if (!match) {
    throw new Error("Unsupported password hash format");
  }
  const [, memory, passes, parallelism, salt, hash] = match;
  return {
    cost: {
      memory: Number(memory),
      passes: Number(passes),
      parallelism: Number(parallelism),
    },
    salt: Buffer.from(salt, "base64"),
    hash: Buffer.from(hash, "base64"),
  };
}
