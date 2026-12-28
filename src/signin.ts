import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

/** Reads and replaces one private JSON file. A crash mid-write leaves the old file whole. */
export class PrivateFile<T> {
  private readonly file: string;

  constructor(file: string) {
    this.file = file;
  }

  async read(): Promise<T | undefined> {
    try {
      return JSON.parse(await readFile(this.file, "utf8")) as T;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        return undefined;
      }

      throw error;
    }
  }

  async write(value: T): Promise<void> {
    await mkdir(path.dirname(this.file), { recursive: true, mode: 0o700 });
    const next = `${this.file}.${randomBytes(6).toString("hex")}`;
    await writeFile(next, JSON.stringify(value), { mode: 0o600 });
    await rename(next, this.file);
  }
}

export interface Grant {
  clientId: string;
  refreshToken: string;
  accessToken: string;
  expiresAt: number;
  tokenEndpoint: string;
}

interface Metadata {
  authorization_endpoint: string;
  token_endpoint: string;
  registration_endpoint: string;
  issuer: string;
}

interface TokenReply {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
}

/** Safe to show the owner: it never carries a token or a code. */
export class SignInError extends Error {}

const SCOPE = "digits:access offline_access";

/**
 * Signs this agent in to the call agent as its own app. The owner approves it in their browser;
 * the agent then keeps a refresh token on its own disk and trades it for short-lived access.
 */
export class SignIn {
  private readonly resource: string;
  private readonly origin: string;
  private readonly redirect: string;
  private readonly store: PrivateFile<Grant>;
  private readonly http: typeof fetch;
  private pending:
    | {
        state: string;
        verifier: string;
        clientId: string;
        metadata: Metadata;
        expires: number;
      }
    | undefined;
  private refreshing: Promise<Grant> | undefined;

  constructor(options: {
    gateway: string;
    self: string;
    done: string;
    store: PrivateFile<Grant>;
    fetch?: typeof fetch;
  }) {
    this.origin = options.gateway;
    this.resource = `${options.gateway}/mcp`;
    this.redirect = `${options.self}${options.done}`;
    this.store = options.store;
    this.http = options.fetch ?? fetch;
  }

  async linked(): Promise<boolean> {
    return (await this.store.read()) !== undefined;
  }

