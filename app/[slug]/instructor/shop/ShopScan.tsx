"use client";

import { useRef, useState } from "react";
import BarcodeScanner from "@/app/components/BarcodeScanner";

type Variant = { id: string; label: string; stockQuantity: number };
type Product = { id: string; name: string; priceCents: number; stockQuantity: number | null; variants: Variant[] };
type CartLine = { key: string; productId: string; variantId: string | null; name: string; label: string | null; priceCents: number; qty: number; stock: number | null };

const dollars = (c: number) => `$${(c / 100).toFixed(2)}`;
const box = { background: "#FFF", border: "1px solid var(--border)", borderRadius: 12, padding: 14, marginBottom: 14 } as const;
const input = { width: "100%", padding: "10px 12px", border: "1px solid var(--border)", borderRadius: 8, fontSize: 15, marginBottom: 8, boxSizing: "border-box" } as const;
const btn = (bg: string, fg = "#FFF") => ({ background: bg, color: fg, border: "none", borderRadius: 8, padding: "10px 14px", fontSize: 13, fontWeight: 700 } as const);

export default function ShopScan({ apiBase, products, onChanged }: { apiBase: string; products: Product[]; onChanged: () => void }) {
  const [mode, setMode] = useState<"sell" | "stock">("sell");
  const [camera, setCamera] = useState(false);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [unknown, setUnknown] = useState<string | null>(null);
  const [pickProduct, setPickProduct] = useState("");
  const [pickVariant, setPickVariant] = useState("");
  const [perScan, setPerScan] = useState("1");
  const [busy, setBusy] = useState(false);
  const [how, setHow] = useState<"new" | "link">("new");
  const [newName, setNewName] = useState("");
  const [newPrice, setNewPrice] = useState("");
  const [newCat, setNewCat] = useState("");
  const [newStock, setNewStock] = useState("");
  const typed = useRef<HTMLInputElement>(null);
  const modeRef = useRef(mode); modeRef.current = mode;
  const perRef = useRef(perScan); perRef.current = perScan;

  const total = cart.reduce((s, l) => s + l.priceCents * l.qty, 0);

  async function handleCode(raw: string) {
    const code = raw.trim();
    if (!code) return;
    setNote(null);
    const res = await fetch(`${apiBase}/shop/barcode?code=${encodeURIComponent(code)}`).then((r) => r.json()).catch(() => null);
    if (!res) { setNote({ ok: false, text: "Couldn't look that up. Check your connection." }); return; }
    if (!res.found) { setUnknown(code); setPickProduct(""); setPickVariant(""); setNewName(""); setNewPrice(""); setNewCat(""); setNewStock(""); return; }
    setUnknown(null);
    const label = res.label ? ` (${res.label})` : "";

    if (modeRef.current === "stock") {
      const delta = Math.trunc(Number(perRef.current)) || 1;
      const r = await fetch(`${apiBase}/shop/stock`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId: res.productId, variantId: res.variantId, delta }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setNote({ ok: false, text: d.error || "Couldn't update stock" }); return; }
      setNote({ ok: true, text: `${delta > 0 ? "+" : ""}${delta} ${res.name}${label}. Now ${d.stock} in stock.` });
      onChanged();
      return;
    }
    const key = `${res.productId}:${res.variantId || ""}`;
    setCart((c) => {
      const ex = c.find((l) => l.key === key);
      if (ex) return c.map((l) => (l.key === key ? { ...l, qty: l.qty + 1 } : l));
      return [...c, { key, productId: res.productId, variantId: res.variantId, name: res.name, label: res.label, priceCents: res.priceCents, qty: 1, stock: res.stock }];
    });
    setNote({ ok: true, text: `Added ${res.name}${label}` });
  }

  async function link() {
    if (!unknown || !pickProduct) return;
    setBusy(true);
    const r = await fetch(`${apiBase}/shop/barcode`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: unknown, productId: pickProduct, variantId: pickVariant || null }),
    });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setNote({ ok: false, text: d.error || "Couldn't link it" }); return; }
    const code = unknown;
    setUnknown(null);
    onChanged();
    await handleCode(code);
  }

  async function addNew() {
    if (!unknown) return;
    setBusy(true);
    const r = await fetch(`${apiBase}/shop/barcode`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: unknown, newProduct: { name: newName, price: newPrice, category: newCat, stock: newStock } }),
    });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setNote({ ok: false, text: d.error || "Couldn't add the product" }); return; }
    const code = unknown;
    setUnknown(null);
    onChanged();
    if (modeRef.current === "sell") await handleCode(code);
    else setNote({ ok: true, text: `Added ${newName.trim()}${d.stock !== null && d.stock !== undefined ? ` with ${d.stock} in stock` : ""}.` });
  }

  async function sell(method: "cash" | "card" | "venmo" | "free") {
    if (cart.length === 0) return;
    setBusy(true);
    const r = await fetch(`${apiBase}/shop/counter-sale`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ paymentMethod: method, items: cart.map((l) => ({ productId: l.productId, variantId: l.variantId, quantity: l.qty })) }),
    });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setNote({ ok: false, text: d.error || "Couldn't record the sale" }); return; }
    setNote({ ok: true, text: `Sale recorded: ${dollars(d.totalCents)} (${method === "card" ? "card in person" : method}).` });
    setCart([]);
    onChanged();
  }

  const chosen = products.find((p) => p.id === pickProduct);

  return (
    <div>
      <div style={{ display: "flex", gap: 6, marginBottom: 12 }}>
        {([["sell", "Counter sale"], ["stock", "Receive stock"]] as const).map(([m, label]) => (
          <button key={m} onClick={() => { setMode(m); setNote(null); }} style={{ ...btn(mode === m ? "var(--fairway)" : "#EFEBDD", mode === m ? "var(--chalk)" : "#4A5147") }}>{label}</button>
        ))}
      </div>

      <div style={box}>
        <form onSubmit={(e) => { e.preventDefault(); const v = typed.current?.value || ""; if (typed.current) typed.current.value = ""; handleCode(v); typed.current?.focus(); }}>
          <input ref={typed} autoFocus placeholder="Scan with a handheld scanner, or type the number" inputMode="numeric" style={input} />
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <button type="submit" style={btn("var(--fairway)", "var(--chalk)")}>Look up</button>
            <button type="button" onClick={() => setCamera((c) => !c)} style={btn("#EFEBDD", "#1B3A2F")}>{camera ? "Turn camera off" : "Scan with camera"}</button>
            {mode === "stock" && (
              <label style={{ fontSize: 13, color: "#4A5147", display: "flex", alignItems: "center", gap: 6 }}>
                Add per scan
                <input value={perScan} onChange={(e) => setPerScan(e.target.value)} inputMode="numeric" style={{ ...input, width: 64, marginBottom: 0, padding: "6px 8px" }} />
              </label>
            )}
          </div>
        </form>
        {camera && <div style={{ marginTop: 12 }}><BarcodeScanner onScan={handleCode} /></div>}
      </div>

      {note && (
        <div role="status" style={{ background: note.ok ? "#E3F4E8" : "#FBEAE6", color: note.ok ? "#1E6B3A" : "#8A2E1E", borderRadius: 10, padding: "10px 12px", fontSize: 14, fontWeight: 600, marginBottom: 14 }}>{note.text}</div>
      )}

      {unknown && (
        <div style={{ ...box, borderColor: "#C9A24B" }}>
          <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 4 }}>New barcode: {unknown}</div>
          <div style={{ fontSize: 13, color: "#4A5147", marginBottom: 10 }}>This code isn&apos;t in your shop yet. Add it as a new product, or link it to one you already have. You only do this once per item.</div>
          <div style={{ display: "flex", gap: 6, marginBottom: 10 }}>
            {([["new", "Add new product"], ["link", "Link to existing"]] as const).map(([h, label]) => (
              <button key={h} onClick={() => setHow(h)} style={btn(how === h ? "var(--fairway)" : "#EFEBDD", how === h ? "var(--chalk)" : "#4A5147")}>{label}</button>
            ))}
          </div>
          {how === "new" ? (
            <>
              <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Product name" style={input} />
              <input value={newPrice} onChange={(e) => setNewPrice(e.target.value)} placeholder="Price (e.g. 29.99)" inputMode="decimal" style={input} />
              <input value={newCat} onChange={(e) => setNewCat(e.target.value)} placeholder="Category (optional) — e.g. Balls, Apparel" style={input} />
              <input value={newStock} onChange={(e) => setNewStock(e.target.value)} placeholder="How many do you have? (blank = don't count stock)" inputMode="numeric" style={input} />
              <div style={{ display: "flex", gap: 8 }}>
                <button disabled={busy || !newName.trim() || !newPrice} onClick={addNew} style={btn("var(--fairway)", "var(--chalk)")}>Add product</button>
                <button onClick={() => setUnknown(null)} style={btn("#EFEBDD", "#4A5147")}>Cancel</button>
              </div>
            </>
          ) : (
            <>
              <select value={pickProduct} onChange={(e) => { setPickProduct(e.target.value); setPickVariant(""); }} style={input}>
                <option value="">Choose a product…</option>
                {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              {chosen && chosen.variants.length > 0 && (
                <select value={pickVariant} onChange={(e) => setPickVariant(e.target.value)} style={input}>
                  <option value="">Choose the option…</option>
                  {chosen.variants.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
                </select>
              )}
              <div style={{ display: "flex", gap: 8 }}>
                <button disabled={busy || !pickProduct || (!!chosen && chosen.variants.length > 0 && !pickVariant)} onClick={link} style={btn("var(--fairway)", "var(--chalk)")}>Link this barcode</button>
                <button onClick={() => setUnknown(null)} style={btn("#EFEBDD", "#4A5147")}>Cancel</button>
              </div>
            </>
          )}
        </div>
      )}

      {mode === "sell" && (
        <div style={box}>
          <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 8 }}>Sale</div>
          {cart.length === 0 ? (
            <div style={{ fontSize: 13, color: "var(--faint)" }}>Scan an item to start a sale.</div>
          ) : (
            <>
              {cart.map((l) => (
                <div key={l.key} style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 0", borderBottom: "1px solid var(--border)" }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 600 }}>{l.name}{l.label ? ` (${l.label})` : ""}</div>
                    <div style={{ fontSize: 12, color: l.stock !== null && l.qty > l.stock ? "#B23A3A" : "var(--faint)" }}>
                      {dollars(l.priceCents)} each{l.stock !== null ? ` · ${l.stock} in stock` : ""}
                    </div>
                  </div>
                  <button onClick={() => setCart((c) => c.flatMap((x) => (x.key === l.key ? (x.qty > 1 ? [{ ...x, qty: x.qty - 1 }] : []) : [x])))} style={btn("#EFEBDD", "#1B3A2F")}>−</button>
                  <b style={{ minWidth: 20, textAlign: "center" }}>{l.qty}</b>
                  <button onClick={() => setCart((c) => c.map((x) => (x.key === l.key ? { ...x, qty: x.qty + 1 } : x)))} style={btn("#EFEBDD", "#1B3A2F")}>+</button>
                  <div style={{ width: 70, textAlign: "right", fontWeight: 700 }}>{dollars(l.priceCents * l.qty)}</div>
                </div>
              ))}
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 18, fontWeight: 800, padding: "12px 0" }}>
                <span>Total</span><span>{dollars(total)}</span>
              </div>
              <div style={{ fontSize: 12, color: "var(--faint)", marginBottom: 8 }}>This records the sale. It does not charge a card. Take payment, then tap how they paid:</div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button disabled={busy} onClick={() => sell("cash")} style={btn("var(--fairway)", "var(--chalk)")}>Cash</button>
                <button disabled={busy} onClick={() => sell("card")} style={btn("var(--fairway)", "var(--chalk)")}>Card in person</button>
                <button disabled={busy} onClick={() => sell("venmo")} style={btn("var(--fairway)", "var(--chalk)")}>Venmo</button>
                <button disabled={busy} onClick={() => sell("free")} style={btn("#EFEBDD", "#4A5147")}>Free</button>
                <button disabled={busy} onClick={() => setCart([])} style={btn("#FBEAE6", "#8A2E1E")}>Clear</button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
