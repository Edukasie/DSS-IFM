/* DSS — Export suggestion ke dokumen resmi A4 portrait (Cetak / Simpan sebagai PDF).
   Mengatur identitas perusahaan: window.DSS_CONFIG.COMPANY = { name, logo, unit, docCode, rev } (opsional). */
(() => {
  const COMPANY = Object.assign({ name: 'PT INDOFOOD FORTUNA MAKMUR', logo: '', unit: 'Maintenance', docCode: 'FRM-DSS-01', rev: '00' }, (window.DSS_CONFIG || {}).COMPANY || {});
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nl = v => esc(v).replace(/\r?\n/g, '<br>');
  const val = v => (v == null || String(v).trim() === '') ? '—' : nl(v);
  const abs = p => new URL(p, location.href).href;
  const parseDate = v => { if (!v) return null; const d = new Date(String(v).replace(' ', 'T')); return isNaN(d) ? null : d; };
  const fmtDate = v => { const d = parseDate(v); return d ? d.toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' }) : (v ? esc(v) : '—'); };
  const fmtShort = v => { const d = parseDate(v); return d ? d.toLocaleDateString('id-ID', { day: '2-digit', month: '2-digit', year: 'numeric' }) : (v ? esc(v) : '—'); };
  const STATUS = { DRAFT: 'Draft', APPROVED: 'Disetujui', APPROVED_FINAL: 'Disetujui Final', REJECTED: 'Ditolak', REVISION_REQUESTED: 'Perlu Revisi', WAITING_KASIE: 'Menunggu KaSie', WAITING_SUPERVISOR: 'Menunggu Supervisor', WAITING_MANAGER: 'Menunggu Manager' };
  const statusLabel = s => STATUS[s] || String(s || '—').toLowerCase().replace(/_/g, ' ').replace(/^\w/, c => c.toUpperCase());
  const DECISION = { APPROVED: 'DISETUJUI', REVISION: 'REVISI', REJECTED: 'DITOLAK', PENDING: 'MENUNGGU', WAITING: 'BELUM GILIRAN', SKIPPED: 'TIDAK DIPERLUKAN' };
  const LEVELS = [['LEADER', 'KaSie'], ['SUPERVISOR', 'Supervisor'], ['MANAGER', 'Manager']];
  const toDataUrl = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });

  async function loadData(id) {
    const app = window.DSSApp, token = app.token();
    const [main, detail, att] = await Promise.all([
      app.apiRequest(`/suggestions/${id}`, token),
      app.apiRequest(`/suggestions/${id}/form-details`, token),
      app.apiRequest(`/suggestions/${id}/attachments`, token)
    ]);
    const s = main.data || {}, d = detail.data || {}, files = att.data || [];
    const photos = [], others = [];
    for (const f of files) {
      if (!/^image\//i.test(f.mime_type || '')) { others.push(f); continue; }
      try {
        const r = await fetch(`${app.apiBase}/suggestions/${id}/attachments/${f.id}/file`, { headers: { Authorization: 'Bearer ' + token } });
        if (r.ok) photos.push({ ...f, src: await toDataUrl(await r.blob()) });
      } catch (e) { /* lewati foto yang gagal */ }
    }
    let stages = s.stages || s.approvals || s.approval_stages;
    if (!Array.isArray(stages) || !stages.length) {
      try {
        const r = await app.apiRequest('/approvals', token);
        const rows = (r.data || []).filter(x => Number(x.submission_id) === Number(id));
        stages = (rows[0] && rows[0].stages) || rows;
      } catch (e) { stages = []; }
    }
    let approvalHistory = [];
    let historyAvailable = false;
    try {
      const history = await app.apiRequest(`/approvals/${id}/history`, token);
      if (history && history.success === true && Array.isArray(history.data)) {
        if (history.submitter_role) s.submitter_role = history.submitter_role;
        approvalHistory = history.data;
        historyAvailable = history.data.some(item =>
          ['LEADER', 'SUPERVISOR', 'MANAGER'].includes(String(item.approval_level || item.level || '').toUpperCase())
        );
      }
    } catch (e) {
      // Tanpa riwayat lengkap, jangan menyimpulkan tahap approval dilewati.
    }
    const embed = async path => { try { const r = await fetch(abs(path)); return r.ok ? await toDataUrl(await r.blob()) : ''; } catch (e) { return ''; } };
    const cube = await embed('assets/icons/dss-icon@2x.png');
    const logo = COMPANY.logo ? await embed(COMPANY.logo) : '';
    const historyStages = new Map();
    for (const item of approvalHistory) {
      const level = String(item.approval_level || item.level || '').toUpperCase();
      if (!level) continue;
      historyStages.set(level, {
        level,
        decision: item.decision,
        decided_by_name: item.reviewer_name || '',
        decided_at: item.decided_at || '',
        note: item.note || ''
      });
    }
    const effectiveStages = historyAvailable ? Array.from(historyStages.values()) : (stages || []);
    return { s, d, photos, others, stages: effectiveStages, historyAvailable, cube, logo };
  }

  function stageCell(level, label, s, stages, historyAvailable) {
    const st = stages.find(x => (x.level || x.approval_level) === level) || {};
    let decision = String(st.decision || '').toUpperCase();
    if (level === 'LEADER' && (decision === 'SKIPPED' || s.submitter_role === 'LEADER' || st.skip_leader)) decision = 'SKIPPED';
    if (level === 'MANAGER' && historyAvailable && !stages.some(x => (x.level || x.approval_level) === 'MANAGER')) decision = 'SKIPPED';
    const who = st.decided_by_name || st.approver_name || '';
    const at = st.decided_at || st.approved_at || st.updated_at || '';
    const poolNames = (st.approvers || []).map(a => (a && a.full_name) || a).filter(Boolean);
    const skipped = decision === 'SKIPPED';
    return `<td class="sig ${skipped ? 'skip' : ''}"><div class="sig-role">${esc(label)}</div>
      <div class="sig-state">${esc(DECISION[decision] || (decision ? decision : 'BELUM DIPROSES'))}</div>
      <div class="sig-space">${skipped ? (level === 'LEADER' ? 'Pengusul adalah KaSie' : 'Tahap tidak dibuat') : ''}</div>
      <div class="sig-name">${skipped ? '&nbsp;' : esc(who) || '&nbsp;'}</div>
      <div class="sig-meta">Tanggal: ${at && !skipped ? fmtDate(at) : '………………'}</div>
      ${!who && !skipped && poolNames.length ? `<div class="sig-pool">Approver: ${esc(poolNames.join(', '))}</div>` : ''}
      ${st.note ? `<div class="sig-note">Catatan: ${nl(st.note)}</div>` : ''}</td>`;
  }

  function buildHtml(data, user) {
    const { s, d, photos, others, stages, historyAvailable } = data;
    const cubeSrc = data.cube || abs('assets/icons/dss-icon@2x.png');
    const logoSrc = data.logo || (COMPANY.logo ? abs(COMPANY.logo) : '');
    const contributors = (s.contributors || []).map(x => esc(x.full_name)).filter(Boolean).join(', ') || '—';
    const aspects = (d.aspects || []).map(esc).join(', ') || '—';
    const row = (a, b, c, e) => `<tr><th>${a}</th><td${c ? '' : ' colspan="3"'}>${b}</td>${c ? `<th>${c}</th><td>${e}</td>` : ''}</tr>`;
    const full = (a, b) => `<tr><th>${a}</th><td colspan="3">${b}</td></tr>`;
    const indicators = (d.indicators || []);
    const photoCol = type => {
      const list = photos.filter(p => p.attachment_type === type);
      return list.length ? list.map(p => `<figure><img src="${p.src}" alt=""><figcaption>${esc(p.original_name || '')}</figcaption></figure>`).join('') : '<div class="nophoto">Belum ada foto</div>';
    };
    const logo = logoSrc
      ? `<img class="logo" src="${esc(logoSrc)}" alt="${esc(COMPANY.name)}">`
      : `<div class="company">${esc(COMPANY.name)}</div>`;
    const cube = `<img class="cube" src="${esc(cubeSrc)}" alt="">`;
    const approved = ['APPROVED', 'APPROVED_FINAL'].includes(String(s.status || '').toUpperCase());
    const now = new Date();
    return `<!doctype html><html lang="id"><head><meta charset="utf-8">
<title>${esc(s.ss_number || 'DSS')} - ${esc(s.title || 'Suggestion')}</title>
<style>
@page{size:A4 portrait;margin:14mm 14mm 17mm;
  @bottom-left{content:"${esc(COMPANY.docCode)} · Rev ${esc(COMPANY.rev)}";font:7.5pt Arial,sans-serif;color:#666}
  @bottom-right{content:"Halaman " counter(page) " dari " counter(pages);font:7.5pt Arial,sans-serif;color:#666}}
*{box-sizing:border-box}html,body{margin:0;padding:0}
body{font:9.5pt/1.42 Arial,Helvetica,sans-serif;color:#111;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.wm{position:fixed;left:0;right:0;top:44%;text-align:center;white-space:nowrap;transform:rotate(-30deg);font:800 46pt Arial,sans-serif;color:rgba(20,40,70,.05);z-index:-1;letter-spacing:3pt}
table{border-collapse:collapse;width:100%}tr,figure,.nobreak{break-inside:avoid}
.hdr{border:1.4pt solid #111;margin-bottom:3mm}.hdr td{border:1pt solid #111;padding:2.4mm 3mm;vertical-align:middle}
.hdr .c1{width:31%}.hdr .c2{text-align:center}.hdr .c3{width:29%;font-size:8pt;line-height:1.55}
.brand{display:flex;align-items:center;gap:2.5mm}.cube{width:11mm;height:11mm;object-fit:contain}.logo{max-height:12mm;max-width:100%}
.company{font-weight:800;font-size:10.5pt;line-height:1.2;color:#0b7285}.unit{font-size:7.5pt;color:#555;margin-top:.6mm}
.title{font-weight:800;font-size:12pt;letter-spacing:.3pt;text-transform:uppercase;line-height:1.25}.sub{font-size:8pt;color:#444;margin-top:1mm}
.c3 div{display:flex;justify-content:space-between;gap:3mm}.c3 b{font-weight:700}
h2.sec{margin:4mm 0 0;padding:1.5mm 3mm;background:#e6ecf2;border:1pt solid #111;border-bottom:0;font-size:9pt;font-weight:800;letter-spacing:.3pt;text-transform:uppercase;break-after:avoid}
table.grid{border:1pt solid #111;font-size:9.3pt}
table.grid th,table.grid td{border:.6pt solid #555;padding:1.7mm 2.5mm;vertical-align:top;text-align:left}
table.grid th{width:21%;background:#f5f7f9;font-weight:700;font-size:8.8pt}
table.grid.ind th{width:auto;text-align:center;font-size:8.3pt}table.grid.ind td{text-align:center}table.grid.ind td.l{text-align:left}
.ph{border:1pt solid #111}.ph td{width:50%;vertical-align:top;padding:2mm 2.5mm;border:.6pt solid #555}.ph h4{margin:0 0 1.5mm;font-size:8.5pt;text-align:center;letter-spacing:.5pt}
figure{margin:0 0 2mm;text-align:center}figure img{max-width:100%;max-height:60mm;object-fit:contain;border:.5pt solid #bbb}figcaption{font-size:7pt;color:#666;margin-top:.5mm;word-break:break-all}
.nophoto{text-align:center;color:#888;font-size:8.5pt;padding:8mm 0}
.signwrap{break-inside:avoid;margin-top:4mm}
table.sign{border:1pt solid #111}table.sign td.sig{width:25%;border:.6pt solid #555;padding:0;vertical-align:top;text-align:center;font-size:8.5pt}
.sig-role{background:#e6ecf2;font-weight:800;padding:1.4mm;border-bottom:.6pt solid #555;font-size:8.5pt}
.sig-pool{font-size:7pt;color:#777;padding:0 2mm 1.5mm}
.sig-state{font-size:7.2pt;font-weight:700;color:#444;padding-top:1.2mm;letter-spacing:.3pt}
.sig-space{height:19mm;display:flex;align-items:center;justify-content:center;color:#777;font-size:7.5pt;padding:0 2mm}
.sig-name{font-weight:700;border-top:.6pt dotted #555;margin:0 3mm;padding-top:1mm;min-height:5mm;font-size:8.6pt}
.sig-meta{font-size:7.6pt;color:#333;padding:1mm 2mm}.sig-note{font-size:7.4pt;color:#333;padding:0 2mm 1.5mm;text-align:left}
td.sig.skip{background:#f6f7f8;color:#666}
.foot{margin-top:4mm;font-size:7.5pt;color:#666;border-top:.6pt solid #999;padding-top:1.5mm}
@media screen{body{background:#e9edf1;padding:12mm 0}.page{width:210mm;margin:0 auto;background:#fff;padding:14mm;box-shadow:0 8px 30px #0003}.wm{display:none}}
</style></head><body>
${approved ? '' : `<div class="wm">${s.status === 'DRAFT' ? 'DRAFT' : 'BELUM DISETUJUI'}</div>`}
<div class="page">
<table class="hdr"><tr>
  <td class="c1"><div class="brand">${logoSrc ? '' : cube}<div>${logo}<div class="unit">${esc(COMPANY.unit)} · Digital System Suggestion</div></div></div></td>
  <td class="c2"><div class="title">Formulir Usulan Improvement<br>(Sumbang Saran)</div><div class="sub">Digital System Suggestion &amp; Improvement System</div></td>
  <td class="c3"><div><span>No. SS</span><b>${esc(s.ss_number || '—')}</b></div><div><span>Tanggal</span><b>${fmtDate(s.submitted_at || s.created_at)}</b></div><div><span>Status</span><b>${esc(statusLabel(s.status))}</b></div></td>
</tr></table>

<h2 class="sec">A. Identitas Usulan</h2>
<table class="grid">
  ${full('Judul Usulan', `<b>${val(s.title)}</b>`)}
  ${row('Pengusul', val(s.submitter_name), 'Departemen', val(s.department_name))}
  ${row('Kategori', val(s.category_name), 'Lokasi / Mesin', val(d.location_machine))}
  ${full('Kontributor', contributors)}
  ${full('Aspek Improvement', aspects)}
</table>

<h2 class="sec">B. Kondisi Sebelum Improvement</h2>
<table class="grid">
  ${full('Kondisi / Masalah', val(s.condition_before))}
  ${full('Risiko Sebelum', val(d.risk_before))}
  ${full('Proses Kerja Sebelum', val(d.work_process_before))}
</table>

<h2 class="sec">C. Tindakan Improvement</h2>
<table class="grid">
  ${full('Tindakan Improvement', val(s.improvement_action))}
  ${full('Proses Kerja Sesudah', val(d.work_process_after))}
</table>

<h2 class="sec">D. Hasil dan Manfaat</h2>
<table class="grid">
  ${full('Hasil Sesudah', val(s.result_after))}
  ${full('Risiko Berkurang', val(d.risk_reduced))}
  ${full('Manfaat yang Diharapkan', val(s.expected_benefit))}
  ${full('Manfaat Aktual', val(s.actual_benefit))}
</table>

<h2 class="sec">E. Perbandingan Hasil / Indikator</h2>
<table class="grid ind"><thead><tr><th style="width:5%">No</th><th>Indikator</th><th style="width:9%">Satuan</th><th style="width:12%">Sebelum</th><th style="width:12%">Sesudah</th><th style="width:12%">Selisih</th><th style="width:14%">PIC</th><th style="width:13%">Tanggal</th></tr></thead><tbody>
${indicators.length ? indicators.map((x, i) => `<tr><td>${i + 1}</td><td class="l">${val(x.indicator_name)}</td><td>${val(x.unit)}</td><td>${val(x.before_value)}</td><td>${val(x.after_value)}</td><td>${val(x.saving_value)}</td><td>${val(x.pic)}</td><td>${x.measured_at ? fmtShort(x.measured_at) : '—'}</td></tr>`).join('') : '<tr><td colspan="8">Tidak ada indikator.</td></tr>'}
</tbody></table>

<h2 class="sec">F. Dokumentasi Before – After</h2>
<table class="ph"><tr><td><h4>BEFORE</h4>${photoCol('BEFORE')}</td><td><h4>AFTER</h4>${photoCol('AFTER')}</td></tr></table>
${others.length ? `<div style="font-size:8pt;margin-top:1.5mm">Lampiran lain: ${others.map(f => esc(f.original_name)).join(', ')}</div>` : ''}

<div class="signwrap">
<h2 class="sec">G. Persetujuan</h2>
<table class="sign"><tr>
  <td class="sig"><div class="sig-role">Pengusul</div><div class="sig-state">DIAJUKAN</div><div class="sig-space"></div><div class="sig-name">${esc(s.submitter_name || '')}</div><div class="sig-meta">Tanggal: ${fmtDate(s.submitted_at || s.created_at)}</div></td>
  ${LEVELS.map(([lv, label]) => stageCell(lv, label, s, stages, historyAvailable)).join('')}
</tr></table>
</div>
<div class="foot">Dokumen dihasilkan oleh sistem DSS pada ${now.toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' })} ${now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}${user ? ' oleh ' + esc(user.full_name || user.username || '') : ''}. ${approved ? '' : 'Dokumen ini belum berstatus Disetujui.'}<br><b>DSS · DOKUMEN RESMI</b> — Sumber: <a href="https://edukasie.github.io/DSS-IFM/">https://edukasie.github.io/DSS-IFM/</a></div>
</div></body></html>`;
  }

  const waitImages = w => Promise.race([
    Promise.all([...w.document.images].map(i => i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; }))),
    new Promise(r => setTimeout(r, 4000))
  ]);

  function printViaIframe(html) {
    const f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    f.onload = () => { f.contentWindow.focus(); f.contentWindow.print(); setTimeout(() => f.remove(), 60000); };
    document.body.appendChild(f); f.srcdoc = html;
  }

  async function openPdf(id) {
    // window.open harus dipanggil langsung dari klik agar tidak diblokir popup blocker.
    const w = window.open('', '_blank');
    if (w) w.document.write('<title>Menyiapkan dokumen…</title><body style="font:15px Arial;padding:28px;color:#333">Menyiapkan dokumen resmi…</body>');
    try {
      const html = buildHtml(await loadData(id), window.DSSApp.user());
      if (w && !w.closed) {
        w.document.open(); w.document.write(html); w.document.close();
        await waitImages(w); await new Promise(r => setTimeout(r, 250));
        w.focus(); w.print();
      } else printViaIframe(html);
    } catch (error) {
      if (w) w.close();
      alert('Gagal menyiapkan dokumen: ' + error.message);
    }
  }

  // Pastikan hanya ada satu tombol export per baris: buang tombol export/cetak lain yang bukan milik modul ini.
  function tidyRowButtons() {
    const tbody = document.getElementById('suggestionTableBody');
    if (!tbody) return;
    tbody.querySelectorAll('tr > td:last-child').forEach(cell => {
      cell.querySelectorAll('button, a').forEach(el => {
        if (el.hasAttribute('data-export')) { if (el.textContent.trim() === 'PDF') el.textContent = 'Export PDF'; return; }
        if (el.matches('[data-detail], [data-edit], [data-delete]')) return;
        if (/export|pdf|cetak|print/i.test(el.textContent)) el.remove();
      });
    });
  }
  const tbodyEl = document.getElementById('suggestionTableBody');
  if (tbodyEl) { new MutationObserver(tidyRowButtons).observe(tbodyEl, { childList: true, subtree: true }); tidyRowButtons(); }

  window.DSSExport = { openPdf, buildHtml, loadData };
})();