  /** Returns the address the owner opens to approve this agent. */
  async start(): Promise<string> {
    // The locally installed desk uses a loopback redirect. Deployed web clients require HTTPS.
    const back = new URL(this.redirect);
    const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(
      back.hostname,
    );
    if (
      back.protocol !== "https:" &&
      !(loopback && back.protocol === "http:")
    ) {
      throw new SignInError(
        "Use an HTTPS address or the installed desk’s local loopback address.",
      );
    }
    const metadata = await this.discover();
    const client = await this.json<{ client_id?: string }>(
      metadata.registration_endpoint,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          client_name: "Haggle Bells",
          token_endpoint_auth_method: "none",
          application_type: loopback ? "native" : "web",
          grant_types: ["authorization_code", "refresh_token"],
          response_types: ["code"],
          redirect_uris: [this.redirect],
          resources: [this.resource],
          scope: SCOPE,
        }),
      },
    );

    if (!client.client_id) {
      throw new SignInError("The sign-in service did not register this agent.");
    }

    const state = randomBytes(24).toString("base64url");
    const verifier = randomBytes(48).toString("base64url");
    this.pending = {
      state,
      verifier,
      clientId: client.client_id,
      metadata,
      expires: Date.now() + 10 * 60_000,
    };
    const url = new URL(metadata.authorization_endpoint);
    url.search = new URLSearchParams({
      response_type: "code",
      client_id: client.client_id,
      redirect_uri: this.redirect,
      scope: SCOPE,
      state,
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
      resource: this.resource,
    }).toString();

    return url.href;
  }

  async finish(params: URLSearchParams): Promise<void> {
    const { pending } = this;
    this.pending = undefined;
    const code = params.get("code");

    if (
      !pending ||
      !code ||
      pending.expires < Date.now() ||
      !same(params.get("state") ?? "", pending.state)
    ) {
      throw new SignInError("That sign-in link has expired. Start again.");
    }

    const issuer = params.get("iss");

    if (issuer !== null && issuer !== pending.metadata.issuer) {
      throw new SignInError("The sign-in came back from the wrong place.");
    }

    await this.trade(pending.clientId, pending.metadata.token_endpoint, {
      grant_type: "authorization_code",
      code,
      redirect_uri: this.redirect,
      code_verifier: pending.verifier,
    });
  }

  /** A token with at least a minute left. Concurrent callers share one refresh, since it can rotate. */
  async token(): Promise<string> {
    const grant = await this.store.read();

    if (!grant) {
      throw new SignInError("Sign in to the call agent first.");
    }

    if (grant.expiresAt - Date.now() > 60_000) {
      return grant.accessToken;
    }

    this.refreshing ??= this.trade(
      grant.clientId,
      grant.tokenEndpoint,
      {
        grant_type: "refresh_token",
        refresh_token: grant.refreshToken,
      },
      grant.refreshToken,
    ).finally(() => {
      this.refreshing = undefined;
    });

    return (await this.refreshing).accessToken;
  }

  private async trade(
    clientId: string,
    tokenEndpoint: string,
    body: Record<string, string>,
    previous?: string,
  ): Promise<Grant> {
    const reply = await this.json<TokenReply>(tokenEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        ...body,
        client_id: clientId,
        resource: this.resource,
      }).toString(),
    });
    const refreshToken = reply.refresh_token ?? previous;

    if (!reply.access_token || !refreshToken) {
      throw new SignInError(
        "The sign-in service did not grant lasting access.",
      );
    }

    const grant = {
      clientId,
      tokenEndpoint,
      refreshToken,
      accessToken: reply.access_token,
      expiresAt: Date.now() + (reply.expires_in ?? 300) * 1000,
    };
    await this.store.write(grant);

    return grant;
  }

  private async discover(): Promise<Metadata> {
    const guarded = await this.json<{
      resource?: string;
      authorization_servers?: string[];
    }>(`${this.origin}/.well-known/oauth-protected-resource/mcp`);
    const issuer = guarded.authorization_servers?.[0];

    if (guarded.resource !== this.resource || !issuer?.startsWith("https://")) {
      throw new SignInError("The call agent did not say where to sign in.");
    }

    const { origin, pathname } = new URL(issuer);
    const suffix = pathname === "/" ? "" : pathname;
    const metadata = await this.json<Partial<Metadata>>(
      `${origin}/.well-known/oauth-authorization-server${suffix}`,
    );
    const { authorization_endpoint, token_endpoint, registration_endpoint } =
      metadata;

    if (
      metadata.issuer !== issuer ||
      !authorization_endpoint ||
      !token_endpoint ||
      !registration_endpoint
    ) {
      throw new SignInError("The sign-in service gave incomplete details.");
    }

    for (const endpoint of [
      authorization_endpoint,
      token_endpoint,
      registration_endpoint,
    ]) {
      if (new URL(endpoint).origin !== origin) {
        throw new SignInError("The sign-in service pointed somewhere else.");
      }
    }

    return {
      issuer,
      authorization_endpoint,
      token_endpoint,
      registration_endpoint,
    };
  }

  private async json<T>(url: string, init: RequestInit = {}): Promise<T> {
    const response = await this.http(url, {
      ...init,
      redirect: "error",
      signal: AbortSignal.timeout(20_000),
    });

    if (!response.ok) {
      throw new SignInError(`The sign-in service answered ${response.status}.`);
    }

    return (await response.json()) as T;
  }
}

export function same(a: string, b: string): boolean {
  const hash = (text: string) => createHash("sha256").update(text).digest();

  return timingSafeEqual(hash(a), hash(b));
}
