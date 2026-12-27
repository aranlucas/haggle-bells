import { config } from "zod";

// The standalone page blocks dynamic code. Configure Zod before importing
// any schemas so it never tries to compile a validator in this page.
config({ jitless: true });
