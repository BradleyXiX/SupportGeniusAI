import { z } from "zod";
import dotenv from "dotenv";

dotenv.config();

const bareModelRegex = /^[a-zA-Z0-9_.-]+$/;

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_MODE: z.enum(["support", "demo"]).default("support"),
  LLM_PROVIDER: z.enum(["auto", "openai", "gemini", "ollama"]).default("auto"),
  RETRIEVAL_MODE: z.enum(["vector", "keyword"]).default("vector"),
  PORT: z.coerce.number().positive().default(3000),
  OPENAI_API_KEY: z.string().optional().default(""),
  GEMINI_API_KEY: z.string().optional().default(""),
  GEMINI_MODEL: z.string().optional().default("").transform((s) => (s ? s.trim() : "")),
  OLLAMA_URL: z.string().url().default("http://localhost:11434"),
  OLLAMA_EMBED_MODEL: z.string().optional().default("nomic-embed-text:latest"),
  OLLAMA_CHAT_MODEL: z.string().optional().default("qwen2.5-coder:7b"),
  CLIENT_WEBHOOK_URL: z.string().url().optional().or(z.literal("")).default(""),
  CORS_ALLOWED_ORIGINS: z
    .string()
    .default("http://localhost:3000,http://127.0.0.1:3000")
    .transform((val) => val.split(",").map((s) => s.trim())),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().positive().default(60000),
  RATE_LIMIT_MAX_REQUESTS: z.coerce.number().positive().default(10),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(10).default(1),
  SESSION_SECRET: z.string().min(32, "SESSION_SECRET must be at least 32 characters long"),
  PUBLIC_ORIGIN: z.string().url("PUBLIC_ORIGIN must be a valid URL").transform((val) => {
    try {
      return new URL(val).origin;
    } catch {
      return val;
    }
  })
}).superRefine((data, ctx) => {
  if (data.NODE_ENV === "production" && !data.PUBLIC_ORIGIN.startsWith("https://")) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "PUBLIC_ORIGIN must use HTTPS in production",
      path: ["PUBLIC_ORIGIN"]
    });
  }

  // Reject URL/path/query/whitespace characters in GEMINI_MODEL if specified
  if (data.GEMINI_MODEL && !bareModelRegex.test(data.GEMINI_MODEL)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "GEMINI_MODEL must be a trimmed bare model ID without URL, path, or query characters",
      path: ["GEMINI_MODEL"]
    });
  }

  // In support mode, check provider credentials and model requirements
  if (data.APP_MODE === "support") {
    const provider = data.LLM_PROVIDER;

    if (provider === "gemini") {
      if (!data.GEMINI_API_KEY || data.GEMINI_API_KEY.trim().length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "GEMINI_API_KEY is required when LLM_PROVIDER is gemini in support mode",
          path: ["GEMINI_API_KEY"]
        });
      }
      if (!data.GEMINI_MODEL || data.GEMINI_MODEL.trim().length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "GEMINI_MODEL is required when LLM_PROVIDER is gemini in support mode",
          path: ["GEMINI_MODEL"]
        });
      }
    } else if (provider === "openai") {
      if (!data.OPENAI_API_KEY || data.OPENAI_API_KEY.trim().length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "OPENAI_API_KEY is required when LLM_PROVIDER is openai in support mode",
          path: ["OPENAI_API_KEY"]
        });
      }
    } else if (provider === "auto") {
      const hasOpenAI = Boolean(data.OPENAI_API_KEY && data.OPENAI_API_KEY.trim().length > 0);
      const hasGemini = Boolean(data.GEMINI_API_KEY && data.GEMINI_API_KEY.trim().length > 0);
      if (!hasOpenAI && hasGemini) {
        if (!data.GEMINI_MODEL || data.GEMINI_MODEL.trim().length === 0) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: "GEMINI_MODEL is required when auto provider resolves to Gemini in support mode",
            path: ["GEMINI_MODEL"]
          });
        }
      }
    }
  }
});

export function parseEnv(rawEnv = process.env) {
  const parsed = envSchema.safeParse(rawEnv);
  if (!parsed.success) {
    console.error("❌ FATAL: Application environment variable validation failed:");
    console.error(JSON.stringify(parsed.error.format(), null, 2));
    if (rawEnv.NODE_ENV === "production") {
      process.exit(1);
    }
    throw new Error("Invalid environment configuration");
  }
  return parsed.data;
}

export const env = parseEnv(process.env);
