import type { AuthFn } from "eve/channels/auth";
import { eveChannel } from "eve/channels/eve";
import { desk } from "../lib/desk.ts";

/** Only the owner's browser may chat. */
const owner: AuthFn<Request> = async (request) => {
  const at = await desk();
  return !at.offline && (await at.isOwner(request))
    ? {
        authenticator: "haggle-owner",
        principalId: "owner",
        principalType: "user",
        attributes: {},
      }
    : null;
};

export default eveChannel({ auth: [owner] });
