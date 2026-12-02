import { z } from "zod";

export const learnerEmailSchema = z.string().trim().email().max(254);
export const learnerPasswordSchema = z.string().min(12).max(128);
export const learnerLoginPasswordSchema = z.string().min(1).max(128);
export const learnerNameSchema = z.string().trim().min(1).max(100);
