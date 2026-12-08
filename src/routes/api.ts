import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import type { AppConfig } from "../config.js";
import type { AlertRow, CheckStatus, PrecoDb, PricePointRow, ProductRow } from "../db.js";
import { ApiError } from "../errors.js";
import {
  createProductSchema,
  listAlertsQuerySchema,
  listChecksQuerySchema,
  listHistoryQuerySchema,
  listProductsQuerySchema,
  productIdParamSchema,
  updateProductSchema,
} from "../schemas.js";
import type { Checker } from "../services/checker.js";
import { formatBrl } from "../price.js";

export interface ApiContext {
  config: AppConfig;
  db: PrecoDb;
  checker: Checker;
}

const productResponseSchema = z.object({
  id: z.string(),
  name: z.string(),
  url: z.string(),
  selector: z.string().nullable(),
  target_price_cents: z.number().nullable(),
  target_price: z.string().nullable(),
  drop_percent: z.number(),
  notify_on_change: z.boolean(),
  check_interval_minutes: z.number(),
  webhook_url: z.string().nullable(),
  enabled: z.boolean(),
  created_at: z.string(),
  updated_at: z.string(),
  last_checked_at: z.string().nullable(),
  next_check_at: z.string(),
  last_status: z.string().nullable(),
  last_price_cents: z.number().nullable(),
  last_price: z.string().nullable(),
});

type PublicProduct = z.infer<typeof productResponseSchema>;

function publicProduct(p: ProductRow): PublicProduct {
  return {
    id: p.id,
    name: p.name,
    url: p.url,
    selector: p.selector,
    target_price_cents: p.target_price_cents,
    target_price: p.target_price_cents === null ? null : formatBrl(p.target_price_cents),
    drop_percent: p.drop_percent,
    notify_on_change: p.notify_on_change === 1,
    check_interval_minutes: p.check_interval_minutes,
    webhook_url: p.webhook_url,
    enabled: p.enabled === 1,
    created_at: new Date(p.created_at).toISOString(),
    updated_at: new Date(p.updated_at).toISOString(),
    last_checked_at: p.last_checked_at === null ? null : new Date(p.last_checked_at).toISOString(),
    next_check_at: new Date(p.next_check_at).toISOString(),
    last_status: p.last_status,
    last_price_cents: p.last_price_cents,
    last_price: p.last_price_cents === null ? null : formatBrl(p.last_price_cents),
  };
}

function publicPoint(point: PricePointRow): Record<string, unknown> {
  return {
    id: point.id,
    product_id: point.product_id,
    price_cents: point.price_cents,
    price: point.price_cents === null ? null : formatBrl(point.price_cents),
    currency: point.currency,
    status: point.status,
    source: point.source,
    detail: point.detail,
    checked_at: new Date(point.checked_at).toISOString(),
  };
}

function publicAlert(alert: AlertRow): Record<string, unknown> {
  return {
    id: alert.id,
    product_id: alert.product_id,
    kind: alert.kind,
    old_price_cents: alert.old_price_cents,
    new_price_cents: alert.new_price_cents,
    old_price: alert.old_price_cents === null ? null : formatBrl(alert.old_price_cents),
    new_price: alert.new_price_cents === null ? null : formatBrl(alert.new_price_cents),
    message: alert.message,
    channel: alert.channel,
    delivery_status: alert.delivery_status,
    delivery_detail: alert.delivery_detail,
    created_at: new Date(alert.created_at).toISOString(),
  };
}

