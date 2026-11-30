"use strict";
/* Outlook: plain-language summary of the next day and the week ahead, written from the forecast data */
const Outlook = {
  render() {
    const el = $("#cOutlook"), om = S.d.om, h = om && om.hourly;
    if ((!h && !nwsPeriods()) || !S.days || !S.days.length) { el.hidden = true; return; }
    el.hidden = false;
    let day = "", week = "";
    try { day = this.dayText(h); } catch (e) { console.error(e); }
    try { week = this.weekText(); } catch (e) { console.error(e); }
    el.innerHTML = `<div class="olcol"><div class="label">The day ahead</div><p>${day}</p></div><div class="olcol"><div class="label">The week ahead</div><p>${week}</p></div>`;
  },
  idxFor(h, key, h1, h2, from) { const out = []; for (let i = from; i < h.time.length; i++) { const d = new Date(h.time[i] * 1000); if (dateKey(d) === key && localHour(d) >= h1 && localHour(d) <= h2) out.push(i); } return out; },
  stats(h, idx) {
    if (!idx.length) return null;
    const v = k => idx.map(i => h[k][i]).filter(x => x != null);
    const pops = idx.map(i => [h.precipitation_probability[i] || 0, i]).sort((a, b) => b[0] - a[0]);
    const gusts = idx.map(i => [h.wind_gusts_10m[i] || 0, i]).sort((a, b) => b[0] - a[0]);
    return { hi: Math.max(...v("temperature_2m")), lo: Math.min(...v("temperature_2m")), pop: pops[0][0], popAt: new Date(h.time[pops[0][1]] * 1000), gust: gusts[0][0], gustAt: new Date(h.time[gusts[0][1]] * 1000),
      cloud: v("cloud_cover").reduce((a, b) => a + b, 0) / Math.max(1, v("cloud_cover").length), uv: Math.max(0, ...v("uv_index")) };
  },
  // sky for daytime hours, with the coastal gray-morning case
  sky(h, key, from) {
    const mid = this.stats(h, this.idxFor(h, key, 11, 16, from));
    const morn = this.idxFor(h, key, 6, 10, from).filter(i => h.cloud_cover_low && (h.cloud_cover_low[i] ?? 0) >= 55);
    const base = !mid ? "" : mid.cloud < 20 ? "sunny" : mid.cloud < 45 ? "mostly sunny" : mid.cloud < 75 ? "partly cloudy" : "mostly cloudy";
    if (morn.length >= 2 && mid && mid.cloud < 60) {
      const clear = this.idxFor(h, key, 8, 14, from).find(i => (h.cloud_cover_low[i] ?? 0) < 40);
      return clear != null ? `gray in the morning, then ${base === "sunny" || base === "mostly sunny" ? "sunny" : base} by ${hourLbl(new Date(h.time[clear] * 1000))}` : `gray in the morning, then ${base}`;
    }
    return base;
  },
  rainWind(s, when) {
    const parts = [];
    if (s.pop >= 60) parts.push(`Rain is likely, mostly around ${hourLbl(s.popAt)}`);
    else if (s.pop >= 30) parts.push(`There's a ${Math.round(s.pop)}% chance of showers around ${hourLbl(s.popAt)}`);
    if (s.gust >= 35) parts.push(`${parts.length ? "and it gets" : "It gets"} windy, with gusts to ${W(s.gust)}`);
    else if (s.gust >= 25) parts.push(`${parts.length ? "and it's" : "It's"} breezy ${localHour(s.gustAt) >= 12 ? "in the afternoon" : "in the morning"}, gusting to ${W(s.gust)}`);
    if (!parts.length) return s.gust < 15 ? `Dry, with light wind ${when}.` : `Dry ${when}.`;
    return parts.join(" ") + ".";
  },
  // NWS periods set sky, temps, wind and chances; NWS hourly sets the timing inside each period; the NWS grid sets amounts
  dayText(h) {
    const P = nwsPeriods();
    if (!P) return h ? this.dayTextModel(h) : "";
    const out = [], al = alertsList();
    if (al.length) { const a = al[0].properties, until = a.ends || a.expires; out.push(`There's a ${esc(a.event)} in effect${until ? ` until ${fmt(new Date(until), { weekday: "short", hour: "numeric", minute: "2-digit" })}` : ""}.`); }
    const i = new Date(P[0].endTime) - Date.now() < 90 * 60e3 ? 1 : 0; // skip a period that's nearly over, like "This Afternoon" at 5pm
    const a = P[i], b = P[i + 1];
    out.push(this.periodText(a, h));
    if (b) out.push(this.periodText(b, h));
    const dayP = a.isDaytime ? a : b;
    if (h && dayP) { const ti = this.stats(h, this.idxFor(h, dateKey(new Date(dayP.startTime)), 9, 16, omIndexNow(h.time))); if (ti && ti.uv >= 7) out.push(`UV gets up to ${Math.round(ti.uv)} midday.`); }
    const aq = S.d.aq && S.d.aq.current && S.d.aq.current.us_aqi;
    if (aq > 100) out.push(`Air quality is ${aqiCat(aq)[1].toLowerCase()} right now (AQI ${Math.round(aq)}).`);
    return out.join(" ");
  },
  periodText(p, h) {
    const t0 = Math.max(Date.now(), new Date(p.startTime).getTime()), t1 = new Date(p.endTime).getTime();
    const today = dateKey(new Date(p.startTime)) === dateKey(new Date());
    const word = p.isDaytime ? (today ? "today" : "tomorrow") : /overnight/i.test(p.name) ? "overnight" : "tonight";
    const hrs = nwsHours(t0, t1), wx = this.wxPhrase(p, hrs, word, today, h);
    const df = p.detailedForecast || "", tail = [];
    if (/thunder/i.test(df + p.shortForecast) && !/thunder/i.test(wx)) tail.push(/thunderstorms (are )?likely/i.test(df) ? "thunderstorms likely" : "a chance of thunderstorms");
    tail.push(p.isDaytime ? `a high near ${Td(p.temperature)}` : `a low around ${Td(p.temperature)}`);
    let s = `${cap(wx)}, with ${list(tail)}.`;
    const wet = hrs.length ? hrs.some(x => hrLvl(x) > 0) : WET.test(p.shortForecast) && popOf(p) >= 30;
    const amt = wet ? this.amount(p, t0, t1) : "", wnd = windTxt(p);
    if (amt || wnd) s += " " + cap(amt && wnd ? `${amt}, with ${wnd}` : amt || wnd) + ".";
    return s;
  },
  // "a chance of light rain this afternoon, becoming steadier around 4pm"
  wxPhrase(p, hrs, word, today, h) {
    const lv = hrs.map(hrLvl);
    if (!hrs.length || lv.every(v => v === 0)) {
      let sky = nwsSky(p.shortForecast);
      if (/fog|low cloud/i.test(p.shortForecast) && h && h.cloud_cover_low && p.isDaytime) {
        const clear = this.idxFor(h, dateKey(new Date(p.startTime)), 8, 14, omIndexNow(h.time)).find(i => (h.cloud_cover_low[i] ?? 0) < 40);
        if (clear != null) return `${sky} ${word}, clearing around ${hourLbl(new Date(h.time[clear] * 1000))}`;
      }
      return `${sky} ${word}`;
    }
    // runs of hours at the same level, with one-hour blips folded into the run before
    let segs = [];
    hrs.forEach((x, i) => { const l = lv[i], last = segs[segs.length - 1]; if (last && last.l === l) { last.e = i; if (popOf(x) > popOf(last.x)) last.x = x; } else segs.push({ l, s: i, e: i, x }); });
    for (let k = 1; k < segs.length;) {
      const g = segs[k], pv = segs[k - 1];
      if (g.e === g.s || pv.l === g.l) { pv.e = g.e; if (pv.l === g.l && popOf(g.x) > popOf(pv.x)) pv.x = g.x; segs.splice(k, 1); if (k < segs.length && segs[k].l === pv.l) { pv.e = segs[k].e; segs.splice(k, 1); } }
      else k++;
    }
    if (segs.length > 1 && segs[0].e === segs[0].s) { segs[1].s = 0; segs.shift(); }
    segs = segs.slice(0, 3);
    const sky = skyOf(p);
    const desc = g => {
      const n = precipNoun(g.x.shortForecast), pop = popOf(g.x);
      if (g.l === 0) return sky || "dry";
      if (g.l === 1) return pop >= 60 ? `${n.full} likely` : `a chance of ${n.full}`;
      if (g.l === 2) return n.full;
      return `heavy ${n.base}`;
    };
    const when = g => {
      const a = hrs[g.s].t.getTime(), b = hrs[g.e].t.getTime() + 3600e3, mid = localHour(new Date((a + b) / 2));
      if (!p.isDaytime) return mid >= 17 ? "this evening" : "overnight";
      const part = mid < 12 ? "morning" : mid < 17 ? "afternoon" : "evening";
      return today ? `this ${part}` : `tomorrow ${part}`;
    };
    const trans = (a, b) => {
      const t = hourLbl(hrs[b.s].t);
      if (b.l === 0) return `ending around ${t}`;
      if (b.l > a.l) {
        if (a.l === 0) return `then ${desc(b)} after ${t}`;
        if (b.l === 3) return precipNoun(a.x.shortForecast).base === precipNoun(b.x.shortForecast).base ? `turning heavy after ${t}` : `then ${desc(b)} after ${t}`;
        return `becoming steadier around ${t}`;
      }
      return b.l === 1 ? `tapering to ${desc(b)} after ${t}` : `easing after ${t}`;
    };
    let s = segs.length === 1 ? `${desc(segs[0])} ${word}` : `${desc(segs[0])} ${when(segs[0])}`;
    for (let k = 1; k < segs.length; k++) s += ", " + trans(segs[k - 1], segs[k]);
    return s;
  },
  // rain or snow for a window from the NWS grid; NWS's own text line as a fallback
  amount(p, t0, t1) {
    const g = S.d.grid, sf = p.shortForecast;
    if (g) {
      if (/snow/i.test(sf)) { const sn = gridSum(g.snow, t0, t1); if (sn != null && sn >= 0.5) return `${snowAmt(sn)} of snow`; }
      const q = gridSum(g.qpf, t0, t1);
      if (q != null) return q < 0.02 ? "" : `${rainAmt(q)} of rain`;
    }
    const df = p.detailedForecast || "";
    const m = /new (?:rainfall|precipitation) amounts? (?:of )?(.+?) possible/i.exec(df);
    if (m) return `${m[1].replace(/^between /i, "").replace(/ and /, " to ")} of rain`;
    const sm = /new snow accumulation (?:of )?(.+?) possible/i.exec(df);
    return sm ? `${sm[1]} of snow` : "";
  },
  dayTextModel(h) {
    const i0 = omIndexNow(h.time), nowH = localHour(new Date());
    const today = dateKey(new Date()), tmrw = dateKey(new Date(Date.now() + 864e5));
    const out = [];
    const al = alertsList();
    if (al.length) { const a = al[0].properties, until = a.ends || a.expires; out.push(`There's a ${esc(a.event)} in effect${until ? ` until ${fmt(new Date(until), { weekday: "short", hour: "numeric", minute: "2-digit" })}` : ""}.`); }
    // overnight stretch: evening through 8am tomorrow
    const nightIdx = [...this.idxFor(h, nowH < 15 ? today : today, 18, 23, i0), ...this.idxFor(h, tmrw, 0, 8, i0)];
    const night = this.stats(h, nightIdx);
    const fogNight = nightIdx.some(i => (h.cloud_cover_low[i] ?? 0) >= 60);
    if (nowH < 15) {
      const t = this.stats(h, this.idxFor(h, today, nowH, 18, i0));
      const sky = this.sky(h, today, i0);
      out.push(`${cap(sky || "mixed skies")} today${t.hi > (S.cur.t ?? -99) + 1 ? `, with a high of ${Td(t.hi)}` : `, holding near ${Td(S.cur.t)}`}.`);
      out.push(this.rainWind(t, "this afternoon"));
      if (night) out.push(`Tonight drops to ${Td(night.lo)}${fogNight ? ", with low clouds and fog moving back in" : night.cloud < 30 ? " under clear skies" : ""}.`);
    } else {
      if (night) out.push(`${night.cloud < 30 && !fogNight ? "Clear" : fogNight ? "Low clouds and fog" : night.cloud < 70 ? "Partly cloudy" : "Cloudy"} tonight, dropping to ${Td(night.lo)} by morning.`);
      const t = this.stats(h, this.idxFor(h, tmrw, 6, 20, i0));
      if (t) { out.push(`Tomorrow is ${this.sky(h, tmrw, i0) || "mixed"}, with a high of ${Td(t.hi)}.`); out.push(this.rainWind(t, "tomorrow")); if (t.uv >= 7) out.push(`UV gets up to ${Math.round(t.uv)} midday.`); }
    }
    const aq = S.d.aq && S.d.aq.current && S.d.aq.current.us_aqi;
    if (aq > 100) out.push(`Air quality is ${aqiCat(aq)[1].toLowerCase()} right now (AQI ${Math.round(aq)}).`);
    return out.join(" ");
  },
  weekText() {
    const D = S.days.slice(1, 8).filter(d => d.hi != null).map(d => d.day || d.night ? { ...d, gust: Math.max(nwsGust(d.day), nwsGust(d.night)) } : d);
    if (D.length < 3) return "The extended forecast isn't available right now.";
    const name = d => new Date(d.key + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
    const avg = a => a.reduce((s, x) => s + x, 0) / a.length;
    const out = [];
    const his = D.map(d => d.hi), first = avg(his.slice(0, 3)), last = avg(his.slice(-3)), diff = last - first;
    const maxD = D.reduce((a, b) => b.hi > a.hi ? b : a), minD = D.reduce((a, b) => b.hi < a.hi ? b : a);
    if (diff >= 5) out.push(`Warming through the week, from ${Td(D[0].hi)} ${name(D[0])} up to ${Td(maxD.hi)} by ${name(maxD)}.`);
    else if (diff <= -5) out.push(`Cooling as the week goes on, with highs sliding from ${Td(D[0].hi)} ${name(D[0])} to ${Td(minD.hi)} by ${name(minD)}.`);
    else out.push(`Highs stay pretty steady, ${US() ? `in the ${tens(avg(his))}` : `around ${Td(avg(his))}`}${maxD.hi - minD.hi >= 4 ? `, warmest ${name(maxD)} at ${Td(maxD.hi)}` : ""}.`);
    // compare with the 1991-2020 normals for these same dates at the History tab's station
    const nm = normalsByDate(), ns = nm ? D.map(d => nm[d.key.slice(5)]).filter(x => x != null) : [];
    if (ns.length >= 3) {
      const nn = avg(ns), dv = avg(his) - nn, dd = Math.round(Math.abs(US() ? dv : dv * 5 / 9));
      const mo = new Date().toLocaleDateString("en-US", { month: "long", timeZone: S.tz }), dom = +new Date().toLocaleDateString("en-US", { day: "numeric", timeZone: S.tz });
      const when = `${dom <= 10 ? "early" : dom <= 20 ? "mid" : "late"} ${mo}`;
      out.push(Math.abs(dv) < 3 ? `That's about normal for ${when}.` : `That's ${dd}° ${dv > 0 ? "warmer" : "cooler"} than normal for ${when}, when highs usually run around ${Td(nn)}.`);
    }
    const cold = D.reduce((a, b) => (b.lo ?? 99) < (a.lo ?? 99) ? b : a);
    if (cold.lo != null && cold.lo <= 42) out.push(`Coldest night is ${name(cold)}, down to ${Td(cold.lo)}.`);
    out.push(this.rainWeek(D, name));
    const windy = D.filter(d => d.gust >= 30);
    if (windy.length) { const w = windy.reduce((a, b) => b.gust > a.gust ? b : a); out.push(`${name(w)} looks windy, with gusts near ${W(w.gust)}.`); }
    const score = d => 100 - (d.pop || 0) * .8 - Math.abs(d.hi - 70) * 2 - Math.max(0, (d.gust || 0) - 20) * 1.5;
    const best = D.slice(0, 6).reduce((a, b) => score(b) > score(a) ? b : a);
    const bsky = (best.day && /^(sunny|mostly sunny|partly sunny|clear|mostly clear)$/i.test(best.day.shortForecast.trim())) ? best.day.shortForecast.trim().toLowerCase() : (best.pop || 0) < 20 ? "dry" : "";
    out.push(`Best day to get out: ${name(best)}, ${Td(best.hi)}${bsky ? ` and ${bsky}` : ""}.`);
    return out.join(" ");
  },
  // group wet days into storms, carry a storm that's already under way tonight, and total it from the NWS grid
  rainWeek(D, name) {
    const wetD = d => (d.pop || 0) >= 40;
    const evs = [];
    D.forEach((d, i) => { if (!wetD(d)) return; const l = evs[evs.length - 1]; if (l && l.e === i - 1) l.e = i; else evs.push({ s: i, e: i }); });
    if (!evs.length) return D.some(d => d.pop >= 20) ? "Just a slight chance of rain here and there." : "No rain in the forecast.";
    evs.forEach(ev => {
      ev.days = D.slice(ev.s, ev.e + 1); ev.pop = Math.round(Math.max(...ev.days.map(d => d.pop)));
      ev.amt = ev.days.reduce((s, d) => s + (dayRain(d, "qpf") ?? 0), 0); ev.snow = ev.days.reduce((s, d) => s + (dayRain(d, "snow") ?? 0), 0);
      const txt = ev.days.map(d => [d.day, d.night].filter(Boolean).map(p => p.shortForecast).join(" ") || d.short).join(" ");
      ev.kind = /snow|flurr|sleet/i.test(txt) ? (/rain|drizzle/i.test(txt) ? "rain and snow" : "snow") : "rain";
    });
    // "around 0.4 inches" for rain; snow totals when it's snow
    const amtOf = (ev, tot, sn) => ev.kind === "rain" ? (tot >= 0.1 ? rainAmt(tot) : "") : sn >= 0.5 ? `${snowAmt(sn)} of snow` : "";
    const P = nwsPeriods(), out = [];
    const nearWet = P && P.slice(0, 2).some(p => !p.isDaytime && popOf(p) >= 50);
    let rest = evs;
    if (nearWet && evs[0].s === 0) {
      const ev = evs[0], lastD = ev.days[ev.days.length - 1], tail = lastD.night && popOf(lastD.night) >= 40;
      const end = tail ? new Date(lastD.night.endTime).getTime() : lastD.day ? new Date(lastD.day.endTime).getTime() : null;
      const tot = end ? gridSum(S.d.grid && S.d.grid.qpf, Date.now(), end) : null, sn = end ? gridSum(S.d.grid && S.d.grid.snow, Date.now(), end) : null;
      const a = amtOf(ev, tot ?? 0, sn ?? 0);
      out.push(`The ${ev.kind} ${ev.kind === "rain and snow" ? "continue" : "continues"} ${ev.days.length > 1 ? "through " : ""}${name(lastD)}${tail ? ` and ${ev.kind === "rain and snow" ? "wind" : "winds"} down ${name(lastD)} night` : ""}${a ? `, ${a} in all from now` : ""}.`);
      rest = evs.slice(1);
    }
    if (rest.length) {
      const nm = ev => ev.days.length === 1 ? name(ev.days[0]) : ev.days.length === 2 ? `${name(ev.days[0])} into ${name(ev.days[1])}` : `${name(ev.days[0])} through ${name(ev.days[ev.days.length - 1])}`;
      const pk = Math.max(...rest.map(e => e.pop)), tot = rest.reduce((s, e) => s + e.amt, 0), sn = rest.reduce((s, e) => s + e.snow, 0);
      const kinds = [...new Set(rest.map(e => e.kind))], kind = kinds.length === 1 ? kinds[0] : "rain and snow", K = { kind, days: [] };
      const lead = rest !== evs ? (pk >= 60 ? `More ${kind} likely` : `Another chance of ${kind}`) : pk >= 80 ? cap(kind) : pk >= 60 ? `${cap(kind)} likely` : `A chance of ${kind}`;
      const names = rest.map(nm), joined = names.length > 1 ? names.slice(0, -1).join(", ") + " and again " + names[names.length - 1] : names[0];
      const a = amtOf(K, tot, sn);
      out.push(`${lead} ${joined}${a ? `, ${a}${rest.length > 1 ? " total" : ""}` : kind === "rain" && tot > 0 ? ", light amounts" : ""}.`);
    }
    return out.join(" ");
  }
};
const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;
const tens = f => { const v = +T(f), t = Math.floor(v / 10) * 10, r = v - t; return `${r <= 3 ? "low" : r <= 6 ? "mid" : "upper"} ${t}s`; };
const list = a => a.length <= 1 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1];
function nwsSky(t) { return String(t || "").toLowerCase().replace(/\b(slight )?chance\b/, (m, sl) => `a ${sl || ""}chance of`).replace(/\s+/g, " "); }
function nwsGust(p) { if (!p) return 0; const m = /gusts as high as (\d+)/i.exec(p.detailedForecast || ""); return m ? +m[1] : 0; }
function nwsWind(p) { const n = String(p && p.windSpeed || "").match(/\d+/g); return n ? Math.max(...n.map(Number)) : 0; }

