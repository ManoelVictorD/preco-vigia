import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";

/**
 * Camada de dados (SQLite via better-sqlite3, modo WAL).
 *
 * Tabelas:
 *   products     — URL do concorrente + regras de alerta + agendamento.
 *   price_points — cada checagem (preço ou status de falha) — é o log de
 *                  checagens e a base do gráfico de histórico.
 *   alerts       — alertas disparados (append-only no sentido de que um
 *                  alerta nunca é editado depois de registrado).
 *   events       — trilha de auditoria append-only (B6 adaptado ao SQLite
 *                  local): não há código que edite ou apague eventos.
 *
 * Preços em centavos (inteiro) para evitar erro de ponto flutuante.
 */

export type CheckStatus =
  | "ok"
  | "error"
  | "blocked_robots"
  | "blocked_ssrf"
  | "fetch_error"
  | "no_price";

export const CHECK_STATUSES: CheckStatus[] = [
  "ok",
  "error",
  "blocked_robots",
  "blocked_ssrf",
  "fetch_error",
  "no_price",
];

export type AlertKind = "below_target" | "price_drop" | "price_change";

export interface ProductRow {
  id: string;
  name: string;
  url: string;
  selector: string | null;
  target_price_cents: number | null;
  drop_percent: number;
  notify_on_change: number; // 0 | 1
  check_interval_minutes: number;
  webhook_url: string | null;
  enabled: number; // 0 | 1
  created_at: number;
  updated_at: number;
  last_checked_at: number | null;
  next_check_at: number;
  last_status: string | null;
  last_price_cents: number | null;
}

export interface NewProduct {
  name: string;
  url: string;
  selector: string | null;
  targetPriceCents: number | null;
  dropPercent: number;
  notifyOnChange: boolean;
  checkIntervalMinutes: number;
  webhookUrl: string | null;
  enabled: boolean;
}

export interface ProductPatch {
  name?: string;
  url?: string;
  selector?: string | null;
  targetPriceCents?: number | null;
  dropPercent?: number;
  notifyOnChange?: boolean;
  checkIntervalMinutes?: number;
  webhookUrl?: string | null;
  enabled?: boolean;
}

export interface PricePointRow {
  id: number;
  product_id: string;
  price_cents: number | null;
  currency: string;
  status: CheckStatus;
  source: string | null;
  detail: string | null;
  checked_at: number;
}

export interface AlertRow {
  id: number;
  product_id: string;
  kind: AlertKind;
  old_price_cents: number | null;
  new_price_cents: number | null;
  message: string;
  channel: string; // webhook | wa_link | panel
  delivery_status: string; // sent | link_ready | panel_only | failed
  delivery_detail: string | null;
  created_at: number;
}

export interface EventRow {
  id: number;
  product_id: string | null;
  event: string;
  detail: string | null;
  created_at: number;
}

export interface ProductStats {
  total: number;
  enabled: number;
  withPrice: number;
  belowTarget: number;
  alertsTotal: number;
  checksLast24h: number;
  failedChecksLast24h: number;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  selector TEXT,
  target_price_cents INTEGER CHECK (target_price_cents IS NULL OR target_price_cents > 0),
  drop_percent INTEGER NOT NULL DEFAULT 5 CHECK (drop_percent BETWEEN 1 AND 100),
  notify_on_change INTEGER NOT NULL DEFAULT 0 CHECK (notify_on_change IN (0, 1)),
  check_interval_minutes INTEGER NOT NULL DEFAULT 60 CHECK (check_interval_minutes BETWEEN 5 AND 1440),
  webhook_url TEXT,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  last_checked_at INTEGER,
  next_check_at INTEGER NOT NULL,
  last_status TEXT,
  last_price_cents INTEGER
);
CREATE INDEX IF NOT EXISTS idx_products_next_check ON products(enabled, next_check_at);
CREATE INDEX IF NOT EXISTS idx_products_url ON products(url);

CREATE TABLE IF NOT EXISTS price_points (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id TEXT NOT NULL,
  price_cents INTEGER,
  currency TEXT NOT NULL DEFAULT 'BRL',
  status TEXT NOT NULL DEFAULT 'ok'
    CHECK (status IN ('ok','error','blocked_robots','blocked_ssrf','fetch_error','no_price')),
  source TEXT,
  detail TEXT,
  checked_at INTEGER NOT NULL,
  FOREIGN KEY (product_id) REFERENCES products(id)
);
CREATE INDEX IF NOT EXISTS idx_points_product ON price_points(product_id, checked_at DESC);

