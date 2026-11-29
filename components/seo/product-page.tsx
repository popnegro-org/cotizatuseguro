import Link from "next/link";
import Image from "next/image";
import type { ProductSeo } from "../../content/site";
import { SITE_URL, products } from "../../content/site";
import { Breadcrumb } from "./breadcrumb";
import { CtaQuote } from "./cta-quote";
import { JsonLd, breadcrumbList, serviceSchema, webPageSchema } from "./json-ld";
import { SiteChrome } from "./site-chrome";

const coverageImages: Record<string, { src: string; alt: string }> = {
  auto: {
    src: "https://images.unsplash.com/photo-1629897874832-a2e2f0d3715d?auto=format&fit=crop&w=900&q=80",
    alt: "Automóvil moderno estacionado en un entorno urbano"
  },
  moto: {
    src: "https://images.unsplash.com/photo-1565180925472-a983b99bd6f5?auto=format&fit=crop&w=900&q=80",
    alt: "Motociclista circulando por una calle urbana"
  },
  hogar: {
    src: "https://images.unsplash.com/photo-1758565811176-ccd94357a844?auto=format&fit=crop&w=900&q=80",
    alt: "Interior de una vivienda contemporánea y luminosa"
  },
  consorcio: {
    src: "https://images.unsplash.com/photo-1551361415-69c87624334f?auto=format&fit=crop&w=900&q=80",
    alt: "Edificio residencial moderno"
  },
  bicicleta: {
    src: "https://images.unsplash.com/photo-1580194685241-2d7718de3b95?auto=format&fit=crop&w=900&q=80",
    alt: "Ciclista circulando por una ciudad"
  },
  "caucion-alquiler": {
    src: "https://images.unsplash.com/photo-1722487631997-cf1e0f92c2c4?auto=format&fit=crop&w=900&q=80",
    alt: "Llaves de acceso a una vivienda"
  }
};

export function ProductPageView({ product }: { product: ProductSeo }) {
  const path = `/seguros/${product.slug}`;
  const crumbs = [
    { href: "/", label: "Inicio" },
    { href: "/seguros-en-mendoza", label: "Seguros en Mendoza" },
    { label: product.shortTitle }
  ];

  const schemas = [
    webPageSchema({
      siteUrl: SITE_URL,
      path,
      name: product.title,
      description: product.metaDescription
    }),
    serviceSchema({
      siteUrl: SITE_URL,
      name: product.title,
      description: product.metaDescription,
      path,
      serviceType: product.title
    }),
    breadcrumbList(
      [
        { name: "Inicio", path: "/" },
        { name: "Seguros en Mendoza", path: "/seguros-en-mendoza" },
        { name: product.shortTitle, path }
      ],
      SITE_URL
    )
  ];

  const otherProducts = products.filter((p) => p.slug !== product.slug);

  return (
    <SiteChrome activePath={path}>
      <JsonLd data={schemas} />
      <section className="seo-hero">
        <div className="container seo-hero-inner">
          <Breadcrumb items={crumbs} />
          <p className="seo-kicker">Seguro · Mendoza</p>
          <h1>{product.h1}</h1>
          <p className="seo-lead">{product.intro}</p>
          <div className="seo-actions">
            <CtaQuote product={product.formId} />
            <Link className="button-secondary" href="/seguros-en-mendoza">
              Ver todos los seguros
            </Link>
          </div>
        </div>
      </section>

      <section className="section seo-section">
        <div className="container seo-grid">
          <div>
            <h2>Qué información se revisa</h2>
            <ul className="seo-list">
              {product.benefits.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
            <p className="seo-note">
              La solicitud no constituye una póliza ni confirma cobertura. La aseguradora
              determina la aceptación, los límites, las franquicias y las exclusiones.
            </p>
          </div>
          <aside className="seo-aside">
            <h2>Solicitá una cotización</h2>
            <p>
              Completá los datos del formulario para iniciar una consulta sobre
              {" "}{product.shortTitle.toLowerCase()}. La información adicional y
              las condiciones dependen de la evaluación de la aseguradora.
            </p>
            <CtaQuote product={product.formId} label="Ir a cotizar" />
          </aside>
        </div>
      </section>

      {product.faqs.length > 0 ? (
        <section className="section seo-section seo-faq">
          <div className="container">
            <h2>Preguntas frecuentes</h2>
            <div className="seo-faq-list">
              {product.faqs.map((faq) => (
                <details key={faq.q} className="seo-faq-item">
                  <summary>{faq.q}</summary>
                  <p>{faq.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>
      ) : null}

      <section className="section seo-section seo-other-coverages">
        <div className="container">
          <div className="seo-other-coverages-heading">
            <div>
              <p className="seo-kicker">MÁS OPCIONES</p>
              <h2>Otras coberturas</h2>
            </div>
            <Link href="/seguros-en-mendoza" className="seo-other-coverages-all">
              Ver todos los seguros <span aria-hidden="true">→</span>
            </Link>
          </div>
          <ul className="seo-coverage-grid">
            {otherProducts.map((p) => {
              const image = coverageImages[p.slug];
              return (
                <li className="seo-coverage-card" key={p.slug}>
                  <Link href={`/seguros/${p.slug}`} aria-label={`Conocer seguro de ${p.shortTitle}`}>
                    <div className="seo-coverage-image">
                      {image ? (
                        <Image
                          src={image.src}
                          alt={image.alt}
                          fill
                          sizes="(max-width: 600px) 100vw, (max-width: 960px) 50vw, 33vw"
                          loading="lazy"
                        />
                      ) : null}
                    </div>
                    <div className="seo-coverage-content">
                      <span className="seo-coverage-category">{p.category}</span>
                      <strong>{p.shortTitle}</strong>
                      <span className="seo-coverage-description">{p.landingShortDescription}</span>
                      <span className="seo-coverage-link">Conocer cobertura <span aria-hidden="true">↗</span></span>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      </section>
    </SiteChrome>
  );
}
