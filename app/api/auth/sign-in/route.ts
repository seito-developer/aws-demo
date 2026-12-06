import { route } from "../_shared";
import { handleSignIn } from "../_handlers";

export const POST = route(handleSignIn);
