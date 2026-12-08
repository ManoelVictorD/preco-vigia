import { z } from "zod";
import { CHECK_STATUSES } from "./db.js";

/** Limites de entrada (A9 + A20): nada sem teto. */
export const MAX_NAME_LENGTH = 120;
export const MAX_URL_LENGTH = 2048;
export const MAX_SELECTOR_LENGTH = 256;
export const MAX_WEBHOOK_URL_LENGTH = 2048;

const urlSchema = z
  .string()
  .min(1, "url é obrigatória")
  .max(MAX_URL_LENGTH, "url excede o tamanho máximo")
  .refine(
    (value) => {
      try {
        const url = new URL(value);
        return url.protocol === "http:" || url.protocol === "https:";
      } catch {
        return false;
      }
    },
    "url deve ser HTTP ou HTTPS válida",
  );

const webhookUrlSchema = z
  .string()
  .max(MAX_WEBHOOK_URL_LENGTH, "webhook_url excede o tamanho máximo")
  .refine(
    (value) => {
      try {
        const url = new URL(value);
        return url.protocol === "https:";
      } catch {
        return false;
      }
    },
    "webhook_url deve ser https:// válida",
  );

export const createProductSchema = z
  .object({
    name: z
      .string()
      .min(1, "name é obrigatório")
      .max(MAX_NAME_LENGTH, "name excede o tamanho máximo"),
    url: urlSchema,
    selector: z
      .string()
      .min(1)
      .max(MAX_SELECTOR_LENGTH, "selector excede o tamanho máximo")
      .optional()
      .nullable(),
    target_price_cents: z
      .number()
      .int("target_price_cents deve ser inteiro (centavos)")
      .min(1, "target_price_cents deve ser maior que zero")
      .max(100_000_000_00, "target_price_cents excede o teto")
      .optional()
      .nullable(),
    drop_percent: z
      .number()
      .int()
      .min(1, "drop_percent mínimo é 1")
      .max(100, "drop_percent máximo é 100")
      .default(5),
    notify_on_change: z.boolean().default(false),
    check_interval_minutes: z
      .number()
      .int()
      .min(5, "check_interval_minutes mínimo é 5")
      .max(1440, "check_interval_minutes máximo é 1440")
      .default(60),
    webhook_url: webhookUrlSchema.optional().nullable(),
    enabled: z.boolean().default(true),
  })
  .strict();

export const updateProductSchema = z
  .object({
    name: z.string().min(1).max(MAX_NAME_LENGTH).optional(),
    url: urlSchema.optional(),
    selector: z.string().min(1).max(MAX_SELECTOR_LENGTH).optional().nullable(),
    target_price_cents: z
      .number()
      .int()
      .min(1)
      .max(100_000_000_00)
      .optional()
      .nullable(),
    drop_percent: z.number().int().min(1).max(100).optional(),
    notify_on_change: z.boolean().optional(),
    check_interval_minutes: z.number().int().min(5).max(1440).optional(),
    webhook_url: webhookUrlSchema.optional().nullable(),
    enabled: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, "nenhum campo para atualizar");

export const productIdParamSchema = z.object({
  id: z.string().uuid("id deve ser um UUID válido"),
});

export const listProductsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
});

export const listHistoryQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(500).default(100),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
});

export const listAlertsQuerySchema = z.object({
  product_id: z.string().uuid("product_id deve ser um UUID válido").optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
});

export const listChecksQuerySchema = z.object({
  product_id: z.string().uuid("product_id deve ser um UUID válido").optional(),
  status: z.enum(CHECK_STATUSES).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
});

export type CreateProductInput = z.infer<typeof createProductSchema>;
export type UpdateProductInput = z.infer<typeof updateProductSchema>;
