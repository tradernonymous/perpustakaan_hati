import type { Metadata } from "next";
import { cookies } from "next/headers";
import { isAdminRequest } from "@/src/server/auth";
import { getConsentStore } from "@/src/server/instance";
import type { ConsentRecord, ConsentStatus } from "@/src/server/consent-store";

export const metadata: Metadata = { title: "Garis persetujuan, Perpustakaan Hati", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const STATUS_LABEL: Record<ConsentStatus, string> = {
  shortlisted: "Disenarai pendek",
  contacted: "Sudah dihubungi",
  approved: "Diluluskan",
  declined: "Ditolak",
  withdrawn: "Ditarik balik",
};

const STATUS_TONE: Record<ConsentStatus, string> = {
  shortlisted: "border-line bg-surface-soft text-fg-muted",
  contacted: "border-gold-deep bg-surface-soft text-gold-ink",
  approved: "border-green-700 bg-surface-soft text-green-800",
  declined: "border-line bg-surface-soft text-fg-muted line-through",
  withdrawn: "border-red-800 bg-surface-soft text-red-800",
};

const input = "min-h-tap w-full rounded border border-line bg-surface px-3";

function Actions({ record }: { record: ConsentRecord }) {
  const action = `/api/consent/${record.id}`;
  return (
    <div className="flex flex-wrap items-end gap-2">
      {(record.status === "shortlisted" || record.status === "contacted") && (
        <>
          <form action={action} method="post" className="inline">
            <input type="hidden" name="status" value="contacted" />
            <button type="submit" className="btn-ghost min-h-tap px-3">Tandakan sudah dihubungi</button>
          </form>
          <form action={action} method="post" className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="status" value="approved" />
            <label className="grid gap-1 text-sm text-fg-muted">
              Teks atribusi
              <input
                className={input}
                name="attribution_text"
                defaultValue={record.attribution_text ?? `${record.writer} di Threads`}
                required
              />
            </label>
            <button type="submit" className="btn-ghost min-h-tap px-3">Lulus & terbit</button>
          </form>
          <form action={action} method="post" className="inline">
            <input type="hidden" name="status" value="declined" />
            <button type="submit" className="btn-ghost min-h-tap px-3">Tolak</button>
          </form>
        </>
      )}
      {record.status === "approved" && (
        <form action={action} method="post" className="inline">
          <input type="hidden" name="status" value="withdrawn" />
          <button type="submit" className="btn-ghost min-h-tap px-3">Tarik balik persetujuan</button>
        </form>
      )}
      {(record.status === "declined" || record.status === "withdrawn") && (
        <form action={action} method="post" className="inline">
          <input type="hidden" name="status" value="shortlisted" />
          <button type="submit" className="btn-ghost min-h-tap px-3">Buka semula</button>
        </form>
      )}
    </div>
  );
}

/**
 * /admin/consent — the private Suara Pembaca consent queue.
 * Shortlist a quote, record who to contact, approve with the exact
 * attribution, or withdraw. Only approved rows reach the homepage.
 */
export default async function ConsentPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const jar = await cookies();
  const request = new Request("http://local/admin/consent", { headers: { cookie: jar.toString() } });
  const signedIn = isAdminRequest(request, process.env.ADMIN_TOKEN);

  if (!signedIn) {
    return (
      <main className="ph-daylight mx-auto flex min-h-screen max-w-reading flex-col justify-center gap-6 px-5 py-16">
        <p className="ph-kicker">Perpustakaan Hati</p>
        <h1 className="font-display text-3xl text-fg">Masuk ke admin</h1>
        <p className="text-fg-muted">
          Garis persetujuan Suara Pembaca adalah rekod peribadi. Masuk dengan Facebook atau kata laluan admin di{" "}
          <a className="underline" href="/admin">halaman admin</a> terlebih dahulu.
        </p>
      </main>
    );
  }

  const params = await searchParams;
  const feedback = params.gagal
    ? { tone: "text-red-800", text: "Gagal menyimpan — semak medan yang diperlukan." }
    : params.disimpan
      ? { tone: "text-green-800", text: "Disimpan." }
      : null;
  const records = getConsentStore().list();

  return (
    <main className="ph-daylight mx-auto flex min-h-screen max-w-reading flex-col gap-6 px-5 py-16">
      <p className="ph-kicker">Perpustakaan Hati</p>
      <h1 className="font-display text-3xl text-fg">Garis persetujuan Suara Pembaca</h1>
      <p className="text-fg-muted">
        Maklum balas peribadi untuk disenarai pendek, dihubungi, dan direkodkan persetujuannya.
        Hanya petikan yang <strong>diluluskan</strong> akan diterbitkan di laman utama; tarik balik menyingkirkannya serta-merta.
      </p>
      <a href="/admin" className="text-sm underline">← Kembali ke admin</a>

      {feedback && <p className={`text-sm ${feedback.tone}`}>{feedback.text}</p>}

      <section className="ph-card grid gap-3 p-4">
        <h2 className="font-display text-xl text-fg">Cawangan baharu</h2>
        <form action="/api/consent" method="post" className="grid gap-3">
          <label className="grid gap-1 text-sm text-fg-muted">
            Petikan (quote) *
            <textarea className={input} name="quote" rows={3} required />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-sm text-fg-muted">
              Penulis (handle/nama) *
              <input className={input} name="writer" placeholder="@contoh" required />
            </label>
            <label className="grid gap-1 text-sm text-fg-muted">
              Cara menghubungi (DM Threads, e-mel…)
              <input className={input} name="writer_contact" placeholder="@contoh" />
            </label>
          </div>
          <label className="grid gap-1 text-sm text-fg-muted">
            Pautan sumber
            <input className={input} name="source_url" type="url" placeholder="https://www.threads.com/…" />
          </label>
          <label className="grid gap-1 text-sm text-fg-muted">
            Nota dalaman
            <input className={input} name="notes" />
          </label>
          <div>
            <button type="submit" className="btn-ghost min-h-tap px-4">Tambah ke senarai pendek</button>
          </div>
        </form>
      </section>

      <section className="grid gap-4">
        <h2 className="font-display text-xl text-fg">Rekod ({records.length})</h2>
        {records.map((record) => (
          <article key={record.id} className="ph-card grid gap-3 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className={`rounded-full border px-3 py-1 text-xs font-semibold ${STATUS_TONE[record.status]}`}>
                {STATUS_LABEL[record.status]}
              </span>
              <span className="text-xs text-fg-muted">
                Diminta {record.requested_at.slice(0, 10)}
                {record.decided_at && ` · Diputuskan ${record.decided_at.slice(0, 10)}`}
              </span>
            </div>
            <blockquote className="text-fg">“{record.quote}”</blockquote>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-fg-muted">
              <span>Penulis: <strong className="text-fg">{record.writer}</strong></span>
              <span>Hubungi: {record.writer_contact || "—"}</span>
              {record.source_url && (
                <a className="underline" href={record.source_url} target="_blank" rel="noopener noreferrer">
                  Sumber ↗
                </a>
              )}
            </div>
            {record.attribution_text && (
              <p className="text-sm text-fg-muted">Atribusi: <em>{record.attribution_text}</em></p>
            )}
            {record.notes && <p className="text-sm text-fg-muted">Nota: {record.notes}</p>}
            <Actions record={record} />
          </article>
        ))}
      </section>
    </main>
  );
}