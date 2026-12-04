/* ==========================================================
   Aksara Flora - Dashboard penjualan
   - Mode Sheets : data diambil dari Google Apps Script (butuh kunci dashboard)
   - Mode demo   : SHEET_URL kosong -> data dari pesanan yang tersimpan di browser ini
   Data dari Sheets TIDAK berisi nama, WhatsApp, atau alamat pelanggan.
   ========================================================== */
(function () {
    const root = document.getElementById('dash-root');
    if (!root) return;

    const KEY_STORE = 'aksaraFloraDashKey';
    const url = ((typeof SHOP_CONFIG !== 'undefined' && SHOP_CONFIG.SHEET_URL) || '').trim();
    const nf = n => Number(n || 0).toLocaleString('id-ID');
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g,
        c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));   // data Sheets tidak dipercaya
    const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
    const WEEKDAYS = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];
    const PALETTE = ['#d63a6e', '#ff8fab', '#f2b84b', '#1f9d55', '#7a5ccf', '#3aa6d6', '#a3224d', '#c49b83'];
    const state = { month: '', pRow: 'produk', pCol: 'bulan', pVal: 'omzet' };   // pilihan tampilan (bulan, pivot)

    function pad(n) { return String(n).padStart(2, '0'); }
    function isoDate(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
    function monthKey(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1); }
    function monthLabel(key, short) {
        const [y, m] = key.split('-').map(Number);
        const n = MONTHS[m - 1] || key;
        return (short ? n.slice(0, 3) : n) + ' ' + y;
    }
    function weekdayName(dateStr) {   // 'YYYY-MM-DD' -> Senin..Minggu
        const d = new Date(dateStr + 'T00:00:00');
        return isNaN(d) ? '-' : WEEKDAYS[(d.getDay() + 6) % 7];
    }
    function shortRp(n) {
        n = Math.round(n);
        if (n >= 1e6) return (n / 1e6).toFixed(n % 1e6 ? 1 : 0).replace('.', ',') + 'jt';
        if (n >= 1e3) return Math.round(n / 1e3) + 'rb';
        return String(n);
    }

    /* ---------- hitung statistik ---------- */
    function buildStats(orders) {
        const today = isoDate(new Date());
        const st = { orders: orders.length, revenue: 0, discount: 0, items: 0, upcoming: 0,
                     products: {}, payments: {}, months: {}, weekdays: {}, records: [] };
        WEEKDAYS.forEach(w => { st.weekdays[w] = { orders: 0, revenue: 0 }; });
        orders.forEach(o => {
            const total = Number(o.total) || 0;
            st.revenue += total;
            st.discount += Number(o.diskon) || 0;
            if (String(o.tanggalKirim || '') >= today) st.upcoming++;
            const day = String(o.waktu || '').slice(0, 10);
            const mKey = day.slice(0, 7);
            const wd = weekdayName(day);
            if (/^\d{4}-\d{2}$/.test(mKey)) {
                const m = st.months[mKey] = st.months[mKey] || { revenue: 0, orders: 0, perDay: {} };
                m.revenue += total; m.orders++;
                const pd = m.perDay[day] = m.perDay[day] || { revenue: 0, orders: 0 };
                pd.revenue += total; pd.orders++;
            }
            if (st.weekdays[wd]) { st.weekdays[wd].orders++; st.weekdays[wd].revenue += total; }
            const pay = o.pembayaran || '-';
            st.payments[pay] = st.payments[pay] || { orders: 0, revenue: 0 };
            st.payments[pay].orders++; st.payments[pay].revenue += total;
            (o.items || []).forEach(i => {
                const q = Number(i.qty) || 0, sub = Number(i.subtotal) || 0;
                st.items += q;
                const p = st.products[i.nama] = st.products[i.nama] || { qty: 0, revenue: 0 };
                p.qty += q; p.revenue += sub;
                st.records.push({   // 1 baris per item, bahan pivot tabel
                    orderId: o.orderId, produk: i.nama || '-', pembayaran: pay,
                    promo: o.kodePromo ? String(o.kodePromo) : 'Tanpa promo',
                    bulan: /^\d{4}-\d{2}$/.test(mKey) ? mKey : '-', hari: st.weekdays[wd] ? wd : '-',
                    qty: q, omzet: sub
                });
            });
        });
        st.avg = st.orders ? Math.round(st.revenue / st.orders) : 0;
        return st;
    }

    /* daftar bulan yang bisa dipilih: bulan yang punya data + bulan berjalan, terbaru di atas */
    function monthList(st) {
        const set = new Set(Object.keys(st.months));
        set.add(monthKey(new Date()));
        return Array.from(set).sort().reverse();
    }

    /* data harian untuk satu bulan penuh (tgl 1 s/d akhir bulan) */
    function monthDays(st, key) {
        const [y, m] = key.split('-').map(Number);
        const n = new Date(y, m, 0).getDate();
        const per = (st.months[key] && st.months[key].perDay) || {};
        const today = isoDate(new Date());
        const days = [];
        let cum = 0;
        for (let d = 1; d <= n; d++) {
            const k = key + '-' + pad(d);
            const v = per[k] || { revenue: 0, orders: 0 };
            cum += v.revenue;
            days.push({ key: k, label: String(d), revenue: v.revenue, orders: v.orders, cum, future: k > today });
        }
        return days;
    }

    /* ---------- grafik (SVG murni, tanpa library) ---------- */
    function axisY(W, H, padL, padR, padT, padB, max, color, side) {
        let out = '';
        for (let i = 0; i <= 4; i++) {
            const y = padT + (H - padT - padB) * (1 - i / 4);
            if (side !== 'right') out += `<line class="grid" x1="${padL}" x2="${W - padR}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}"/>`;
            const x = side === 'right' ? W - padR + 6 : padL - 6;
            out += `<text class="axis" x="${x}" y="${(y + 4).toFixed(1)}" text-anchor="${side === 'right' ? 'start' : 'end'}"${color ? ` style="fill:${color}"` : ''}>${esc(shortRp(max * i / 4))}</text>`;
        }
        return out;
    }

    /* omzet harian (batang) + omzet kumulatif (garis) untuk satu bulan */
    function monthChartSVG(days, label) {
        const W = 720, H = 270, padL = 46, padR = 46, padT = 16, padB = 30;
        const max = Math.max(1, ...days.map(d => d.revenue));
        const cumMax = Math.max(1, days[days.length - 1].cum);
        const iw = W - padL - padR, ih = H - padT - padB;
        const bw = iw / days.length;
        let bars = '', pts = [];
        days.forEach((d, i) => {
            const h = Math.round(ih * d.revenue / max);
            const x = padL + i * bw + bw * 0.15;
            bars += `<rect class="bar" x="${x.toFixed(1)}" y="${padT + ih - h}" width="${(bw * 0.7).toFixed(1)}" height="${h}" rx="3"><title>${esc(d.label + ' ' + label)}: ${esc(rupiah(d.revenue))} (${d.orders} pesanan)</title></rect>`;
            if ((i + 1) % 2 === 1 || days.length <= 16) bars += `<text class="axis" x="${(x + bw * 0.35).toFixed(1)}" y="${H - 10}" text-anchor="middle">${esc(d.label)}</text>`;
            if (!d.future) pts.push([padL + i * bw + bw / 2, padT + ih - ih * d.cum / cumMax, d]);
        });
        const line = pts.length > 1 ? `<polyline class="cum-line" points="${pts.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ')}"/>` : '';
        const dots = pts.map(p => `<circle class="cum-dot" cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="3"><title>Kumulatif s/d ${esc(p[2].label + ' ' + label)}: ${esc(rupiah(p[2].cum))}</title></circle>`).join('');
        return `<div class="chart-wrap"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Omzet harian ${esc(label)}">
            ${axisY(W, H, padL, padR, padT, padB, max, null, 'left')}${axisY(W, H, padL, padR, padT, padB, cumMax, '#b8861f', 'right')}
            ${bars}${line}${dots}</svg></div>
            <div class="legend legend-inline"><span><i class="swatch" style="background:var(--rose)"></i>Omzet harian (sumbu kiri)</span>
            <span><i class="swatch" style="background:var(--gold)"></i>Omzet kumulatif (sumbu kanan)</span></div>`;
    }

    /* grafik garis umum: points = [{label, value, tip}] */
    function lineChartSVG(points, ariaLabel) {
        const W = 720, H = 240, padL = 46, padR = 20, padT = 16, padB = 30;
        const max = Math.max(1, ...points.map(p => p.value));
        const iw = W - padL - padR, ih = H - padT - padB;
        const step = points.length > 1 ? iw / (points.length - 1) : 0;
        const xy = points.map((p, i) => [points.length > 1 ? padL + i * step : padL + iw / 2, padT + ih - ih * p.value / max]);
        const path = xy.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ');
        const area = xy.length > 1 ? `<polygon class="area" points="${padL},${padT + ih} ${path} ${xy[xy.length - 1][0].toFixed(1)},${padT + ih}"/>` : '';
        const line = xy.length > 1 ? `<polyline class="line" points="${path}"/>` : '';
        const dots = xy.map((p, i) => `<circle class="dot" cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="4"><title>${esc(points[i].tip)}</title></circle>` +
            `<text class="axis" x="${p[0].toFixed(1)}" y="${H - 10}" text-anchor="middle">${esc(points[i].label)}</text>`).join('');
        return `<div class="chart-wrap"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(ariaLabel)}">
            ${axisY(W, H, padL, padR, padT, padB, max, null, 'left')}${area}${line}${dots}</svg></div>`;
    }

    /* diagram lingkaran / donat + legenda */
    function pieHTML(slices, donut, centerText, ariaLabel) {
        const total = slices.reduce((s, x) => s + x.value, 0);
        if (!total) return '<p class="hint">Belum ada data.</p>';
        const R = 80, cx = 100, cy = 100, r0 = donut ? 48 : 0;
        let ang = -Math.PI / 2, paths = '';
        const pt = (rad, a) => [cx + rad * Math.cos(a), cy + rad * Math.sin(a)];
        slices.forEach((s, i) => {
            const frac = s.value / total, color = PALETTE[i % PALETTE.length];
            const tip = `<title>${esc(s.label)}: ${esc(rupiah(s.value))} (${(frac * 100).toFixed(1).replace('.', ',')}%)</title>`;
            if (frac >= 0.9999) {   // satu irisan penuh
                paths += donut
                    ? `<path class="slice" fill="${color}" fill-rule="evenodd" d="M${cx - R},${cy} a${R},${R} 0 1,0 ${2 * R},0 a${R},${R} 0 1,0 ${-2 * R},0 M${cx - r0},${cy} a${r0},${r0} 0 1,0 ${2 * r0},0 a${r0},${r0} 0 1,0 ${-2 * r0},0Z">${tip}</path>`
                    : `<circle class="slice" fill="${color}" cx="${cx}" cy="${cy}" r="${R}">${tip}</circle>`;
                return;
            }
            const a2 = ang + frac * 2 * Math.PI, large = frac > 0.5 ? 1 : 0;
            const [x1, y1] = pt(R, ang), [x2, y2] = pt(R, a2);
            let d;
            if (donut) {
                const [x3, y3] = pt(r0, a2), [x4, y4] = pt(r0, ang);
                d = `M${x1.toFixed(2)},${y1.toFixed(2)} A${R},${R} 0 ${large} 1 ${x2.toFixed(2)},${y2.toFixed(2)} L${x3.toFixed(2)},${y3.toFixed(2)} A${r0},${r0} 0 ${large} 0 ${x4.toFixed(2)},${y4.toFixed(2)}Z`;
            } else {
                d = `M${cx},${cy} L${x1.toFixed(2)},${y1.toFixed(2)} A${R},${R} 0 ${large} 1 ${x2.toFixed(2)},${y2.toFixed(2)}Z`;
            }
            paths += `<path class="slice" fill="${color}" d="${d}">${tip}</path>`;
            ang = a2;
        });
        const center = donut && centerText ? `<text class="pie-center" x="${cx}" y="${cy - 2}" text-anchor="middle">${esc(centerText[0])}</text><text class="axis" x="${cx}" y="${cy + 15}" text-anchor="middle">${esc(centerText[1])}</text>` : '';
        const legend = slices.map((s, i) => `<div class="legend-row"><span><i class="swatch" style="background:${PALETTE[i % PALETTE.length]}"></i>${esc(s.label)}</span>
            <span><strong>${(s.value / total * 100).toFixed(1).replace('.', ',')}%</strong> <small>${esc(rupiah(s.value))}</small></span></div>`).join('');
        return `<div class="pie-wrap"><svg class="pie" viewBox="0 0 200 200" role="img" aria-label="${esc(ariaLabel)}">${paths}${center}</svg><div class="legend">${legend}</div></div>`;
    }

    /* batang vertikal sederhana: points = [{label, value, tip}] */
    function columnChartSVG(points, ariaLabel) {
        const W = 720, H = 220, padL = 46, padR = 20, padT = 16, padB = 30;
        const max = Math.max(1, ...points.map(p => p.value));
        const iw = W - padL - padR, ih = H - padT - padB, bw = iw / points.length;
        const bars = points.map((p, i) => {
            const h = Math.round(ih * p.value / max), x = padL + i * bw + bw * 0.2;
            return `<rect class="bar" x="${x.toFixed(1)}" y="${padT + ih - h}" width="${(bw * 0.6).toFixed(1)}" height="${h}" rx="4"><title>${esc(p.tip)}</title></rect>` +
                   `<text class="axis" x="${(x + bw * 0.3).toFixed(1)}" y="${H - 10}" text-anchor="middle">${esc(p.label)}</text>`;
        }).join('');
        const ticks = [0, 1, 2, 3, 4].map(i => {
            const y = padT + ih * (1 - i / 4);
            return `<line class="grid" x1="${padL}" x2="${W - padR}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}"/><text class="axis" x="${padL - 6}" y="${(y + 4).toFixed(1)}" text-anchor="end">${Math.round(max * i / 4 * 10) / 10}</text>`;
        }).join('');
        return `<div class="chart-wrap"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(ariaLabel)}">${ticks}${bars}</svg></div>`;
    }

    /* ---------- pivot tabel ---------- */
    const PIVOT_DIMS = { produk: 'Produk', bulan: 'Bulan', pembayaran: 'Metode bayar', promo: 'Kode promo', hari: 'Hari order' };
    const PIVOT_VALS = { omzet: 'Penjualan (Rp)', qty: 'Jumlah terjual', pesanan: 'Jumlah pesanan' };

    function dimLabel(dim, v) { return dim === 'bulan' && v !== '-' ? monthLabel(v, true) : v; }
    function dimSort(dim, keys, tot) {
        if (dim === 'bulan') return keys.sort();
        if (dim === 'hari') return keys.sort((a, b) => WEEKDAYS.indexOf(a) - WEEKDAYS.indexOf(b));
        return keys.sort((a, b) => (tot[b] || 0) - (tot[a] || 0));
    }

    function pivotHTML(st) {
        const { pRow, pCol, pVal } = state;
        const cell = () => ({ omzet: 0, qty: 0, ids: new Set() });
        const cells = {}, rowT = {}, colT = {}, grand = cell();
        const add = (c, r) => { c.omzet += r.omzet; c.qty += r.qty; c.ids.add(r.orderId); };
        st.records.forEach(r => {
            const rk = r[pRow], ck = pCol === 'none' ? 'Total' : r[pCol];
            const row = cells[rk] = cells[rk] || {};
            add(row[ck] = row[ck] || cell(), r);
            add(rowT[rk] = rowT[rk] || cell(), r);
            add(colT[ck] = colT[ck] || cell(), r);
            add(grand, r);
        });
        const val = c => !c ? 0 : (pVal === 'pesanan' ? c.ids.size : c[pVal]);
        const fmt = v => pVal === 'omzet' ? rupiah(v) : nf(v);
        const rowTotals = {}; Object.keys(rowT).forEach(k => { rowTotals[k] = val(rowT[k]); });
        const colTotals = {}; Object.keys(colT).forEach(k => { colTotals[k] = val(colT[k]); });
        const rows = dimSort(pRow, Object.keys(cells), rowTotals);
        const cols = pCol === 'none' ? ['Total'] : dimSort(pCol, Object.keys(colT), colTotals);

        const opts = (map, cur, extra) => Object.entries(Object.assign({}, extra || {}, map))
            .map(([k, v]) => `<option value="${esc(k)}"${k === cur ? ' selected' : ''}>${esc(v)}</option>`).join('');
        const controls = `<div class="pivot-controls">
            <label>Baris<select id="pv-row">${opts(PIVOT_DIMS, pRow)}</select></label>
            <label>Kolom<select id="pv-col">${opts(PIVOT_DIMS, pCol, { none: '(tanpa kolom)' })}</select></label>
            <label>Nilai<select id="pv-val">${opts(PIVOT_VALS, pVal)}</select></label></div>`;
        if (!rows.length) return controls + '<p class="hint">Belum ada data.</p>';

        let max = 1;
        rows.forEach(rk => cols.forEach(ck => { max = Math.max(max, val(cells[rk][ck])); }));
        const body = rows.map(rk => `<tr><th scope="row">${esc(dimLabel(pRow, rk))}</th>` +
            cols.map(ck => {
                const v = val(cells[rk][ck]);
                return `<td class="num" style="${v ? `background:rgba(214,58,110,${(0.06 + 0.3 * v / max).toFixed(2)})` : ''}">${v ? esc(fmt(v)) : '<span class="hint">-</span>'}</td>`;
            }).join('') + `<td class="num total">${esc(fmt(rowTotals[rk]))}</td></tr>`).join('');
        const foot = `<tr><th scope="row">Total</th>${cols.map(ck => `<td class="num">${esc(fmt(colTotals[ck] || 0))}</td>`).join('')}<td class="num total">${esc(fmt(val(grand)))}</td></tr>`;
        const note = pVal === 'omzet' ? '<p class="hint" style="margin-top:8px">Penjualan dihitung dari subtotal item (sebelum diskon). Omzet di kartu atas adalah total setelah diskon.</p>' : '';
        return controls + `<div class="table-wrap"><table class="dash-table pivot"><thead><tr>
            <th>${esc(PIVOT_DIMS[pRow])} ${pCol === 'none' ? '' : '\\ ' + esc(PIVOT_DIMS[pCol])}</th>${cols.map(c => `<th class="num">${esc(dimLabel(pCol, c))}</th>`).join('')}<th class="num">Total</th>
            </tr></thead><tbody>${body}</tbody><tfoot>${foot}</tfoot></table></div>${note}`;
    }

    /* ---------- tampilan ---------- */
    function render(orders, note) {
        const st = buildStats(orders);
        const months = monthList(st);
        if (!state.month || months.indexOf(state.month) === -1) state.month = months[0];
        const mKey = state.month, mLabel = monthLabel(mKey);
        const mData = st.months[mKey] || { revenue: 0, orders: 0 };
        const days = monthDays(st, mKey);

        const prod = Object.entries(st.products).sort((a, b) => b[1].qty - a[1].qty);
        const maxQty = Math.max(1, ...prod.map(p => p[1].qty));
        const pays = Object.entries(st.payments).sort((a, b) => b[1].orders - a[1].orders);
        const recent = orders.slice(-10).reverse();

        /* tren per bulan: dari bulan pertama yang punya data sampai bulan terakhir / bulan berjalan */
        const keys = Object.keys(st.months).sort();
        const trend = [];
        if (keys.length) {
            const last = [keys[keys.length - 1], monthKey(new Date())].sort().pop();
            let [y, m] = keys[0].split('-').map(Number);
            for (let guard = 0; guard < 60; guard++) {
                const k = y + '-' + pad(m), v = st.months[k] || { revenue: 0, orders: 0 };
                trend.push({ label: monthLabel(k, true), value: v.revenue, tip: monthLabel(k) + ': ' + rupiah(v.revenue) + ' (' + v.orders + ' pesanan)' });
                if (k >= last) break;
                if (++m > 12) { m = 1; y++; }
            }
        }

        /* kontribusi omzet per produk: 6 teratas + Lainnya */
        const byRev = Object.entries(st.products).sort((a, b) => b[1].revenue - a[1].revenue).filter(p => p[1].revenue > 0);
        const prodSlices = byRev.slice(0, 6).map(([n, p]) => ({ label: n, value: p.revenue }));
        const rest = byRev.slice(6).reduce((s, p) => s + p[1].revenue, 0);
        if (rest > 0) prodSlices.push({ label: 'Lainnya', value: rest });
        const paySlices = pays.map(([n, p]) => ({ label: n, value: p.revenue })).filter(s => s.value > 0);
        const wdPoints = WEEKDAYS.map(w => ({ label: w.slice(0, 3), value: st.weekdays[w].orders,
            tip: w + ': ' + st.weekdays[w].orders + ' pesanan (' + rupiah(st.weekdays[w].revenue) + ')' }));

        root.innerHTML = `
            ${note ? `<div class="demo-note">${esc(note)}</div>` : ''}
            <div class="dash-bar">
                <span class="hint">Diperbarui ${esc(new Date().toLocaleTimeString('id-ID'))}</span>
                <div><button type="button" class="btn btn-outline btn-sm" id="dash-refresh">↻ Segarkan</button>
                ${url ? '<button type="button" class="btn btn-outline btn-sm" id="dash-logout">Keluar</button>' : ''}</div>
            </div>
            <div class="stat-grid">
                <div class="stat"><span class="stat-label">Jumlah pesanan</span><span class="stat-value">${nf(st.orders)}</span></div>
                <div class="stat"><span class="stat-label">Total omzet</span><span class="stat-value">${esc(rupiah(st.revenue))}</span></div>
                <div class="stat"><span class="stat-label">Omzet ${esc(mLabel)}</span><span class="stat-value">${esc(rupiah(mData.revenue))}</span><small class="hint">${nf(mData.orders)} pesanan</small></div>
                <div class="stat"><span class="stat-label">Rata-rata per pesanan</span><span class="stat-value">${esc(rupiah(st.avg))}</span></div>
                <div class="stat"><span class="stat-label">Pengiriman mendatang</span><span class="stat-value">${nf(st.upcoming)}</span></div>
            </div>

            <div class="panel" style="margin-bottom:24px">
                <div class="panel-head"><h3>Omzet ${esc(mLabel)}</h3>
                    <label class="dash-select">Bulan <select id="dash-month">${months.map(k => `<option value="${k}"${k === mKey ? ' selected' : ''}>${esc(monthLabel(k))}</option>`).join('')}</select></label></div>
                ${monthChartSVG(days, mLabel)}
            </div>

            <div class="dash-cols dash-cols-even" style="margin-bottom:24px">
                <div class="panel"><h3>Tren omzet per bulan</h3>
                    ${trend.length ? lineChartSVG(trend, 'Tren omzet per bulan') : '<p class="hint">Belum ada data.</p>'}</div>
                <div class="panel"><h3>Pesanan per hari dalam seminggu</h3>
                    ${columnChartSVG(wdPoints, 'Jumlah pesanan per hari dalam seminggu')}</div>
            </div>

            <div class="dash-cols dash-cols-even" style="margin-bottom:24px">
                <div class="panel"><h3>Kontribusi omzet per produk</h3>
                    ${pieHTML(prodSlices, false, null, 'Kontribusi omzet per produk')}</div>
                <div class="panel"><h3>Porsi metode pembayaran</h3>
                    ${pieHTML(paySlices, true, [nf(st.orders), 'pesanan'], 'Porsi omzet per metode pembayaran')}
                    <div class="summary-row discount" style="margin-top:10px"><span>Total diskon diberikan</span><span>${esc(rupiah(st.discount))}</span></div></div>
            </div>

            <div class="panel" style="margin-bottom:24px"><h3>Pivot tabel</h3><div id="pivot-box">${pivotHTML(st)}</div></div>

            <div class="panel"><h3>Produk terlaris</h3>
                ${prod.length ? prod.map(([n, p]) => `
                    <div class="hbar"><div class="hbar-top"><span>${esc(n)}</span><strong>${nf(p.qty)} terjual</strong></div>
                    <div class="hbar-track"><div class="hbar-fill" style="width:${Math.round(p.qty / maxQty * 100)}%"></div></div>
                    <div class="hint">${esc(rupiah(p.revenue))}</div></div>`).join('') : '<p class="hint">Belum ada data.</p>'}
            </div>

            <div class="panel" style="margin-top:24px"><h3>Pesanan terbaru</h3>
                ${recent.length ? `<div class="table-wrap"><table class="dash-table"><thead><tr>
                    <th>ID</th><th>Waktu</th><th>Kirim</th><th>Item</th><th>Bayar</th><th>Total</th></tr></thead><tbody>
                    ${recent.map(o => `<tr><td>${esc(o.orderId)}</td><td>${esc(o.waktu)}</td><td>${esc(o.tanggalKirim)}</td>
                        <td>${esc((o.items || []).map(i => i.qty + '× ' + i.nama).join('; '))}</td><td>${esc(o.pembayaran)}</td>
                        <td><strong>${esc(rupiah(o.total))}</strong></td></tr>`).join('')}
                    </tbody></table></div>` : '<p class="hint">Belum ada pesanan.</p>'}
            </div>`;

        $('#dash-refresh').addEventListener('click', load);
        const lo = $('#dash-logout');
        if (lo) lo.addEventListener('click', () => { try { sessionStorage.removeItem(KEY_STORE); } catch (e) {} showLogin(); });
        $('#dash-month').addEventListener('change', e => { state.month = e.target.value; render(orders, note); });

        const bindPivot = () => {
            [['pv-row', 'pRow'], ['pv-col', 'pCol'], ['pv-val', 'pVal']].forEach(([id, k]) => {
                $('#' + id).addEventListener('change', e => {
                    state[k] = e.target.value;
                    $('#pivot-box').innerHTML = pivotHTML(st);
                    bindPivot();
                });
            });
        };
        bindPivot();
    }

    function showLogin(msg) {
        root.innerHTML = `
            <form class="panel login-box" id="dash-login">
                <h3>Masuk Dashboard</h3>
                <div class="form-error ${msg ? 'show' : ''}" role="alert">${esc(msg || '')}</div>
                <div class="field"><label for="dash-key">Kunci dashboard</label>
                    <input type="password" id="dash-key" autocomplete="current-password" required>
                    <div class="hint">Kunci diatur di Google Apps Script (lihat README).</div></div>
                <div class="summary-actions"><button class="btn btn-primary btn-block" type="submit">Buka Dashboard</button></div>
            </form>`;
        $('#dash-login').addEventListener('submit', e => {
            e.preventDefault();
            try { sessionStorage.setItem(KEY_STORE, $('#dash-key').value); } catch (err) {}
            load($('#dash-key').value);
        });
    }

    async function load(keyArg) {
        if (!url) {   // mode demo
            const local = (JSON.parse(localStorage.getItem(ORDERS_KEY) || 'null')) || [];
            return render(local, 'Mode demo: SHEET_URL belum diisi, data diambil dari pesanan yang dibuat di browser ini.');
        }
        let key = typeof keyArg === 'string' ? keyArg : '';
        if (!key) { try { key = sessionStorage.getItem(KEY_STORE) || ''; } catch (e) {} }
        if (!key) return showLogin();
        root.innerHTML = '<div class="panel empty-state"><p>Memuat data…</p></div>';
        try {
            const res = await fetch(url, { method: 'POST', body: JSON.stringify({ action: 'stats', key }) });
            const data = await res.json();
            if (!data.ok) throw new Error(data.error || 'Gagal memuat data');
            render(Array.isArray(data.orders) ? data.orders : []);
        } catch (err) {
            try { sessionStorage.removeItem(KEY_STORE); } catch (e) {}
            showLogin(err.message);
        }
    }

    document.addEventListener('DOMContentLoaded', () => load());
})();
