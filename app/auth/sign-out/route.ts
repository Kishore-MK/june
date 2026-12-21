import { signOut } from "@/site/auth/handlers";

/** Sign out: deletes the server-side session, so the old cookie stops working. */
export const POST = signOut;
