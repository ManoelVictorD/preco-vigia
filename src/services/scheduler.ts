import type { AppConfig } from "../config.js";
import type { PrecoDb } from "../db.js";
import type { Checker } from "./checker.js";

/**
 * Agendador — varre os produtos com checagem vencida e roda o checador.
 *
 * - Uma passada a cada `schedulerTickMs` (padrão 15 s).
 * - Até `checkConcurrency` produtos por passada.
 * - Erro num produto nunca derruba a passada nem o agendador (A10/A22).
 * - O intervalo entre checagens de um mesmo produto é o
 *   `check_interval_minutes` dele; o atraso mínimo por host é aplicado
 *   dentro do checador.
 */

export interface SchedulerOptions {
  db: PrecoDb;
  config: AppConfig;
  checker: Checker;
  manual?: boolean;
}

function log(level: "info" | "warn" | "error", msg: string, fields: Record<string, unknown> = {}): void {
  const line = JSON.stringify({ ts: new Date().toISOString(), level, msg, ...fields });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.info(line);
}

export class Scheduler {
  private db: PrecoDb;
  private config: AppConfig;
  private checker: Checker;
  private timer: NodeJS.Timeout | null = null;
  private stopped = false;
  private running = 0;
  private inFlight = new Set<string>();

  constructor(options: SchedulerOptions) {
    this.db = options.db;
    this.config = options.config;
    this.checker = options.checker;
    if (!options.manual) this.startLoop();
  }

  startLoop(): void {
    if (this.timer !== null) return;
    this.stopped = false;
    const tick = () => {
      if (this.stopped) return;
      void this.runDueChecks().catch((error: unknown) => {
        log("error", "erro no ciclo do agendador", {
          error: error instanceof Error ? error.message : "erro desconhecido",
        });
      });
      this.timer = setTimeout(tick, this.config.schedulerTickMs);
    };
    this.timer = setTimeout(tick, this.config.schedulerTickMs);
  }

  stop(): void {
    this.stopped = true;
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  /** Uma passada: checa os produtos vencidos (até a concorrência). */
  async runDueChecks(now = Date.now()): Promise<number> {
    const due = this.db.listDueProducts(now, this.config.checkConcurrency * 4);
    let processed = 0;
    const executions: Promise<void>[] = [];
    for (const product of due) {
      if (this.running >= this.config.checkConcurrency) break;
      if (this.inFlight.has(product.id)) continue; // sem duplicar checagem/alerta
      this.inFlight.add(product.id);
      this.running += 1;
      processed += 1;
      executions.push(
        (async () => {
          try {
            await this.checker.checkProduct(product, now);
          } catch (error: unknown) {
            log("error", "checagem falhou sem registro", {
              productId: product.id,
              error: error instanceof Error ? error.message : "erro desconhecido",
            });
          } finally {
            this.running -= 1;
            this.inFlight.delete(product.id);
          }
        })(),
      );
    }
    await Promise.all(executions);
    return processed;
  }
}
