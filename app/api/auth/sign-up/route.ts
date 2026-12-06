import { route } from "../_shared";
import { handleSignUp } from "../_handlers";

export const POST = route(handleSignUp);
