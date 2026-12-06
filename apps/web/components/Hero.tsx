import { TipsFlipbook } from "./TipsFlipbook";
import { hasTipsArtwork } from "@/src/server/tips-artwork";
import { HeroOrbitClient } from "./HeroOrbitClient";
import { PointerParallax } from "./PointerParallax";
import styles from "./HeroVoid.module.css";

export function Hero() {
  return (
    <>
      <section id="atas" aria-labelledby="hero-heading" className={`${styles.stage} ph-scroll-hero-out`}>
        <PointerParallax className="min-w-0">
          <div className={`${styles.content} ph-parallax-layer`}>
            <h1 id="hero-heading" className={styles.headline}>
              <span className="ph-glitch" data-text="Ruang untuk pulih.">Ruang untuk pulih.</span>
            </h1>
            <p className={styles.subline}>
              Tulisan tentang hubungan dan pemulihan diri, dalam Bahasa Melayu yang dekat di hati.
            </p>
            <div className={styles.actions}>
              <a href="/beli/poket" className="ph-cta ph-cta-holo inline-flex items-center justify-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4">
                <span>Beli Edisi Poket · RM 9</span>
              </a>
              <a href="#percuma" className="btn-ghost inline-flex items-center justify-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4">
                Baca percuma
              </a>
            </div>
            <ul className={styles.chips} aria-label="Ringkasan Edisi Poket">
              <li><b>RM 9</b> sekali bayar</li>
              <li><b>15–25</b> muka surat</li>
            </ul>
          </div>
        </PointerParallax>
        <figure className={styles.exhibit}>
          <div className={styles.canvasLayer}><HeroOrbitClient /></div>
          <figcaption className={styles.caption}><span>Rajah 01</span>Orbit koleksi</figcaption>
        </figure>
      </section>
      <section id="percuma" aria-labelledby="percuma-heading" className="px-4 py-8 sm:px-5 sm:py-14">
        <div className="mx-auto mb-6 max-w-reading text-center">
          <h2 id="percuma-heading" className="ph-title font-display text-4xl">Tips Psikologi Suami Isteri</h2>
          <p className="mt-2 text-fg-muted">Selak buku percuma. Beli Edisi Poket untuk koleksi PDF penuh.</p>
        </div>
        <TipsFlipbook artwork={hasTipsArtwork()} signup={
          <div className="mx-auto grid w-full max-w-md gap-3 text-center">
            <a href="/beli/poket" className="ph-cta min-h-tap w-full justify-center">Beli Edisi Poket · RM 9</a>
            <a href="/pustaka" className="inline-flex min-h-tap items-center justify-center text-sm text-fg-healing underline">Buka Pustaka Saya</a>
          </div>
        } />
      </section>
    </>
  );
}
