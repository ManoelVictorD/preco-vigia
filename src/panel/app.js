/* preco-vigia — painel (vanilla JS, sem dependência externa).
   Toda saída de dado da API usa textContent/createElement — nunca HTML interpretado
   com dado externo (XSS). */
(function () {
  "use strict";

  // Chave SÓ em memória (nunca em sessionStorage/localStorage — CodeQL
  // js/clear-text-storage-of-sensitive-data): ao recarregar a página a
  // chave precisa ser digitada de novo. É o preço da segurança no painel.
  var apiKey = "";
  var selectedProductId = null;
  var productsCache = [];

  var $ = function (id) { return document.getElementById(id); };

  function el(tag, text, className) {
    var node = document.createElement(tag);
    if (text !== undefined && text !== null) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function fmtDate(iso) {
    if (!iso) return "—";
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "—";
    return d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  }

  function parseBrlInput(raw) {
    if (!raw) return null;
    var cleaned = raw.trim().replace(/[^\d.,]/g, "");
    if (!cleaned) return null;
    if (cleaned.indexOf(",") !== -1) cleaned = cleaned.replace(/\./g, "").replace(",", ".");
    var value = Number(cleaned);
    if (!isFinite(value) || value <= 0) return null;
    return Math.round(value * 100);
  }

  async function api(path, options) {
    var opts = options || {};
    opts.headers = Object.assign({ "x-api-key": apiKey }, opts.headers || {});
    var res = await fetch(path, opts);
    var data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    if (!res.ok) {
      var msg = (data && data.error && data.error.message) || ("HTTP " + res.status);
      var err = new Error(msg);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  function setLive(connected) {
    $("live-indicator").classList.toggle("on", connected);
    $("live-text").textContent = connected ? "conectado" : "desconectado";
  }

  /* ------------------------------ estatísticas ------------------------------ */
  async function loadStats() {
    var s = await api("/v1/stats");
    $("stat-total").textContent = s.total;
    $("stat-enabled").textContent = s.enabled;
    $("stat-below").textContent = s.below_target;
    $("stat-alerts").textContent = s.alerts_total;
    $("stat-checks").textContent = s.checks_last_24h;
    $("stat-failed").textContent = s.failed_checks_last_24h;
  }

  /* ------------------------------ produtos ------------------------------ */
  function statusBadge(p) {
    if (!p.enabled) return el("span", "pausado", "badge badge-paused");
    if (p.last_status === "ok") {
      if (p.target_price_cents !== null && p.last_price_cents !== null && p.last_price_cents <= p.target_price_cents) {
        return el("span", "abaixo do limite", "badge badge-below");
      }
      return el("span", "vigilando", "badge badge-ok");
    }
    if (p.last_status === "blocked_robots") return el("span", "robots.txt", "badge badge-warn");
    if (p.last_status === "blocked_ssrf") return el("span", "bloqueado", "badge badge-err");
    if (p.last_status) return el("span", "falha", "badge badge-err");
    return el("span", "nunca checado", "badge badge-paused");
  }

  async function loadProducts() {
    var data = await api("/v1/products?limit=100");
    productsCache = data.products;
    var body = $("products-body");
    body.replaceChildren();
    if (productsCache.length === 0) {
      var tr = el("tr");
      tr.appendChild(el("td", "Nenhum produto vigiado ainda — cadastre o primeiro acima.", "empty")).colSpan = 8;
      body.appendChild(tr);
      return;
    }
    productsCache.forEach(function (p) {
      var tr = el("tr");
      if (p.id === selectedProductId) tr.className = "selected";
      tr.addEventListener("click", function (ev) {
        if (ev.target.closest("button")) return;
        selectProduct(p.id);
      });

      var nameTd = el("td");
      nameTd.appendChild(el("div", p.name, "cell-name"));
      var url = el("a", p.url, "cell-url");
      url.href = p.url; url.target = "_blank"; url.rel = "noopener noreferrer";
      nameTd.appendChild(url);
      tr.appendChild(nameTd);

      tr.appendChild(el("td", p.last_price || "—", "price-now"));

      // Preço anterior + variação: buscados do histórico mais recente.
      var prevTd = el("td", "—");
      var varTd = el("td", "—");
      prevTd.dataset.productId = p.id;
      varTd.dataset.productId = p.id;
      tr.appendChild(prevTd);
      tr.appendChild(varTd);

      tr.appendChild(el("td", p.target_price || "—"));
      var statusTd = el("td");
      statusTd.appendChild(statusBadge(p));
      tr.appendChild(statusTd);
      tr.appendChild(el("td", fmtDate(p.last_checked_at)));

      var actions = el("td");
      var actionsWrap = el("div", null, "row-actions");
      var checkBtn = el("button", "Checar agora", "btn-small");
      checkBtn.type = "button";
      checkBtn.addEventListener("click", async function () {
        checkBtn.disabled = true;
        try {
          await api("/v1/products/" + p.id + "/check", { method: "POST" });
          await refreshAll();
        } catch (e) {
          alert("Falha ao checar: " + e.message);
        } finally {
          checkBtn.disabled = false;
        }
      });
      var toggleBtn = el("button", p.enabled ? "Pausar" : "Retomar", "btn-small");
      toggleBtn.type = "button";
      toggleBtn.addEventListener("click", async function () {
        try {
          await api("/v1/products/" + p.id, {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ enabled: !p.enabled }),
          });
          await refreshAll();
        } catch (e) {
          alert("Falha ao atualizar: " + e.message);
        }
      });
      var delBtn = el("button", "Excluir", "btn-small danger");
      delBtn.type = "button";
      delBtn.addEventListener("click", async function () {
        if (!window.confirm("Excluir \"" + p.name + "\" e todo o histórico dele?")) return;
        try {
          await api("/v1/products/" + p.id, { method: "DELETE" });
          if (selectedProductId === p.id) { selectedProductId = null; $("detail-section").hidden = true; }
          await refreshAll();
        } catch (e) {
          alert("Falha ao excluir: " + e.message);
        }
      });
      actionsWrap.appendChild(checkBtn);
      actionsWrap.appendChild(toggleBtn);
      actionsWrap.appendChild(delBtn);
      actions.appendChild(actionsWrap);
      tr.appendChild(actions);
      body.appendChild(tr);

      // Preço anterior e variação (assíncrono, por produto).
      api("/v1/products/" + p.id + "/history?limit=2").then(function (h) {
        var ok = h.points.filter(function (pt) { return pt.status === "ok" && pt.price_cents !== null; });
        if (ok.length < 2) return;
        var prev = ok[1];
        var curr = ok[0];
        var prevCell = body.querySelector('td[data-product-id="' + p.id + '"]');
        if (prevCell) prevCell.textContent = prev.price;
        var varCell = body.querySelectorAll('td[data-product-id="' + p.id + '"]')[1];
        if (varCell) {
          var diff = ((curr.price_cents - prev.price_cents) / prev.price_cents) * 100;
          var sign = diff > 0 ? "+" : "";
          varCell.textContent = sign + diff.toFixed(1).replace(".", ",") + "%";
          varCell.className = diff < 0 ? "price-down" : diff > 0 ? "price-up" : "price-flat";
        }
      }).catch(function () { /* histórico indisponível: mantém "—" */ });
    });
  }

  /* ------------------------------ detalhe ------------------------------ */
  function drawChart(points) {
    var canvas = $("chart");
    var ctx = canvas.getContext("2d");
    var W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    var priced = points.filter(function (p) { return p.status === "ok" && p.price_cents !== null; })
      .slice().reverse();
    if (priced.length < 2) {
      $("chart-empty").hidden = false;
      return;
    }
    $("chart-empty").hidden = true;
    var values = priced.map(function (p) { return p.price_cents; });
    var min = Math.min.apply(null, values);
    var max = Math.max.apply(null, values);
    var pad = Math.max((max - min) * 0.15, 100);
    min -= pad; max += pad;
    var left = 90, right = 20, top = 16, bottom = 34;
    var plotW = W - left - right, plotH = H - top - bottom;
    function x(i) { return left + (plotW * i) / (priced.length - 1); }
    function y(v) { return top + plotH * (1 - (v - min) / (max - min)); }

    ctx.strokeStyle = "#e4e4e7"; ctx.lineWidth = 1;
    ctx.fillStyle = "#71717a"; ctx.font = "12px sans-serif"; ctx.textAlign = "right";
    for (var g = 0; g <= 4; g++) {
      var gv = min + ((max - min) * g) / 4;
      var gy = y(gv);
      ctx.beginPath(); ctx.moveTo(left, gy); ctx.lineTo(W - right, gy); ctx.stroke();
      ctx.fillText("R$ " + (gv / 100).toFixed(2).replace(".", ","), left - 8, gy + 4);
    }
    ctx.textAlign = "center";
    priced.forEach(function (p, i) {
      if (i % Math.ceil(priced.length / 8) === 0) {
        var d = new Date(p.checked_at);
        ctx.fillText(d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }), x(i), H - 10);
      }
    });

    ctx.beginPath();
    priced.forEach(function (p, i) {
      if (i === 0) ctx.moveTo(x(i), y(p.price_cents)); else ctx.lineTo(x(i), y(p.price_cents));
    });
    ctx.strokeStyle = "#f43f5e"; ctx.lineWidth = 3; ctx.stroke();
    ctx.lineTo(x(priced.length - 1), top + plotH); ctx.lineTo(x(0), top + plotH); ctx.closePath();
    ctx.fillStyle = "rgba(244,63,94,0.08)"; ctx.fill();

    priced.forEach(function (p, i) {
      ctx.beginPath(); ctx.arc(x(i), y(p.price_cents), 4, 0, Math.PI * 2);
      ctx.fillStyle = "#881337"; ctx.fill();
      ctx.strokeStyle = "#fff"; ctx.lineWidth = 2; ctx.stroke();
    });
  }

  async function selectProduct(id) {
    selectedProductId = id;
    var p = productsCache.find(function (x) { return x.id === id; });
    if (!p) return;
    $("detail-section").hidden = false;
    $("detail-title").textContent = "HISTÓRICO — " + p.name.toUpperCase();
    $("detail-sub").textContent = p.url;
    document.querySelectorAll("#products-body tr").forEach(function (tr) {
      tr.classList.toggle("selected", tr.querySelector("td") && tr.textContent.indexOf(p.name) === 0);
    });

    var rules = $("detail-rules");
    rules.replaceChildren();
    rules.appendChild(el("dt", "Preço limite"));
    rules.appendChild(el("dd", p.target_price || "não definido"));
    rules.appendChild(el("dt", "Queda mínima"));
    rules.appendChild(el("dd", p.drop_percent + "%"));
    rules.appendChild(el("dt", "Mudança qualquer"));
    rules.appendChild(el("dd", p.notify_on_change ? "sim" : "não"));
    rules.appendChild(el("dt", "Intervalo"));
    rules.appendChild(el("dd", "a cada " + p.check_interval_minutes + " min"));
    rules.appendChild(el("dt", "Seletor CSS"));
    rules.appendChild(el("dd", p.selector || "automático (JSON-LD → meta → R$)"));
    rules.appendChild(el("dt", "Webhook"));
    rules.appendChild(el("dd", p.webhook_url || "nenhum (alerta no painel / link wa.me)"));

    try {
      var h = await api("/v1/products/" + id + "/history?limit=100");
      drawChart(h.points);
      var checks = $("detail-checks");
      checks.replaceChildren();
      if (h.points.length === 0) checks.appendChild(el("li", "Nenhuma checagem ainda.", "empty"));
      h.points.slice(0, 8).forEach(function (pt) {
        var li = el("li");
        var strong = el("strong", (pt.price || "sem preço") + " ");
        li.appendChild(strong);
        li.appendChild(document.createTextNode("— " + pt.status + (pt.source ? " (" + pt.source + ")" : "") + " — "));
        li.appendChild(el("span", fmtDate(pt.checked_at), "muted"));
        if (pt.detail) li.appendChild(document.createTextNode(" — " + pt.detail));
        checks.appendChild(li);
      });
    } catch (e) {
      $("chart-empty").hidden = false;
      $("chart-empty").textContent = "Não foi possível carregar o histórico: " + e.message;
    }
  }

  /* ------------------------------ alertas e log ------------------------------ */
  var KIND_LABELS = { below_target: "Abaixo do limite", price_drop: "Queda de preço", price_change: "Mudança de preço" };

  async function loadAlerts() {
    var data = await api("/v1/alerts?limit=20");
    var list = $("alerts-list");
    list.replaceChildren();
    if (data.alerts.length === 0) {
      list.appendChild(el("li", "Nenhum alerta ainda.", "empty"));
      return;
    }
    data.alerts.forEach(function (a) {
      var li = el("li");
      li.appendChild(el("div", KIND_LABELS[a.kind] || a.kind, "alert-kind"));
      li.appendChild(el("div", a.message, "alert-msg"));
      var meta = el("div", null, "alert-meta");
      meta.appendChild(document.createTextNode(
        fmtDate(a.created_at) + " · canal: " + a.channel + " · entrega: " + a.delivery_status
      ));
      if (a.channel === "wa_link" && a.delivery_detail) {
        meta.appendChild(document.createTextNode(" · "));
        var link = el("a", "Abrir no WhatsApp", null);
        link.href = a.delivery_detail; link.target = "_blank"; link.rel = "noopener noreferrer";
        meta.appendChild(link);
      }
      li.appendChild(meta);
      list.appendChild(li);
    });
  }

  async function loadChecks() {
    var data = await api("/v1/checks?limit=20");
    var list = $("checks-list");
    list.replaceChildren();
    if (data.checks.length === 0) {
      list.appendChild(el("li", "Nenhuma checagem registrada.", "empty"));
      return;
    }
    data.checks.forEach(function (c) {
      var li = el("li");
      var product = productsCache.find(function (p) { return p.id === c.product_id; });
      li.appendChild(el("strong", (product ? product.name : c.product_id) + " "));
      li.appendChild(document.createTextNode("— " + (c.price || "sem preço") + " — " + c.status + " — "));
      li.appendChild(el("span", fmtDate(c.checked_at), "muted"));
      if (c.detail) li.appendChild(document.createTextNode(" — " + c.detail));
      list.appendChild(li);
    });
  }

  /* ------------------------------ fluxo ------------------------------ */
  async function refreshAll() {
    await loadStats();
    await loadProducts();
    await loadAlerts();
    await loadChecks();
    if (selectedProductId) await selectProduct(selectedProductId);
  }

  async function connect() {
    if (!apiKey) { setLive(false); return; }
    try {
      await api("/v1/health");
      setLive(true);
      await refreshAll();
    } catch (e) {
      setLive(false);
      alert("Não foi possível conectar: " + e.message);
    }
  }

  // Submit do form da chave (clique em Conectar ou Enter no campo):
  // preventDefault = sem reload; a chave continua só em memória.
  $("key-form").addEventListener("submit", function (ev) {
    ev.preventDefault();
    apiKey = $("api-key").value.trim();
    connect();
  });

  $("add-form").addEventListener("submit", async function (ev) {
    ev.preventDefault();
    var errBox = $("form-error");
    errBox.hidden = true;
    var target = parseBrlInput($("f-target").value);
    if ($("f-target").value.trim() !== "" && target === null) {
      errBox.textContent = "Preço limite inválido — use o formato 199,90.";
      errBox.hidden = false;
      return;
    }
    var payload = {
      name: $("f-name").value.trim(),
      url: $("f-url").value.trim(),
      selector: $("f-selector").value.trim() || null,
      target_price_cents: target,
      drop_percent: Number($("f-drop").value) || 5,
      notify_on_change: $("f-notify").checked,
      check_interval_minutes: Number($("f-interval").value) || 60,
      webhook_url: $("f-webhook").value.trim() || null,
      enabled: true,
    };
    try {
      await api("/v1/products", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      ev.target.reset();
      $("f-drop").value = "5";
      $("f-interval").value = "60";
      await refreshAll();
    } catch (e) {
      errBox.textContent = "Falha ao cadastrar: " + e.message;
      errBox.hidden = false;
    }
  });

  if (apiKey) {
    $("api-key").value = apiKey;
    connect();
  }
  document.getElementById("carregando-inicial")?.remove();
  setInterval(function () {
    if (apiKey) refreshAll().catch(function () { setLive(false); });
  }, 30000);
})();
