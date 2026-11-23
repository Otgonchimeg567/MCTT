import { products as copyMn } from "@/lib/content";
import type { Product } from "@/lib/types";
import { getT } from "@/lib/i18n/server";
import type { T } from "@/lib/i18n/core";
import { Container } from "@/components/layout/Container";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { Button } from "@/components/ui/Button";
import { FeatureCard } from "@/components/cards/FeatureCard";
import { PreviewPanel } from "@/components/cards/preview/PreviewPanel";
import { StatProgress } from "@/components/cards/preview/StatProgress";
import { InfoRows } from "@/components/cards/preview/InfoRows";
import { requestHref } from "@/lib/request";

function GradePreview({ product, t }: { product: Product; t: T }) {
  return (
    <PreviewPanel label={product.grade}>
      <StatProgress value={product.purityLabel} unit="CaF₂" percent={product.purityPercent} />
      <div className="pt-4">
        <InfoRows rows={[{ label: t("Хэрэглээ"), value: t(product.usage) }]} />
      </div>
    </PreviewPanel>
  );
}

/** Product cards come from the database (see lib/server/products.ts); their Mongolian text is looked up in the dictionary. */
export async function ProductsSection({ products }: { products: Product[] }) {
  const t = await getT();
  const copy = t.obj(copyMn);
  return (
    <section id="products" className="scroll-mt-6 border-t border-line py-16 sm:py-24">
      <Container>
        <SectionHeader index={3} tag={copy.tag} title={copy.title} description={copy.description} />

        <div data-reveal-stagger className="grid gap-6 pt-10 md:grid-cols-2 lg:grid-cols-3">
          {products.map((product) => (
            <FeatureCard
              key={product.id}
              title={t(product.name)}
              description={t(product.description)}
              // Opens the request form with this grade already chosen (connects card → request).
              action={{ label: t("Үнийн санал"), href: requestHref(product.id) }}
              previewTone={product.highlighted ? "dark" : "light"}
              badge={product.highlighted ? t("Онцлох") : undefined}
              actionVariant={product.highlighted ? "primary" : "outline"}
              preview={<GradePreview product={product} t={t} />}
              featured={product.highlighted}
            />
          ))}

          <FeatureCard
            variant="action"
            title={t("Худалдан авах хүсэлт")}
            description={t("Монгол, англи, хятад хэлээр хүсэлтээ илгээх боломжтой.")}
            action={{ label: t("Хүсэлт илгээх"), href: "#request" }}
            preview={
              <PreviewPanel label={t("ХҮСЭЛТ")}>
                <InfoRows rows={copy.requestRows} spaced />
                <div className="pt-3.5">
                  <Button href="#request" tabIndex={-1} aria-hidden>
                    {t("Илгээх")}
                  </Button>
                </div>
              </PreviewPanel>
            }
          />
        </div>
      </Container>
    </section>
  );
}
