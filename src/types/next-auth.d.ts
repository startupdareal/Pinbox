// The session shape Pinbox sends to the browser (src/server/auth/config.ts,
// toPinboxSession). Only who is signed in: never tokens or keys (PRD req. 4).
import "next-auth";

declare module "next-auth" {
  interface Session {
    user: { id: string; email: string; name: string | null; image: string | null };
  }
}
