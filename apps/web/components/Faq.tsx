"use client";

import { useId, useState } from "react";
import { FAQS } from "@/src/content";

/**
 * Disclosure rows. grid-template-rows 0fr -> 1fr gives a real height tween
 * with no JS measuring (transitions.dev accordion); reduced motion collapses
 * it through --motion-* tokens. One open at a time, like a native accordion.
 */
export function Faq() {
  const [open, setOpen] = useState<number | null>(null);
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");

  const ld = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: FAQS.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
  };

  return (
    <div className="mx-auto flex max-w-reading flex-col gap-3">
      {FAQS.map((f, i) => {
        const expanded = open === i;
        const panelId = `${uid}-panel-${i}`;
        const headId = `${uid}-head-${i}`;
        return (
          <div key={f.q} className="ph-lux ph-card ph-faq p-4" data-open={expanded}>
            <h3 className="m-0">
              <button
                type="button"
                id={headId}
                aria-expanded={expanded}
                aria-controls={panelId}
                onClick={() => setOpen(expanded ? null : i)}
                className="flex min-h-tap w-full cursor-pointer items-center justify-between gap-4 bg-transparent p-0 text-left font-display text-lg text-fg"
              >
                {f.q}
                <span aria-hidden="true" className="ph-faq-mark shrink-0">+</span>
              </button>
            </h3>
            <div id={panelId} role="region" aria-labelledby={headId} className="ph-faq-panel">
              <div className="ph-faq-inner">
                <p className="ph-faq-answer mt-2 text-fg">{f.a}</p>
              </div>
            </div>
          </div>
        );
      })}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, "\\u003c") }} />
    </div>
  );
}
