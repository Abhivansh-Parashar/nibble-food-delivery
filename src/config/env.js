import dotenv from "dotenv";
import { z } from "zod";

dotenv.config();

const originSchema = process.env.NODE_ENV === "production"
  ? z.string().url().refine((value) => new URL(value).protocol === "https:", "Production origins must use HTTPS")
  : z.string().url();

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]),
  PORT: z.coerce.number().int().positive().default(5000),
  CLIENT_URL: originSchema.default("http://localhost:5173"),
  OPERATIONS_URL: originSchema.default("http://localhost:5174"),
  MONGO_URI: z.string().trim().optional(),
  JWT_SECRET: z.string().min(32),
  JWT_EXPIRES_IN: z.string().default("7d"),
  COOKIE_NAME: z.string().default("food_delivery_token"),
  ENABLE_TEST_PAYMENTS: z.enum(["true", "false"]).default("false").transform((value) => value === "true"),
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
  OPENROUTESERVICE_API_KEY: z.string().optional(),
  GOOGLE_CLIENT_ID: z.string().optional()
});

const isTestMode = process.env.NODE_ENV === "test";
const normalizedEnv = {
  ...process.env,
  MONGO_URI: isTestMode && (!process.env.MONGO_URI || !process.env.MONGO_URI.trim())
    ? undefined
    : process.env.MONGO_URI
};

const parsed = schema.safeParse(normalizedEnv);
if (!parsed.success) {
  console.error("Invalid environment configuration:", parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