export async function apiRoutes(app: FastifyInstance, ctx: ApiContext): Promise<void> {
  const { db, checker } = ctx;

  // ---- saúde (sem autenticação) -------------------------------------------
  app.withTypeProvider<ZodTypeProvider>().get(
    "/v1/health",
    {
      schema: {
        response: {
          200: z.object({
            status: z.literal("ok"),
            version: z.string(),
            uptime_seconds: z.number(),
            products: z.object({ total: z.number() }),
          }),
        },
      },
    },
    async () => ({
      status: "ok" as const,
      version: "1.0.0",
      uptime_seconds: Math.round(process.uptime()),
      products: { total: db.countProducts() },
    }),
  );

  // ---- estatísticas ---------------------------------------------------------
  app.withTypeProvider<ZodTypeProvider>().get(
    "/v1/stats",
    {
      schema: {
        response: {
          200: z.object({
            total: z.number(),
            enabled: z.number(),
            with_price: z.number(),
            below_target: z.number(),
            alerts_total: z.number(),
            checks_last_24h: z.number(),
            failed_checks_last_24h: z.number(),
          }),
        },
      },
    },
    async () => {
      const s = db.stats();
      return {
        total: s.total,
        enabled: s.enabled,
        with_price: s.withPrice,
        below_target: s.belowTarget,
        alerts_total: s.alertsTotal,
        checks_last_24h: s.checksLast24h,
        failed_checks_last_24h: s.failedChecksLast24h,
      };
    },
  );

  // ---- criar produto ---------------------------------------------------------
  app.withTypeProvider<ZodTypeProvider>().post(
    "/v1/products",
    {
      schema: {
        body: createProductSchema,
        response: { 201: z.object({ product: productResponseSchema }) },
      },
    },
    async (request, reply) => {
      const body = request.body;
      const now = Date.now();
      const product = db.insertProduct(
        {
          name: body.name,
          url: body.url,
          selector: body.selector ?? null,
          targetPriceCents: body.target_price_cents ?? null,
          dropPercent: body.drop_percent,
          notifyOnChange: body.notify_on_change,
          checkIntervalMinutes: body.check_interval_minutes,
          webhookUrl: body.webhook_url ?? null,
          enabled: body.enabled,
        },
        now,
      );
      db.insertEvent(product.id, "product_created", body.url, now);
      reply.code(201);
      return { product: publicProduct(product) };
    },
  );

  // ---- listar produtos -------------------------------------------------------
  app.withTypeProvider<ZodTypeProvider>().get(
    "/v1/products",
    {
      schema: {
        querystring: listProductsQuerySchema,
        response: {
          200: z.object({
            products: z.array(productResponseSchema),
            total: z.number(),
            limit: z.number(),
            offset: z.number(),
          }),
        },
      },
    },
    async (request) => {
      const { products, total } = db.listProducts(request.query.limit, request.query.offset);
      return {
        products: products.map(publicProduct),
        total,
        limit: request.query.limit,
        offset: request.query.offset,
      };
    },
  );

  // ---- buscar produto --------------------------------------------------------
  app.withTypeProvider<ZodTypeProvider>().get(
    "/v1/products/:id",
    {
      schema: {
        params: productIdParamSchema,
        response: { 200: z.object({ product: productResponseSchema }) },
      },
    },
    async (request) => {
      const product = db.getProduct(request.params.id);
      if (product === null) throw ApiError.notFound("Produto não encontrado");
      return { product: publicProduct(product) };
    },
  );

  // ---- atualizar produto -----------------------------------------------------
  app.withTypeProvider<ZodTypeProvider>().patch(
    "/v1/products/:id",
    {
      schema: {
        params: productIdParamSchema,
        body: updateProductSchema,
        response: { 200: z.object({ product: productResponseSchema }) },
      },
    },
    async (request) => {
      const existing = db.getProduct(request.params.id);
      if (existing === null) throw ApiError.notFound("Produto não encontrado");
      const body = request.body;
      const updated = db.updateProduct(
        request.params.id,
        {
          name: body.name,
          url: body.url,
          selector: body.selector,
          targetPriceCents: body.target_price_cents,
          dropPercent: body.drop_percent,
          notifyOnChange: body.notify_on_change,
          checkIntervalMinutes: body.check_interval_minutes,
          webhookUrl: body.webhook_url,
          enabled: body.enabled,
        },
        Date.now(),
      );
      if (updated === null) throw ApiError.notFound("Produto não encontrado");
      return { product: publicProduct(updated) };
    },
  );

  // ---- excluir produto -------------------------------------------------------
  app.withTypeProvider<ZodTypeProvider>().delete(
    "/v1/products/:id",
    {
      schema: {
        params: productIdParamSchema,
        response: { 200: z.object({ deleted: z.literal(true) }) },
      },
    },
    async (request) => {
      const deleted = db.deleteProduct(request.params.id);
      if (!deleted) throw ApiError.notFound("Produto não encontrado");
      return { deleted: true as const };
    },
  );

  // ---- checar agora (manual) --------------------------------------------------
  app.withTypeProvider<ZodTypeProvider>().post(
    "/v1/products/:id/check",
    {
      schema: {
        params: productIdParamSchema,
        response: {
          200: z.object({
            product_id: z.string(),
            status: z.enum([
              "ok",
              "error",
              "blocked_robots",
              "blocked_ssrf",
              "fetch_error",
              "no_price",
            ] as [CheckStatus, ...CheckStatus[]]),
            price_cents: z.number().nullable(),
            source: z.string().nullable(),
            detail: z.string(),
            alerts: z.array(z.record(z.string(), z.unknown())),
          }),
        },
      },
    },
    async (request) => {
      const product = db.getProduct(request.params.id);
      if (product === null) throw ApiError.notFound("Produto não encontrado");
      if (product.enabled !== 1) throw ApiError.badRequest("Produto está pausado");
      const result = await checker.checkProduct(product);
      return {
        product_id: result.productId,
        status: result.status,
        price_cents: result.priceCents,
        source: result.source,
        detail: result.detail,
        alerts: result.alerts.map(publicAlert),
      };
    },
  );

  // ---- histórico de preços ----------------------------------------------------
  app.withTypeProvider<ZodTypeProvider>().get(
    "/v1/products/:id/history",
    {
      schema: {
        params: productIdParamSchema,
        querystring: listHistoryQuerySchema,
        response: {
          200: z.object({
            points: z.array(z.record(z.string(), z.unknown())),
            total: z.number(),
            limit: z.number(),
            offset: z.number(),
          }),
        },
      },
    },
    async (request) => {
      const product = db.getProduct(request.params.id);
      if (product === null) throw ApiError.notFound("Produto não encontrado");
      const { points, total } = db.listPricePoints(
        request.params.id,
        request.query.limit,
        request.query.offset,
      );
      return {
        points: points.map(publicPoint),
        total,
        limit: request.query.limit,
        offset: request.query.offset,
      };
    },
  );

  // ---- alertas ------------------------------------------------------------------
  app.withTypeProvider<ZodTypeProvider>().get(
    "/v1/alerts",
    {
      schema: {
        querystring: listAlertsQuerySchema,
        response: {
          200: z.object({
            alerts: z.array(z.record(z.string(), z.unknown())),
            total: z.number(),
            limit: z.number(),
            offset: z.number(),
          }),
        },
      },
    },
    async (request) => {
      const { alerts, total } = db.listAlerts(
        request.query.product_id ?? null,
        request.query.limit,
        request.query.offset,
      );
      return {
        alerts: alerts.map(publicAlert),
        total,
        limit: request.query.limit,
        offset: request.query.offset,
      };
    },
  );

  // ---- log de checagens ---------------------------------------------------------
  app.withTypeProvider<ZodTypeProvider>().get(
    "/v1/checks",
    {
      schema: {
        querystring: listChecksQuerySchema,
        response: {
          200: z.object({
            checks: z.array(z.record(z.string(), z.unknown())),
            total: z.number(),
            limit: z.number(),
            offset: z.number(),
          }),
        },
      },
    },
    async (request) => {
      const { points, total } = db.listPricePointsFiltered(
        request.query.product_id ?? null,
        request.query.status,
        request.query.limit,
        request.query.offset,
      );
      return {
        checks: points.map(publicPoint),
        total,
        limit: request.query.limit,
        offset: request.query.offset,
      };
    },
  );
}
