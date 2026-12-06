import { route } from "../_shared";
import { handleVerificationEmail } from "../_handlers";

export const POST = route(handleVerificationEmail);
