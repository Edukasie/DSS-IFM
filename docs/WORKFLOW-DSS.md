# Workflow Approval DSS — Desain & Kontrak Backend

## 1. Keputusan
1. Alur normal: **KaSie → Supervisor → Manager**.
2. Jika pengusul **KaSie**: tahap KaSie **dilewati**, langsung **Supervisor → Manager**.
3. Penugasan approver: **beberapa orang per level per departemen**, **salah satu cukup** untuk meloloskan tahap.

## 2. Aturan
| Topik | Aturan |
|---|---|
| Departemen approver | Departemen pengusul (`submissions.department_id`). |
| Saat submit | Hitung tahap aktif (buang KaSie bila pengusul role LEADER; catat sebagai `SKIPPED` untuk jejak audit). **Tolak submit** bila ada tahap aktif tanpa approver: "Approver level X di departemen Y belum ditetapkan". |
| Giliran | Hanya satu tahap `PENDING`; tahap berikutnya `WAITING` sampai tahap sebelumnya `APPROVED`. |
| Approve | Satu approver dari pool cukup. Tahap jadi `APPROVED`, simpan `decided_by` + `decided_at`. Approver lain di level itu langsung `can_decide=false`. Tahap terakhir (Manager) approve → submission `APPROVED`. |
| Revisi | Satu approver meminta revisi (catatan wajib) → submission `REVISION_REQUESTED`, kembali ke pengusul. Setelah diedit dan diajukan ulang, semua tahap **diulang dari awal** (histori lama tetap tersimpan). |
| Tolak | Satu approver menolak (catatan wajib) → submission `REJECTED` (final). |
| Pengusul | Tidak boleh memproses suggestion miliknya sendiri, termasuk bila ia ADMIN atau ada di pool. |
| ADMIN | Boleh ditugaskan sebagai approver (sudah didukung UI: role ADMIN eligible). |
| Pool | Dihitung **saat keputusan** dari `approval_assignments` aktif. Karyawan nonaktif otomatis keluar pool. Bila pool kosong saat tahap berjalan, tahap tetap `PENDING` dan ADMIN diberi peringatan. |
| Balapan | Dua approver menekan bersamaan: hanya satu menang. Pakai `UPDATE ... WHERE decision='PENDING'` dan cek `rowcount == 1`; yang kalah mendapat HTTP 409 "Tahap ini sudah diputuskan oleh X". |

## 3. Data (sesuaikan dengan skema yang ada)
```sql
-- Penugasan: banyak user per (department, level). HAPUS unique lama (department_id, approval_level).
approval_assignments(id, department_id, approval_level, user_id, is_active, created_at,
                     UNIQUE (department_id, approval_level, user_id))

-- Satu baris per tahap per pengajuan (bukan per orang):
submission_approvals(id, submission_id, round, approval_level, sequence,
                     decision,        -- WAITING | PENDING | APPROVED | REVISION | REJECTED | SKIPPED
                     decided_by NULL, decided_at NULL, note NULL)
```
`round` naik 1 setiap pengajuan ulang setelah revisi.

## 4. Logika inti (referensi)
```python
LEVELS = ["LEADER", "SUPERVISOR", "MANAGER"]

def build_stages(submitter):
    stages = []
    for seq, level in enumerate(LEVELS, 1):
        if level == "LEADER" and submitter.role == "LEADER":
            stages.append(dict(level=level, sequence=seq, decision="SKIPPED", note="Pengusul adalah KaSie"))
        else:
            stages.append(dict(level=level, sequence=seq, decision="WAITING"))
    first = next(s for s in stages if s["decision"] == "WAITING")
    first["decision"] = "PENDING"
    return stages

def can_decide(user, stage, submission):
    return (stage.decision == "PENDING"
            and user.id != submission.submitted_by
            and user.id in pool(submission.department_id, stage.level))  # assignments aktif

def decide(user, submission_id, decision, note):
    # dalam satu transaksi
    stage = current_pending_stage(submission_id)
    if not can_decide(user, stage, submission): abort(403)
    if decision in ("REVISION", "REJECTED") and not note: abort(400, "Catatan wajib")
    n = update_stage(stage.id, decision, user.id, note, where_decision="PENDING")
    if n != 1: abort(409, "Tahap ini sudah diputuskan")
    if decision == "APPROVED":
        nxt = next_waiting_stage(submission_id)
        if nxt: set_pending(nxt) ; submission.status = "IN_APPROVAL"
        else:   submission.status = "APPROVED"
    elif decision == "REVISION": submission.status = "REVISION_REQUESTED"
    else:                        submission.status = "REJECTED"
```

## 5. Kontrak API
| Endpoint | Perubahan |
|---|---|
| `GET /approvals/assignments` | `assignments[]` berisi `id, department_id, approval_level, user_id, full_name, approval_label`. Boleh banyak baris per (department, level). |
| `POST /approvals/assignments` | **Baru** `{department_id, approval_level, user_id}` → menambah approver. 409 bila sudah ada. Validasi: role user = level atau ADMIN, karyawan aktif, departemen sama. (`PUT` lama yang menimpa satu approver dihentikan.) |
| `DELETE /approvals/assignments?department_id=&approval_level=&user_id=` | **Baru** menghapus satu approver. Boleh ditolak bila akan mengosongkan level yang sedang dipakai suggestion `IN_APPROVAL`. |
| `GET /approvals` | Tiap baris tambah: `submitter_role`, `stages[]` = `{level, decision, decided_by_name, note, approvers:[{full_name}]}` (tahap KaSie berstatus `SKIPPED` bila pengusul KaSie), dan `can_decide` sesuai aturan di atas. |
| `POST /approvals/<submission_id>/decision` | Tetap; tambah respons 409 untuk balapan. |
| `POST /suggestions/<id>/submit` | Tambah validasi "semua tahap aktif punya approver". |

Frontend v36 sudah memakai kontrak ini: bila `stages` tidak dikirim, frontend memakai `submitter_role === 'LEADER'` untuk menandai KaSie dilewati.

## 6. Daftar uji
1. Pengusul biasa → KaSie, lalu Supervisor, lalu Manager → `APPROVED`.
2. Pengusul KaSie → tahap KaSie `SKIPPED`, mulai dari Supervisor.
3. Level punya 3 approver → satu approve → dua lainnya tidak bisa memproses lagi.
4. Dua approver menekan Approve bersamaan → satu sukses, satu 409.
5. Pengusul (juga ADMIN) tidak bisa memproses milik sendiri.
6. Submit ditolak bila ada level tanpa approver.
7. Revisi → pengusul edit dan ajukan ulang → tahap mulai dari awal (round+1).
8. Hapus approver terakhir saat ada suggestion menunggu → ditolak atau diberi peringatan.
