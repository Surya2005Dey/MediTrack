import { z } from "zod";

/** bcrypt reads only the first 72 bytes, so anything longer is refused rather than cut. */
export const newPassword = z
  .string()
  .min(8, "Use at least 8 characters")
  .refine((v) => Buffer.byteLength(v) <= 72, "That password is too long. Use a shorter one.");