const WET = /rain|shower|drizzle|snow|sleet|storm|flurr|freezing|ice pellets|hail/i;
const nwsPeriods = () => { const P = S.d.fc && S.d.fc.properties && S.d.fc.properties.periods; return P && P.length >= 3 ? P : null; };
const popOf = p => (p && p.probabilityOfPrecipitation && p.probabilityOfPrecipitation.value) || 0;
// NWS hourly periods overlapping a window
function nwsHours(t0, t1) {
  const hp = S.d.hr && S.d.hr.properties && S.d.hr.properties.periods; if (!hp) return [];
  return hp.map(x => ({ ...x, t: new Date(x.startTime) })).filter(x => x.t.getTime() + 3600e3 > t0 && x.t.getTime() < t1);
}
// 0 dry, 1 a chance, 2 rain, 3 heavy
function hrLvl(x) {
  const t = x.shortForecast || "", pop = popOf(x);
  if (pop < 25) return 0;
  if (/heavy/i.test(t)) return 3;
  if (/chance|likely|isolated|scattered/i.test(t) || !WET.test(t)) return 1;
  return 2;
}
function precipNoun(t) {
  t = String(t || "").toLowerCase();
  const base = /sleet|wintry|rain and snow|snow and rain|freezing/.test(t) ? "mixed rain and snow" : /snow|flurr/.test(t) ? "snow" : /thunderstorm/.test(t) ? (/shower|rain/.test(t) ? "showers and thunderstorms" : "thunderstorms") : /drizzle/.test(t) ? "drizzle" : /shower/.test(t) ? "showers" : "rain";
  return { base, full: /\blight\b/.test(t) && !/thunder|mixed/.test(base) ? `light ${base}` : base };
}
function skyOf(p) { const m = /\b(mostly sunny|partly sunny|mostly cloudy|partly cloudy|mostly clear|sunny|cloudy|clear)\b/i.exec(p.detailedForecast || p.shortForecast || ""); return m ? m[1].toLowerCase() : ""; }
function rainAmt(x) {
  if (!US()) { const mm = x * 25.4; return mm < 2 ? "under 2 mm" : mm < 10 ? `around ${Math.round(mm)} mm` : `around ${Math.round(mm / 5) * 5} mm`; }
  if (x < 0.1) return "under a tenth of an inch";
  const v = x < 0.975 ? Math.round(x * 20) / 20 : Math.round(x * 10) / 10;
  return v === 1 ? "around an inch" : `around ${v < 1 ? v.toFixed(2).replace(/0$/, "") : v} inches`;
}
function snowAmt(x) {
  if (!US()) { const cm = x * 2.54; return cm < 2 ? "around a centimeter" : `around ${Math.round(cm)} cm`; }
  if (x < 1) return "under an inch"; const v = Math.round(x); return v === 1 ? "around an inch" : `around ${v} inches`;
}
const DIRWORD = { N: "north", NNE: "north", NE: "northeast", ENE: "east", E: "east", ESE: "east", SE: "southeast", SSE: "south", S: "south", SSW: "south", SW: "southwest", WSW: "west", W: "west", WNW: "west", NW: "northwest", NNW: "north" };
function windTxt(p) {
  const g = nwsGust(p), w = nwsWind(p), d = DIRWORD[p.windDirection] ? DIRWORD[p.windDirection] + " " : "";
  if (g >= 30) return `${d}wind gusting to ${W(g)}`;
  if (w >= 20) { const n = String(p.windSpeed).match(/\d+/g).map(Number); return `${d}wind ${n.map(Wn).join(" to ")} ${Wu()}`; }
  if (g >= 25) return `gusts to ${W(g)}`;
  return "";
}
// rain (or snow) for a forecast day, 6am to 6am like NWS days, from the grid when it reaches that far
function dayRain(d, layer = "qpf") {
  const a = d.day ? new Date(d.day.startTime).getTime() : d.night ? new Date(d.night.startTime).getTime() - 12 * 3600e3 : null;
  const q = a != null ? gridSum(S.d.grid && S.d.grid[layer], a, a + 24 * 3600e3) : null;
  return q != null ? q : layer === "qpf" ? d.rain : null;
}
// month-day -> normal high, from the cached station history (normals repeat every year, so last year's rows cover the coming weeks)
function normalsByDate() {
  const hist = store.get(`hist2.${S.loc.lat.toFixed(2)},${S.loc.lon.toFixed(2)}`, null);
  if (!hist || !hist.rows) return null;
  const m = {}; hist.rows.forEach(r => { if (r.nhi != null) m[r.d.slice(5)] = r.nhi; });
  return Object.keys(m).length ? m : null;
}