CREATE TABLE IF NOT EXISTS alerts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('below_target','price_drop','price_change')),
  old_price_cents INTEGER,
  new_price_cents INTEGER,
  message TEXT NOT NULL,
  channel TEXT NOT NULL,
  delivery_status TEXT NOT NULL,
  delivery_detail TEXT,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (product_id) REFERENCES products(id)
);
CREATE INDEX IF NOT EXISTS idx_alerts_product ON alerts(product_id, created_at DESC);

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id TEXT,
  event TEXT NOT NULL,
  detail TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_product ON events(product_id, created_at DESC);
`;

export class PrecoDb {
  private db: Database.Database;

  constructor(path: string) {
    this.db = new Database(path);
    this.db.pragma("journal_mode = WAL");
    this.db.pragma("foreign_keys = ON");
    this.db.exec(SCHEMA);
  }

  close(): void {
    this.db.close();
  }

  /* ------------------------------ produtos ------------------------------ */

  insertProduct(input: NewProduct, now: number): ProductRow {
    const id = randomUUID();
    const stmt = this.db.prepare(
      `INSERT INTO products
        (id, name, url, selector, target_price_cents, drop_percent,
         notify_on_change, check_interval_minutes, webhook_url, enabled,
         created_at, updated_at, next_check_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    stmt.run(
      id,
      input.name,
      input.url,
      input.selector,
      input.targetPriceCents,
      input.dropPercent,
      input.notifyOnChange ? 1 : 0,
      input.checkIntervalMinutes,
      input.webhookUrl,
      input.enabled ? 1 : 0,
      now,
      now,
      now,
    );
    const row = this.getProduct(id);
    if (row === null) throw new Error("falha ao inserir produto");
    return row;
  }

  getProduct(id: string): ProductRow | null {
    const row = this.db.prepare("SELECT * FROM products WHERE id = ?").get(id);
    return (row as ProductRow | undefined) ?? null;
  }

  listProducts(limit: number, offset: number): { products: ProductRow[]; total: number } {
    const total = (
      this.db.prepare("SELECT COUNT(*) AS n FROM products").get() as { n: number }
    ).n;
    const rows = this.db
      .prepare("SELECT * FROM products ORDER BY created_at DESC LIMIT ? OFFSET ?")
      .all(limit, offset) as ProductRow[];
    return { products: rows, total };
  }

  countProducts(): number {
    return (this.db.prepare("SELECT COUNT(*) AS n FROM products").get() as { n: number }).n;
  }

  updateProduct(id: string, patch: ProductPatch, now: number): ProductRow | null {
    const sets: string[] = ["updated_at = ?"];
    const values: unknown[] = [now];
    const push = (column: string, value: unknown): void => {
      sets.push(`${column} = ?`);
      values.push(value);
    };
    if (patch.name !== undefined) push("name", patch.name);
    if (patch.url !== undefined) push("url", patch.url);
    if (patch.selector !== undefined) push("selector", patch.selector);
    if (patch.targetPriceCents !== undefined) push("target_price_cents", patch.targetPriceCents);
    if (patch.dropPercent !== undefined) push("drop_percent", patch.dropPercent);
    if (patch.notifyOnChange !== undefined)
      push("notify_on_change", patch.notifyOnChange ? 1 : 0);
    if (patch.checkIntervalMinutes !== undefined)
      push("check_interval_minutes", patch.checkIntervalMinutes);
    if (patch.webhookUrl !== undefined) push("webhook_url", patch.webhookUrl);
    if (patch.enabled !== undefined) push("enabled", patch.enabled ? 1 : 0);
    this.db
      .prepare(`UPDATE products SET ${sets.join(", ")} WHERE id = ?`)
      .run(...values, id);
    return this.getProduct(id);
  }

  deleteProduct(id: string): boolean {
    const tx = this.db.transaction(() => {
      this.db.prepare("DELETE FROM alerts WHERE product_id = ?").run(id);
      this.db.prepare("DELETE FROM price_points WHERE product_id = ?").run(id);
      this.db.prepare("DELETE FROM events WHERE product_id = ?").run(id);
      const info = this.db.prepare("DELETE FROM products WHERE id = ?").run(id);
      return info.changes > 0;
    });
    return tx();
  }

  /** Produtos habilitados cuja próxima checagem já venceu. */
  listDueProducts(now: number, limit: number): ProductRow[] {
    return this.db
      .prepare(
        "SELECT * FROM products WHERE enabled = 1 AND next_check_at <= ? ORDER BY next_check_at ASC LIMIT ?",
      )
      .all(now, limit) as ProductRow[];
  }

  markChecked(
    id: string,
    now: number,
    nextCheckAt: number,
    status: CheckStatus,
    priceCents: number | null,
  ): void {
    this.db
      .prepare(
        `UPDATE products SET last_checked_at = ?, next_check_at = ?,
         last_status = ?, last_price_cents = ?, updated_at = ? WHERE id = ?`,
      )
      .run(now, nextCheckAt, status, priceCents, now, id);
  }

  /* --------------------------- pontos de preço --------------------------- */

  insertPricePoint(input: {
    productId: string;
    priceCents: number | null;
    status: CheckStatus;
    source: string | null;
    detail: string | null;
    checkedAt: number;
  }): PricePointRow {
    const info = this.db
      .prepare(
        `INSERT INTO price_points
           (product_id, price_cents, currency, status, source, detail, checked_at)
         VALUES (?, ?, 'BRL', ?, ?, ?, ?)`,
      )
      .run(
        input.productId,
        input.priceCents,
        input.status,
        input.source,
        input.detail,
        input.checkedAt,
      );
    const row = this.db
      .prepare("SELECT * FROM price_points WHERE id = ?")
      .get(info.lastInsertRowid) as PricePointRow;
    return row;
  }

  listPricePoints(
    productId: string,
    limit: number,
    offset = 0,
  ): { points: PricePointRow[]; total: number } {
    const total = (
      this.db
        .prepare("SELECT COUNT(*) AS n FROM price_points WHERE product_id = ?")
        .get(productId) as { n: number }
    ).n;
    const points = this.db
      .prepare(
        "SELECT * FROM price_points WHERE product_id = ? ORDER BY checked_at DESC, id DESC LIMIT ? OFFSET ?",
      )
      .all(productId, limit, offset) as PricePointRow[];
    return { points, total };
  }

  /** Último ponto com preço válido (para comparar com a nova checagem). */
  lastPricedPoint(productId: string): PricePointRow | null {
    const row = this.db
      .prepare(
        `SELECT * FROM price_points
         WHERE product_id = ? AND status = 'ok' AND price_cents IS NOT NULL
         ORDER BY checked_at DESC, id DESC LIMIT 1`,
      )
      .get(productId);
    return (row as PricePointRow | undefined) ?? null;
  }

  listRecentChecks(limit: number): PricePointRow[] {
    return this.db
      .prepare("SELECT * FROM price_points ORDER BY checked_at DESC, id DESC LIMIT ?")
      .all(limit) as PricePointRow[];
  }

  countPricePoints(productId: string | null, status?: CheckStatus): number {
    if (productId === null && status === undefined) {
      return (this.db.prepare("SELECT COUNT(*) AS n FROM price_points").get() as { n: number }).n;
    }
    if (productId === null) {
      return (
        this.db.prepare("SELECT COUNT(*) AS n FROM price_points WHERE status = ?").get(status) as {
          n: number;
        }
      ).n;
    }
    if (status === undefined) {
      return (
        this.db
          .prepare("SELECT COUNT(*) AS n FROM price_points WHERE product_id = ?")
          .get(productId) as { n: number }
      ).n;
    }
    return (
      this.db
        .prepare("SELECT COUNT(*) AS n FROM price_points WHERE product_id = ? AND status = ?")
        .get(productId, status) as { n: number }
    ).n;
  }

  /** Pontos de preço filtrados por produto e status (paginação correta). */
  listPricePointsFiltered(
    productId: string | null,
    status: CheckStatus | undefined,
    limit: number,
    offset = 0,
  ): { points: PricePointRow[]; total: number } {
    const total = this.countPricePoints(productId, status);
    let points: PricePointRow[];
    if (productId === null && status === undefined) {
      points = this.db
        .prepare("SELECT * FROM price_points ORDER BY checked_at DESC, id DESC LIMIT ? OFFSET ?")
        .all(limit, offset) as PricePointRow[];
    } else if (productId === null) {
      points = this.db
        .prepare(
          "SELECT * FROM price_points WHERE status = ? ORDER BY checked_at DESC, id DESC LIMIT ? OFFSET ?",
        )
        .all(status, limit, offset) as PricePointRow[];
    } else if (status === undefined) {
      points = this.db
        .prepare(
          "SELECT * FROM price_points WHERE product_id = ? ORDER BY checked_at DESC, id DESC LIMIT ? OFFSET ?",
        )
        .all(productId, limit, offset) as PricePointRow[];
    } else {
      points = this.db
        .prepare(
          "SELECT * FROM price_points WHERE product_id = ? AND status = ? ORDER BY checked_at DESC, id DESC LIMIT ? OFFSET ?",
        )
        .all(productId, status, limit, offset) as PricePointRow[];
    }
    return { points, total };
  }

  /* ------------------------------- alertas ------------------------------- */

  insertAlert(input: {
    productId: string;
    kind: AlertKind;
    oldPriceCents: number | null;
    newPriceCents: number | null;
    message: string;
    channel: string;
    deliveryStatus: string;
    deliveryDetail: string | null;
    createdAt: number;
  }): AlertRow {
    const info = this.db
      .prepare(
        `INSERT INTO alerts
           (product_id, kind, old_price_cents, new_price_cents, message,
            channel, delivery_status, delivery_detail, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.productId,
        input.kind,
        input.oldPriceCents,
        input.newPriceCents,
        input.message,
        input.channel,
        input.deliveryStatus,
        input.deliveryDetail,
        input.createdAt,
      );
    return this.db.prepare("SELECT * FROM alerts WHERE id = ?").get(
      info.lastInsertRowid,
    ) as AlertRow;
  }

  listAlerts(
    productId: string | null,
    limit: number,
    offset = 0,
  ): { alerts: AlertRow[]; total: number } {
    if (productId === null) {
      const total = (
        this.db.prepare("SELECT COUNT(*) AS n FROM alerts").get() as { n: number }
      ).n;
      const alerts = this.db
        .prepare("SELECT * FROM alerts ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?")
        .all(limit, offset) as AlertRow[];
      return { alerts, total };
    }
    const total = (
      this.db
        .prepare("SELECT COUNT(*) AS n FROM alerts WHERE product_id = ?")
        .get(productId) as { n: number }
    ).n;
    const alerts = this.db
      .prepare(
        "SELECT * FROM alerts WHERE product_id = ? ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?",
      )
      .all(productId, limit, offset) as AlertRow[];
    return { alerts, total };
  }

  /* ------------------------------- eventos ------------------------------- */

  insertEvent(productId: string | null, event: string, detail: string | null, now: number): void {
    this.db
      .prepare("INSERT INTO events (product_id, event, detail, created_at) VALUES (?, ?, ?, ?)")
      .run(productId, event, detail, now);
  }

  listEvents(productId: string | null, limit: number): EventRow[] {
    if (productId === null) {
      return this.db
        .prepare("SELECT * FROM events ORDER BY created_at DESC, id DESC LIMIT ?")
        .all(limit) as EventRow[];
    }
    return this.db
      .prepare(
        "SELECT * FROM events WHERE product_id = ? ORDER BY created_at DESC, id DESC LIMIT ?",
      )
      .all(productId, limit) as EventRow[];
  }

  /* ------------------------------ estatísticas ---------------------------- */

  stats(): ProductStats {
    const now = Date.now();
    const dayAgo = now - 24 * 60 * 60 * 1000;
    const q = (sql: string, ...params: unknown[]): number =>
      (this.db.prepare(sql).get(...params) as { n: number }).n;
    return {
      total: q("SELECT COUNT(*) AS n FROM products"),
      enabled: q("SELECT COUNT(*) AS n FROM products WHERE enabled = 1"),
      withPrice: q("SELECT COUNT(*) AS n FROM products WHERE last_price_cents IS NOT NULL"),
      belowTarget: q(
        "SELECT COUNT(*) AS n FROM products WHERE target_price_cents IS NOT NULL AND last_price_cents IS NOT NULL AND last_price_cents <= target_price_cents",
      ),
      alertsTotal: q("SELECT COUNT(*) AS n FROM alerts"),
      checksLast24h: q("SELECT COUNT(*) AS n FROM price_points WHERE checked_at >= ?", dayAgo),
      failedChecksLast24h: q(
        "SELECT COUNT(*) AS n FROM price_points WHERE checked_at >= ? AND status != 'ok'",
        dayAgo,
      ),
    };
  }
}
