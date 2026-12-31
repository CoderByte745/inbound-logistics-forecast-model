const $ = (s) => document.querySelector(s);
const N = (x) => (x == null || Number.isNaN(x) ? "–" : Math.round(x).toLocaleString("en-US"));
const pct = (x) => (x == null ? "–" : `${(x * 100).toFixed(1)}%`);
const state = { view: "dash", q: "", page: 0, item: null };
const API_BASE =
  location.protocol === "file:" || (location.port && location.port !== "8000")
    ? "http://127.0.0.1:8000"
    : "";

console.info("[frontend] PARKnSHOP planner starting", {
  ui: location.href,
  api: API_BASE || location.origin,
});

async function api(path, opts) {
  const res = await fetch(`${API_BASE}${path}`, opts);
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

function toast(msg) {
  const el = $("#toast");
  el.textContent = msg;
  el.classList.add("on");
  setTimeout(() => el.classList.remove("on"), 2200);
}

function show(view) {
  state.view = view;
  ["dash", "forecast", "inp", "ord", "mast", "hist"].forEach((id) => {
    $(`#v-${id}`).hidden = id !== view;
  });
  document.querySelectorAll("#nav button").forEach((b) => {
    b.toggleAttribute("aria-current", b.dataset.go === view);
    if (b.dataset.go === view) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  });
  draw();
}

function sign(text) {
  return `<em class="grey">${text}</em>`;
}

async function draw() {
  try {
    if (state.view === "dash") await drawDash();
    if (state.view === "forecast") await drawForecast();
    if (state.view === "inp") await drawInputs();
    if (state.view === "ord") await drawOrders();
    if (state.view === "mast") await drawMaster();
    if (state.view === "hist") await drawHist();
  } catch (err) {
    $("#rs").textContent = err.message.includes("Forecast not run") ? "Forecast not run" : err.message;
  }
}

async function drawDash() {
  const s = await api("/api/summary");
  const orders = await api("/api/orders");
  $("#bd").textContent = orders.filter((r) => r.status === "Due" || r.status === "Late").length;
  $("#rs").textContent = s.planning_source === "simulated" ? "Simulated data" : "Live planning inputs";
  const late = orders.filter((r) => r.status === "Late");
  const due = orders.filter((r) => r.status === "Due");
  $("#v-dash").innerHTML = `
    <div class="hr"><h2>Week 1 to-do</h2></div>
    <div class="mc">
      <div class="k-late"><span>Late</span><b>${late.length} items</b></div>
      <div class="k-due"><span>Due</span><b>${due.length} items</b></div>
      <div class="high"><span>Forecast gap weeks</span><b>${N(s.forecast_gap_weeks)}</b></div>
    </div>
    <p class="cap">Forecast-gap weeks have sales with a zero forecast. Open Forecast Analysis for the full report. ${s.planning_source === "simulated" ? sign("Simulated data") : ""}</p>
    <section class="card pad">
      <table class="dt"><thead><tr><th>Item</th><th>Supplier</th><th>Status</th><th class="r">AI cases</th><th>Signs</th><th></th></tr></thead>
      <tbody>${orders.slice(0, 40).map((r) => `<tr class="ck" data-item="${r.item}"><th>${r.item}</th><td>${r.supplier}</td><td>${r.status}</td><td class="r">${N(r.recommended_cases)}</td><td>${(r.signs || []).map(sign).join(" ")}</td><td><button class="lnk" data-item="${r.item}">Review</button></td></tr>`).join("") || `<tr><td colspan="6" class="none">No due items</td></tr>`}</tbody></table>
    </section>
    <p class="cap"><button class="lnk" data-go="forecast">Open Forecast Analysis</button></p>`;
}

async function drawForecast() {
  $("#rs").textContent = "Real forecast vs sales";
  const d = await api("/api/forecast-analysis");
  const o = d.overall || {};
  $("#v-forecast").innerHTML = `
    <h2 class="pt">Forecast Analysis</h2>
    <p class="cap">Current PARKnSHOP forecast vs AI. Reports only. Real forecast vs sales.</p>
    <div class="kpi">
      <div><span>AI WAPE</span><b>${pct(o.ai_wape)}</b></div>
      <div><span>Current WAPE</span><b>${pct(o.current_wape)}</b></div>
      <div><span>AI bias</span><b>${pct(o.ai_bias)}</b></div>
      <div><span>Current bias</span><b>${pct(o.current_bias)}</b></div>
    </div>
    <h3 class="h2b">By horizon</h3>
    <section class="card scroll"><table class="dt"><thead><tr><th>Horizon</th><th class="r">AI WAPE</th><th class="r">Current WAPE</th><th class="r">AI bias</th><th class="r">Current bias</th></tr></thead>
    <tbody>${(d.horizon || []).map((r) => `<tr><td>${r.horizon}</td><td class="r">${pct(r.ai_wape)}</td><td class="r">${pct(r.current_wape)}</td><td class="r">${pct(r.ai_bias)}</td><td class="r">${pct(r.current_bias)}</td></tr>`).join("")}</tbody></table></section>
    <h3 class="h2b">Week states</h3>
    <section class="card scroll"><table class="dt"><thead><tr><th>State</th><th class="r">Weeks</th><th class="r">Items</th><th class="r">Forecast units</th><th class="r">Sales units</th></tr></thead>
    <tbody>${(d.states || []).map((r) => `<tr><td>${r.week_state}</td><td class="r">${N(r.weeks)}</td><td class="r">${N(r.items)}</td><td class="r">${N(r.forecast_units)}</td><td class="r">${N(r.sales_units)}</td></tr>`).join("")}</tbody></table></section>
    <h3 class="h2b">Normal vs Promotion</h3>
    <section class="card scroll"><table class="dt"><thead><tr><th>Type</th><th class="r">Weeks</th><th class="r">Sales units</th></tr></thead>
    <tbody>${(d.promo || []).map((r) => `<tr><td>${r.forecast_type}</td><td class="r">${N(r.weeks)}</td><td class="r">${N(r.sales_units)}</td></tr>`).join("")}</tbody></table></section>
    <h3 class="h2b">By department</h3>
    <section class="card scroll"><table class="dt"><thead><tr><th>Department</th><th class="r">AI WAPE</th><th class="r">Current WAPE</th><th class="r">AI bias</th><th class="r">Current bias</th></tr></thead>
    <tbody>${(d.departments || []).map((r) => `<tr><td>${r.department || "–"}</td><td class="r">${pct(r.ai_wape)}</td><td class="r">${pct(r.current_wape)}</td><td class="r">${pct(r.ai_bias)}</td><td class="r">${pct(r.current_bias)}</td></tr>`).join("")}</tbody></table></section>
    <h3 class="h2b">Item-level results</h3>
    <section class="card scroll tall"><table class="dt"><thead><tr><th>Item</th><th>Supplier</th><th class="r">Sales</th><th class="r">AI WAPE</th><th class="r">Current WAPE</th><th class="r">AI bias</th><th class="r">Current bias</th></tr></thead>
    <tbody>${(d.items || []).map((r) => `<tr class="ck" data-item="${r.item}"><th>${r.item}</th><td>${r.supplier || ""}</td><td class="r">${N(r.sales_units)}</td><td class="r">${pct(r.ai_wape)}</td><td class="r">${pct(r.current_wape)}</td><td class="r">${pct(r.ai_bias)}</td><td class="r">${pct(r.current_bias)}</td></tr>`).join("")}</tbody></table></section>
    <h3 class="h2b">High-error weeks</h3>
    <section class="card scroll"><table class="dt"><thead><tr><th>Item</th><th>Week</th><th class="r">Sales</th><th class="r">AI</th><th class="r">Error</th></tr></thead>
    <tbody>${(d.high_weeks || []).map((r) => `<tr><th>${r.item}</th><td>${r.target_week}</td><td class="r">${N(r.sales_qty)}</td><td class="r">${N(r.ai_qty)}</td><td class="r">${N(r.item_error)}</td></tr>`).join("")}</tbody></table></section>`;
}

async function drawInputs() {
  const stock = await api("/api/inputs/stock");
  const arrivals = await api("/api/inputs/arrivals");
  $("#v-inp").innerHTML = `
    <h2>Weekly inputs</h2>
    <p class="cap">DC available stock only. Open PO and GIT sit on the arrival week. ${sign("Simulated data")}</p>
    <section class="card pad"><h3>DC stock</h3>
      <table class="dt"><thead><tr><th>Item</th><th class="r">DC available</th><th>Source</th></tr></thead>
      <tbody>${stock.slice(0, 50).map((r) => `<tr><th>${r.item}</th><td class="r">${N(r.dc_qty)}</td><td>${r.source === "simulated" ? sign("Simulated data") : r.source}</td></tr>`).join("")}</tbody></table>
    </section>
    <section class="card pad" style="margin-top:12px"><h3>Open PO and GIT</h3>
      <table class="dt"><thead><tr><th>Item</th><th>Week</th><th>Kind</th><th class="r">Qty</th><th>Source</th></tr></thead>
      <tbody>${arrivals.slice(0, 50).map((r) => `<tr><th>${r.item}</th><td>${r.week}</td><td>${r.kind}</td><td class="r">${N(r.qty)}</td><td>${sign("Simulated data")}</td></tr>`).join("")}</tbody></table>
    </section>`;
}

async function drawOrders() {
  const orders = await api("/api/orders");
  $("#v-ord").innerHTML = `<h2 class="pt">Orders</h2><section class="card pad"><table class="dt"><thead><tr><th>Item</th><th>Supplier</th><th>Status</th><th class="r">DC stock</th><th class="r">Safety stock</th><th class="r">Order by</th><th class="r">AI cases</th><th>Review</th></tr></thead>
    <tbody>${orders.map((r) => `<tr class="ck" data-item="${r.item}"><th>${r.item}</th><td>${r.supplier}</td><td>${r.status}${r.status === "Late" ? " " + sign("Late order") : ""}</td><td class="r">${N(r.dc_qty)}</td><td class="r">${N(r.safety_units)}</td><td class="r">${r.order_by_week}</td><td class="r">${N(r.recommended_cases)}</td><td>${r.approved ? "Completed" : "To review"}</td></tr>`).join("")}</tbody></table></section>`;
}

async function drawMaster() {
  const data = await api(`/api/items?q=${encodeURIComponent(state.q)}&limit=50&offset=${state.page * 50}`);
  const suppliers = await api("/api/suppliers");
  $("#v-mast").innerHTML = `
    <div class="hr mh"><h2 class="pt">Master Table</h2></div>
    <div class="fbar"><input id="mq" value="${state.q}" placeholder="Item or supplier code"><button id="msearch">Search</button></div>
    <section class="card scroll"><table class="dt"><thead><tr><th>Item</th><th>Supplier</th><th>COO</th><th>Case pack</th><th>Lead time</th><th>Status</th><th class="r">AI WAPE</th><th></th></tr></thead>
    <tbody>${data.rows.map((r) => `<tr><th>${r.item}</th><td>${r.supplier}</td><td>${r.coo || ""}</td><td>${r.case_pack || ""}</td><td>${r.leadtime_days || ""} days</td><td>${r.status === "delisted" ? sign("Delisted") : r.status}</td><td class="r">${pct(r.ai_wape)}</td><td><button class="lnk" data-delist="${r.item}" data-status="${r.status === "delisted" ? "active" : "delisted"}">${r.status === "delisted" ? "Relist" : "Delist"}</button></td></tr>`).join("")}</tbody></table></section>
    <p class="cap">${data.total} items. Page ${state.page + 1}. <button id="prevp">Previous</button> <button id="nextp">Next</button></p>
    <h3 class="h2b">Supplier Master</h3>
    <section class="card scroll"><table class="dt"><thead><tr><th>Supplier</th><th>Items</th><th>Review cycle</th><th>Recommended</th><th></th></tr></thead>
    <tbody>${suppliers.map((s) => `<tr><th>${s.supplier}</th><td>${s.items}</td><td>${s.review_weeks || "–"} wks</td><td>${s.recommended_weeks || "–"} wks ${s.needs_purchase_cost ? sign("Needs purchase cost") : ""}</td><td><input data-sup="${s.supplier}" type="number" min="1" step="1" value="${s.review_weeks || s.recommended_weeks || 1}" style="width:70px"> <button class="lnk" data-save-sup="${s.supplier}">Set weeks</button></td></tr>`).join("")}</tbody></table></section>`;
}

async function drawHist() {
  const pos = await api("/api/purchase-orders");
  $("#v-hist").innerHTML = `<h2 class="pt">Purchase Orders</h2><p class="cap">Local review records only. Nothing is sent to ERP.</p>
    <section class="card pad"><table class="dt"><thead><tr><th>PO</th><th>Supplier</th><th>Week</th><th>Status</th></tr></thead>
    <tbody>${pos.map((p) => `<tr><th>${p.po_id}</th><td>${p.supplier}</td><td>${p.week}</td><td>${p.status}</td></tr>`).join("") || `<tr><td colspan="4" class="none">No approved POs yet</td></tr>`}</tbody></table></section>`;
}

async function openItem(code) {
  const d = await api(`/api/items/${code}`);
  const plan = d.plan || {};
  const acc = d.accuracy || {};
  const dlg = $("#dlg");
  dlg.innerHTML = `<header><div><h2>${d.item.item}</h2><p>${d.item.supplier}, ${d.item.dept_name || ""} ${d.item.status === "delisted" ? sign("Delisted") : ""}</p></div>
    <nav><button type="button" id="shut">Close</button></nav></header>
    <div class="db">
      <p class="cap">AI WAPE ${pct(acc.ai_wape)} · current WAPE ${pct(acc.current_wape)} · AI bias ${pct(acc.ai_bias)} · current bias ${pct(acc.current_bias)}</p>
      <p>${(plan.signs || []).map(sign).join(" ")} ${d.stock?.source === "simulated" ? sign("Simulated data") : ""}</p>
      <h3>Forecast and sales by week</h3>
      <div class="scroll box"><table class="dt"><thead><tr><th>Week</th><th>Type</th><th class="r">Sales</th><th class="r">Current</th><th>State</th></tr></thead>
      <tbody>${d.history.map((r) => `<tr><th>${r.week}</th><td>${r.forecast_type}</td><td class="r">${N(r.sales_qty)}</td><td class="r">${N(r.forecast_qty)}</td><td>${r.week_state || ""}</td></tr>`).join("")}</tbody></table></div>
      <h3>AI forecast</h3>
      <div class="scroll box"><table class="dt"><thead><tr><th>Horizon</th><th class="r">AI</th><th class="r">Current</th><th class="r">Override</th><th class="r">Final</th></tr></thead>
      <tbody>${d.future.map((r) => `<tr><th>${r.horizon}</th><td class="r">${N(r.ai_qty)}</td><td class="r">${N(r.current_qty)}</td><td class="r">${r.override_qty == null ? "–" : N(r.override_qty)}</td><td class="r">${N(r.final_qty)}</td></tr>`).join("")}</tbody></table></div>
      <div class="pair">
        <section class="pn"><header><h4>Safety stock</h4><b>${N(plan.safety_units)} units</b></header>
          <p>${plan.explanation || "Forecast not run"}</p></section>
        <section class="pn"><header><h4>Review cycle</h4><b>Every ${d.supplier?.review_weeks || "–"} weeks</b></header>
          <p>${d.cycle_explanation || ""}</p><p class="src">Container planning not built</p></section>
      </div>
      <p>Recommended order: <b>${N(plan.recommended_cases)}</b> cases. Status ${plan.status || ""}.</p>
      ${plan.status === "Delisted" ? "<p>Delisted items get no new indent. Remaining stock and incoming quantities stay visible.</p>" : `
      <div class="if"><label>Order qty (cases) <input id="fq" type="number" min="0" value="${d.decision?.final_cases ?? plan.recommended_cases ?? 0}"></label>
      <label>Reason <input id="fr" value="${d.decision?.reason || ""}"></label>
      <button class="pri" id="ok">Approve</button></div>`}
    </div>`;
  dlg.showModal();
  $("#shut").onclick = () => dlg.close();
  if ($("#ok")) {
    $("#ok").onclick = async () => {
      await api(`/api/items/${code}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ final_cases: Number($("#fq").value), reason: $("#fr").value, approved: true }),
      });
      toast(`${code} approved`);
      dlg.close();
      draw();
    };
  }
}

document.addEventListener("click", async (e) => {
  const go = e.target.closest("[data-go]");
  if (go) show(go.dataset.go);
  const item = e.target.closest("[data-item]");
  if (item) openItem(item.dataset.item);
  const delist = e.target.closest("[data-delist]");
  if (delist) {
    await api(`/api/items/${delist.dataset.delist}/status`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: delist.dataset.status }),
    });
    drawMaster();
  }
  const save = e.target.closest("[data-save-sup]");
  if (save) {
    const input = document.querySelector(`[data-sup="${save.dataset.saveSup}"]`);
    await api(`/api/suppliers/${save.dataset.saveSup}/review`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ review_weeks: Number(input.value) }),
    });
    toast("Review weeks saved");
    drawMaster();
  }
  if (e.target.id === "msearch") {
    state.q = $("#mq").value;
    state.page = 0;
    drawMaster();
  }
  if (e.target.id === "prevp") {
    state.page = Math.max(0, state.page - 1);
    drawMaster();
  }
  if (e.target.id === "nextp") {
    state.page += 1;
    drawMaster();
  }
});

$("#run").onclick = async () => {
  $("#rs").textContent = "Running plan…";
  await api("/api/bootstrap", { method: "POST" });
  toast("Plan updated");
  draw();
};

show("dash");
