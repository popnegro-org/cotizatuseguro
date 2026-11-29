"use client";

import Image from "next/image";
import { useRef } from "react";
import { QuoteForm, type QuoteFormHandle } from "../components/quote-form";
import { SiteFooter, SiteHeader } from "../components/site-navigation";
import { useAnalyticsConsent } from "../components/consent-provider";
import { products, type FormProductId } from "../content/site";
import { track } from "../lib/analytics";

const productImages: Record<FormProductId, { src: string; alt: string }> = {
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
  caucion_alquiler: {
    src: "https://images.unsplash.com/photo-1722487631997-cf1e0f92c2c4?auto=format&fit=crop&w=900&q=80",
    alt: "Llaves de acceso a una vivienda"
  }
};

const landingProducts = products.map((product) => ({
  id: product.formId,
  title: product.landingTitle,
  description: product.landingShortDescription,
  category: product.category,
  image: productImages[product.formId]
}));

const companies = [
  "Triunfo",
  "Mercantil Andina",
  "Allianz",
  "Sancor",
  "San Cristóbal",
  "Galicia",
  "Rivadavia",
  "HY Broker de Seguros"
];

export default function Home() {
  const quoteRef = useRef<QuoteFormHandle>(null);
  const { bannerVisible, accept, reject } = useAnalyticsConsent();

  function chooseProduct(product: FormProductId) {
    quoteRef.current?.selectProduct(product);
  }

  return (
    <>
      <SiteHeader
        activePath="/"
        quoteHref="#cotizar"
        onQuoteClick={() => track("cta_click", { cta_location: "header" })}
        onMobileQuoteClick={() => track("cta_click", { cta_location: "mobile_nav" })}
        onProductClick={chooseProduct}
      />

      {bannerVisible ? (
        <aside className="consent-banner" aria-label="Preferencias de privacidad">
          <p>
            Usamos medición del sitio. Las etiquetas solo se activan si aceptás.{" "}
            <a href="/privacidad">Más info</a>.
          </p>
          <div className="consent-actions">
            <button type="button" onClick={reject}>Rechazar</button>
            <button className="accept" type="button" onClick={accept}>Aceptar</button>
          </div>
        </aside>
      ) : null}

      <main id="contenido-principal">
        <section className="hero hero-redesign">
          <div className="container hero-grid hero-grid-redesign">
            <div className="hero-copy">
              <span className="eyebrow">ASESORAMIENTO EN SEGUROS · MENDOZA</span>
              <h1>Cotizá tu seguro con <span>asesoramiento personalizado.</span></h1>
              <p className="lead">
                Contame qué necesitás proteger. Revisamos tu solicitud y te contactamos para continuar.
              </p>
              <div className="hero-actions">
                <a className="button" href="#cotizar" onClick={() => track("cta_click", { cta_location: "hero" })}>
                  Solicitar cotización <span aria-hidden="true">→</span>
                </a>
                <a className="secondary" href="#seguros">Ver seguros</a>
              </div>
              <ol className="hero-proof" aria-label="Cómo funciona la solicitud">
                <li><strong>01</strong><span>Completás tus datos</span></li>
                <li><strong>02</strong><span>Revisamos opciones</span></li>
                <li><strong>03</strong><span>Te contactamos</span></li>
              </ol>
              <p className="hero-disclaimer">La solicitud no implica contratación ni garantiza la aceptación del riesgo.</p>
            </div>

            <div className="hero-form-shell">
              <div className="hero-form-heading">
                <span className="form-kicker">EMPEZÁ POR ACÁ</span>
                <strong>Solicitá tu cotización</strong>
                <span>Datos iniciales para comenzar.</span>
              </div>
              <QuoteForm ref={quoteRef} embedded />
            </div>
          </div>
        </section>

        <section className="section assurance-section assurance-section-redesign" id="aseguradoras">
          <div className="container">
            <div className="assurance-editorial">
              <div className="assurance-editorial-image">
                <Image
                  src="https://images.unsplash.com/photo-1565363887715-8884629e09ee?auto=format&fit=crop&w=1400&q=82"
                  alt="Edificio residencial contemporáneo con balcones y espacios luminosos"
                  fill
                  sizes="(max-width: 700px) 100vw, 40vw"
                  unoptimized
                  loading="lazy"
                />
              </div>
              <div className="assurance-editorial-copy">
                <span className="eyebrow">ASESORAMIENTO PERSONALIZADO</span>
                <h2>Alternativas según cada solicitud.</h2>
                <p>Analizamos los datos del riesgo y confirmamos las opciones disponibles para tu caso.</p>
                <h3>Compañías y operadores</h3>
                <ul className="company-strip" aria-label="Aseguradoras y operadores">
                  {companies.map((name) => <li className="company-chip" key={name}>{name}</li>)}
                </ul>
                <p className="assurance-disclaimer">
                  La disponibilidad depende del producto, la evaluación y las condiciones vigentes.
                </p>
              </div>
            </div>

            <div className="assurance-grid">
              <article className="assurance-card">
                <span aria-hidden="true">01</span>
                <h3>Evaluación del riesgo</h3>
                <p>Revisamos la información de tu solicitud.</p>
              </article>
              <article className="assurance-card">
                <span aria-hidden="true">02</span>
                <h3>Opciones disponibles</h3>
                <p>Confirmamos alternativas y condiciones.</p>
              </article>
              <article className="assurance-card">
                <span aria-hidden="true">03</span>
                <h3>Seguimiento directo</h3>
                <p>Continuás la conversación con el asesor.</p>
              </article>
            </div>
          </div>
        </section>

        <section className="section coverage-section-redesign" id="seguros">
          <div className="container">
            <div className="section-heading-redesign">
              <div>
                <span className="eyebrow">SEGUROS</span>
                <h2>¿Qué querés proteger?</h2>
              </div>
              <p>Elegí una categoría para iniciar tu consulta.</p>
            </div>
            <div className="coverage-grid coverage-grid-redesign">
              {landingProducts.map((product) => (
                <article className="coverage-card coverage-card-redesign" key={product.id}>
                  <div className="coverage-image">
                    <Image
                      src={product.image.src}
                      alt={product.image.alt}
                      fill
                      sizes="(max-width: 560px) 100vw, (max-width: 1000px) 50vw, 33vw"
                      unoptimized
                      loading="lazy"
                    />
                  </div>
                  <div className="coverage-card-top">
                    <span className="coverage-category">{product.category}</span>
                  </div>
                  <h3>{product.title}</h3>
                  <p>{product.description}</p>
                  <button className="coverage-action" type="button" onClick={() => chooseProduct(product.id)}>
                    Cotizar <span aria-hidden="true">↗</span>
                  </button>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="section section-soft" id="faq">
          <div className="container">
            <div className="section-intro">
              <span className="eyebrow">PREGUNTAS FRECUENTES</span>
              <h2>Antes de solicitar</h2>
            </div>
            <div className="faq-list">
              <details name="faq" className="faq">
                <summary>¿La cotización es automática?</summary>
                <div className="faq-answer"><p>No. El formulario inicia la consulta; el asesor revisa los datos y confirma las alternativas disponibles.</p></div>
              </details>
              <details name="faq" className="faq">
                <summary>¿Qué información necesito?</summary>
                <div className="faq-answer"><p>Datos de contacto y características del bien o riesgo. Los campos cambian según el seguro elegido.</p></div>
              </details>
              <details name="faq" className="faq">
                <summary>¿La solicitud garantiza una cobertura?</summary>
                <div className="faq-answer"><p>No. La aceptación, el precio y las condiciones dependen de la evaluación y de la póliza correspondiente.</p></div>
              </details>
              <details name="faq" className="faq">
                <summary>¿Cómo continúa el contacto?</summary>
                <div className="faq-answer"><p>El asesor se comunica para continuar la consulta. Si WhatsApp está configurado, podés seguir la conversación por ese canal.</p></div>
              </details>
              <details name="faq" className="faq">
                <summary>¿Cómo se utilizan mis datos?</summary>
                <div className="faq-answer"><p>Se utilizan para gestionar tu consulta. Consultá la <a href="/privacidad">política de privacidad</a>.</p></div>
              </details>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter
        quoteHref="#cotizar"
        onQuoteClick={() => track("cta_click", { cta_location: "footer" })}
        onProductClick={chooseProduct}
      />

      {!bannerVisible ? (
        <a
          className="floating-cta"
          href="#cotizar"
          onClick={() => track("cta_click", { cta_location: "floating_cta" })}
        >
          <span aria-hidden="true">↓</span> Ir al formulario
        </a>
      ) : null}
    </>
  );
}
