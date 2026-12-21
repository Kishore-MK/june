import { disconnectRoute } from "@/connect/routes";

/** Removes the connection (dashboard session + same-origin form post). */
export const POST = disconnectRoute;
